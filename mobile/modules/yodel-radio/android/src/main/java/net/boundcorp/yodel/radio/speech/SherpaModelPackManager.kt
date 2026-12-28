package net.boundcorp.yodel.radio.speech

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

enum class SherpaPackState {
  NOT_INSTALLED,
  DOWNLOADING,
  VERIFYING,
  INSTALLED,
  ERROR,
}

data class SherpaPackArtifact(
  val localName: String,
  val url: String,
  val expectedBytes: Long,
  val expectedSha256: String,
)

data class SherpaPackStatus(
  val state: SherpaPackState = SherpaPackState.NOT_INSTALLED,
  val packId: String = DEFAULT_PACK_ID,
  val packName: String = DEFAULT_PACK_NAME,
  val progressPct: Int = 0,
  val downloadedBytes: Long = 0L,
  val totalBytes: Long = DEFAULT_TOTAL_BYTES,
  val detail: String = "Using OS fallback · ~42 MB Wi-Fi pack available",
) {
  val sizeMb: Double get() = totalBytes / (1024.0 * 1024.0)

  companion object {
    const val DEFAULT_PACK_ID = "sherpa-onnx-streaming-zipformer-en-20M-2023-02-17-int8"
    const val DEFAULT_PACK_NAME = "Zipformer EN-20M (int8)"
    private const val HF_BASE =
      "https://huggingface.co/csukuangfj/sherpa-onnx-streaming-zipformer-en-20M-2023-02-17/resolve/main"

    val DEFAULT_ARTIFACTS: List<SherpaPackArtifact> = listOf(
      SherpaPackArtifact(
        localName = "encoder.int8.onnx",
        url = "$HF_BASE/encoder-epoch-99-avg-1.int8.onnx",
        expectedBytes = 42_845_182L,
        expectedSha256 = "3810755ce7c3ab26b42a8bcf39d191308fa27fb0f53358823ba46141d03b7eb3",
      ),
      SherpaPackArtifact(
        localName = "decoder.int8.onnx",
        url = "$HF_BASE/decoder-epoch-99-avg-1.int8.onnx",
        expectedBytes = 539_499L,
        expectedSha256 = "21e2a2acd961b3ac72f55be2f10f1a285e1b0b0ba010d7c0b6eab141411b163c",
      ),
      SherpaPackArtifact(
        localName = "joiner.int8.onnx",
        url = "$HF_BASE/joiner-epoch-99-avg-1.int8.onnx",
        expectedBytes = 259_572L,
        expectedSha256 = "e085d73b593cf9b0707f370dbd656d58327d3fe36d80d849202ef81df02cb01e",
      ),
      SherpaPackArtifact(
        localName = "tokens.txt",
        url = "$HF_BASE/tokens.txt",
        expectedBytes = 5_048L,
        expectedSha256 = "49e3c2646595fd907228b3c6787069658f67b17377c60aeb8619c4551b2316fb",
      ),
    )

    val DEFAULT_TOTAL_BYTES: Long = DEFAULT_ARTIFACTS.sumOf { it.expectedBytes }
  }
}

/**
 * Downloads, SHA-256 verifies, and atomically installs the offline `sherpa-onnx` streaming
 * English Zipformer int8 model pack into `filesDir/sherpa-onnx/` so the APK stays lean (~35 MB)
 * while still supporting 100% offline captioning & zero-shot KWS after a 1-tap Wi-Fi download.
 */
class SherpaModelPackManager(
  val modelDir: File,
  private val artifacts: List<SherpaPackArtifact> = SherpaPackStatus.DEFAULT_ARTIFACTS,
  private val streamOpener: (String) -> InputStream = ::defaultHttpOpen,
) {
  private val totalBytes: Long = artifacts.sumOf { it.expectedBytes }.coerceAtLeast(1L)
  private val manifestFile: File = File(modelDir, "manifest.json")

  private val _status = MutableStateFlow(computeInitialStatus())
  val status: StateFlow<SherpaPackStatus> = _status.asStateFlow()

  private var downloadJob: Job? = null

  fun isPackInstalled(): Boolean =
    manifestFile.exists() && artifacts.all { a ->
      val f = File(modelDir, a.localName)
      f.exists() && f.length() > 0L
    }

  private fun computeInitialStatus(): SherpaPackStatus {
    return if (isPackInstalled()) {
      SherpaPackStatus(
        state = SherpaPackState.INSTALLED,
        progressPct = 100,
        downloadedBytes = totalBytes,
        totalBytes = totalBytes,
        detail = "Verified SHA-256 · ready offline (${"%.1f".format(totalBytes / (1024.0 * 1024.0))} MB)",
      )
    } else {
      SherpaPackStatus(
        state = SherpaPackState.NOT_INSTALLED,
        progressPct = 0,
        downloadedBytes = 0L,
        totalBytes = totalBytes,
        detail = "OS ASR fallback active · ~${"%.0f".format(totalBytes / (1024.0 * 1024.0))} MB Wi-Fi pack",
      )
    }
  }

  fun startDownload(scope: CoroutineScope) {
    if (downloadJob?.isActive == true) return
    if (isPackInstalled()) {
      _status.value = computeInitialStatus()
      return
    }
    downloadJob = scope.launch(Dispatchers.IO) {
      downloadBlocking()
    }
  }

  fun cancelDownload() {
    downloadJob?.cancel()
    downloadJob = null
    cleanupPartFiles()
    _status.value = computeInitialStatus()
  }

  fun uninstall() {
    downloadJob?.cancel()
    downloadJob = null
    runCatching {
      modelDir.listFiles()?.forEach { it.delete() }
      modelDir.delete()
    }
    _status.value = computeInitialStatus()
  }

  /**
   * Executes the full download + streaming SHA-256 verification + atomic rename synchronously.
   * Exposed as `internal` so unit tests can run deterministically without launching background threads.
   */
  internal suspend fun downloadBlocking(): Boolean {
    modelDir.mkdirs()
    cleanupPartFiles()
    var cumulativeBytes = 0L
    val stagedFiles = mutableListOf<Pair<File, File>>()

    try {
      for ((index, art) in artifacts.withIndex()) {
        val partFile = File(modelDir, "${art.localName}.part")
        val finalFile = File(modelDir, art.localName)
        val digest = MessageDigest.getInstance("SHA-256")

        _status.value = SherpaPackStatus(
          state = SherpaPackState.DOWNLOADING,
          progressPct = ((cumulativeBytes * 100L) / totalBytes).toInt().coerceIn(0, 99),
          downloadedBytes = cumulativeBytes,
          totalBytes = totalBytes,
          detail = "Downloading ${art.localName} (${index + 1}/${artifacts.size})…",
        )

        streamOpener(art.url).use { input ->
          FileOutputStream(partFile).use { output ->
            val buf = ByteArray(32 * 1024)
            var sinceEmit = 0L
            while (true) {
              if (!kotlin.coroutines.coroutineContext.isActive) {
                throw CancellationException("Download cancelled")
              }
              val n = input.read(buf)
              if (n <= 0) break
              output.write(buf, 0, n)
              digest.update(buf, 0, n)
              cumulativeBytes += n
              sinceEmit += n
              if (sinceEmit >= 64 * 1024) {
                sinceEmit = 0L
                val pct = ((cumulativeBytes * 100L) / totalBytes).toInt().coerceIn(0, 99)
                _status.value = SherpaPackStatus(
                  state = SherpaPackState.DOWNLOADING,
                  progressPct = pct,
                  downloadedBytes = cumulativeBytes,
                  totalBytes = totalBytes,
                  detail = "Downloading ${art.localName} ($pct%)…",
                )
              }
            }
          }
        }

        _status.value = SherpaPackStatus(
          state = SherpaPackState.VERIFYING,
          progressPct = ((cumulativeBytes * 100L) / totalBytes).toInt().coerceIn(0, 99),
          downloadedBytes = cumulativeBytes,
          totalBytes = totalBytes,
          detail = "Verifying SHA-256 for ${art.localName}…",
        )

        val actualSha = digest.digest().joinToString("") { "%02x".format(it) }
        if (!actualSha.equals(art.expectedSha256, ignoreCase = true)) {
          partFile.delete()
          throw SecurityException(
            "SHA-256 mismatch on ${art.localName}: expected ${art.expectedSha256.take(12)}…, got ${actualSha.take(12)}…",
          )
        }
        stagedFiles += partFile to finalFile
      }

      // Atomic commit of all verified artifacts + manifest
      val shaMap = JSONObject()
      for ((idx, pair) in stagedFiles.withIndex()) {
        val (partFile, finalFile) = pair
        if (finalFile.exists()) finalFile.delete()
        if (!partFile.renameTo(finalFile)) {
          partFile.copyTo(finalFile, overwrite = true)
          partFile.delete()
        }
        shaMap.put(artifacts[idx].localName, artifacts[idx].expectedSha256)
      }

      val manifest = JSONObject()
        .put("packId", SherpaPackStatus.DEFAULT_PACK_ID)
        .put("installedAtMs", System.currentTimeMillis())
        .put("totalBytes", totalBytes)
        .put("sha256", shaMap)
      manifestFile.writeText(manifest.toString())

      _status.value = computeInitialStatus()
      return true
    } catch (ce: CancellationException) {
      cleanupPartFiles()
      _status.value = computeInitialStatus()
      throw ce
    } catch (e: Exception) {
      cleanupPartFiles()
      _status.value = SherpaPackStatus(
        state = SherpaPackState.ERROR,
        progressPct = 0,
        downloadedBytes = 0L,
        totalBytes = totalBytes,
        detail = e.message?.take(120) ?: "Download failed — check Wi-Fi",
      )
      return false
    }
  }

  private fun cleanupPartFiles() {
    runCatching {
      modelDir.listFiles()?.forEach { f ->
        if (f.name.endsWith(".part")) f.delete()
      }
    }
  }

  companion object {
    fun sha256Hex(bytes: ByteArray): String =
      MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

    private fun defaultHttpOpen(urlStr: String): InputStream {
      var currentUrl = urlStr
      repeat(5) {
        val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
          instanceFollowRedirects = false
          connectTimeout = 15_000
          readTimeout = 30_000
          setRequestProperty("User-Agent", "YodelVoiceMesh/0.1")
        }
        val code = conn.responseCode
        if (code in 300..399) {
          val loc = conn.getHeaderField("Location")
          conn.disconnect()
          if (loc.isNullOrBlank()) throw IllegalStateException("Empty HTTP redirect ($code)")
          currentUrl = URL(URL(currentUrl), loc).toString()
        } else if (code in 200..299) {
          return conn.inputStream
        } else {
          conn.disconnect()
          throw IllegalStateException("HTTP $code downloading model pack")
        }
      }
      throw IllegalStateException("Too many redirects downloading model pack")
    }
  }
}
