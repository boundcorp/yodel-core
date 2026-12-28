package net.boundcorp.yodel.radio.audio

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.media.audiofx.NoiseSuppressor
import android.os.Build
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlin.math.PI
import kotlin.math.sin

/**
 * Snowboarding-friendly audio engine:
 * - Keeps Bluetooth headphones in stereo A2DP for Spotify + crisp incoming teammate audio.
 * - Ducks music via AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK when receiving or transmitting.
 * - Only engages Bluetooth SCO/HFP microphone while PTT is held, then drops straight back to A2DP.
 * - Uses VOICE_COMMUNICATION + hardware NoiseSuppressor to fight wind noise.
 */
class YodelAudioEngine(
  private val context: Context,
  private val scope: CoroutineScope,
  val codec: VoiceCodec = OpusVoiceCodec.createOrFallback(bitrateBps = 8_000),
  val windDenoiser: WindDenoiser = WindDenoiser(hpfCutoffHz = 120.0),
) {
  private val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

  private val _micLevel = MutableStateFlow(0f)
  val micLevel: StateFlow<Float> = _micLevel.asStateFlow()

  private val _rxLevel = MutableStateFlow(0f)
  val rxLevel: StateFlow<Float> = _rxLevel.asStateFlow()

  private val _vadLevel = MutableStateFlow(0f)
  val vadLevel: StateFlow<Float> = _vadLevel.asStateFlow()

  private val _windCutDb = MutableStateFlow(0f)
  val windCutDb: StateFlow<Float> = _windCutDb.asStateFlow()

  private var recordJob: Job? = null
  private var audioTrack: AudioTrack? = null
  private var focusRequest: AudioFocusRequest? = null

  private val playbackAttributes = AudioAttributes.Builder()
    .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
    .build()

  @SuppressLint("MissingPermission")
  fun startCapture(
    onEncodedFrame: suspend (ByteArray, ShortArray) -> Unit,
  ) {
    stopCapture()
    requestMusicDuck()
    enableBluetoothMic(true)

    recordJob = scope.launch(Dispatchers.IO) {
      val minBuf = AudioRecord.getMinBufferSize(
        codec.sampleRateHz,
        AudioFormat.CHANNEL_IN_MONO,
        AudioFormat.ENCODING_PCM_16BIT,
      ).coerceAtLeast(codec.frameSamples * 4)

      val recorder = try {
        AudioRecord(
          MediaRecorder.AudioSource.VOICE_COMMUNICATION,
          codec.sampleRateHz,
          AudioFormat.CHANNEL_IN_MONO,
          AudioFormat.ENCODING_PCM_16BIT,
          minBuf,
        )
      } catch (_: Exception) {
        null
      }

      if (recorder == null || recorder.state != AudioRecord.STATE_INITIALIZED) {
        recorder?.release()
        return@launch
      }

      val ns = if (NoiseSuppressor.isAvailable()) {
        runCatching { NoiseSuppressor.create(recorder.audioSessionId).apply { enabled = true } }.getOrNull()
      } else null

      val pcmFrame = ShortArray(codec.frameSamples)
      try {
        recorder.startRecording()
        while (isActive) {
          var readTotal = 0
          while (readTotal < pcmFrame.size && isActive) {
            val n = recorder.read(pcmFrame, readTotal, pcmFrame.size - readTotal)
            if (n <= 0) break
            readTotal += n
          }
          if (readTotal == pcmFrame.size) {
            val denoise = windDenoiser.processInPlace(pcmFrame)
            _vadLevel.value = denoise.vadProbability
            _windCutDb.value = denoise.reductionDb
            _micLevel.value = ImaAdpcmCodec.rmsLevel(pcmFrame)
            val encoded = codec.encodeFrame(pcmFrame)
            if (encoded.isNotEmpty()) {
              onEncodedFrame(encoded, pcmFrame.copyOf())
            }
          }
        }
      } finally {
        _micLevel.value = 0f
        _vadLevel.value = 0f
        runCatching { ns?.release() }
        runCatching {
          recorder.stop()
          recorder.release()
        }
      }
    }
  }

  fun stopCapture() {
    recordJob?.cancel()
    recordJob = null
    _micLevel.value = 0f
    enableBluetoothMic(false)
    releaseMusicDuck()
  }

  fun playEncodedFrame(encoded: ByteArray, missedFrames: Int = 0): Boolean {
    var fecRecovered = false
    if (missedFrames == 1) {
      val recovered = codec.decodeFec(encoded)
      if (recovered.isNotEmpty()) {
        playPcm(recovered)
        fecRecovered = true
      }
    } else if (missedFrames >= 2) {
      repeat(missedFrames.coerceAtMost(2)) {
        val plc = codec.decodePlc()
        if (plc.isNotEmpty()) playPcm(plc)
      }
    }
    val pcm = codec.decodeFrame(encoded)
    if (pcm.isNotEmpty()) {
      _rxLevel.value = ImaAdpcmCodec.rmsLevel(pcm)
      playPcm(pcm)
    }
    return fecRecovered
  }

  fun clearRxLevel() {
    _rxLevel.value = 0f
  }

  /**
   * Generates a 600 ms alpine test signal mixed with realistic 35 mph wind rumble (55 Hz + hiss),
   * passes it through 120 Hz HPF + native RNNoise, and encodes with libopus.
   */
  fun synthesizeTestYodelFrames(): Triple<List<Pair<ByteArray, ShortArray>>, Float, Float> {
    val totalFrames = 10 // 10 x 60ms = 600ms
    val out = mutableListOf<Pair<ByteArray, ShortArray>>()
    var voicePhase = 0.0
    var windPhase = 0.0
    var noiseState = 1234567
    var peakVad = 0f
    var avgCutDb = 0f

    for (f in 0 until totalFrames) {
      val pcm = ShortArray(codec.frameSamples)
      val baseFreq = when {
        f < 3 -> 523.25   // C5
        f < 6 -> 659.25   // E5
        f < 8 -> 783.99   // G5
        else -> 1046.50   // C6
      }
      for (i in pcm.indices) {
        voicePhase += 2.0 * PI * baseFreq / codec.sampleRateHz
        windPhase += 2.0 * PI * 58.0 / codec.sampleRateHz // sub-120 Hz helmet wind rumble
        noiseState = noiseState * 1664525 + 1013904223
        val hiss = ((noiseState shr 16) and 0x7FFF) / 32768.0 - 0.5
        val sample = sin(voicePhase) * 9000.0 + sin(windPhase) * 9500.0 + hiss * 3200.0
        pcm[i] = sample.toInt().coerceIn(-32768, 32767).toShort()
      }

      val denoise = windDenoiser.processInPlace(pcm)
      if (denoise.vadProbability > peakVad) peakVad = denoise.vadProbability
      avgCutDb += denoise.reductionDb

      val encoded = codec.encodeFrame(pcm)
      if (encoded.isNotEmpty()) {
        out += encoded to pcm
      }
    }
    val meanCut = if (totalFrames > 0) avgCutDb / totalFrames else 0f
    _vadLevel.value = peakVad
    _windCutDb.value = meanCut
    return Triple(out, peakVad, meanCut)
  }

  fun playPcmClip(pcm: ShortArray, playChirpFirst: Boolean = true, riderKey: Int? = null) {
    scope.launch(Dispatchers.IO) {
      requestMusicDuck()
      try {
        if (riderKey != null) {
          playPcm(YodelEarcons.synthesizeRiderChime(riderKey, codec.sampleRateHz))
        } else if (playChirpFirst) {
          playPcm(YodelEarcons.synthesizeActionCue(YodelCue.REPAIRED_READY, codec.sampleRateHz))
        }
        playPcm(pcm)
      } finally {
        releaseMusicDuck()
      }
    }
  }

  fun playCue(cue: YodelCue) {
    scope.launch(Dispatchers.IO) {
      playPcm(YodelEarcons.synthesizeActionCue(cue, codec.sampleRateHz))
    }
  }

  fun playRoomCue(roomId: Int) {
    scope.launch(Dispatchers.IO) {
      playPcm(YodelEarcons.synthesizeRoomCue(roomId, codec.sampleRateHz))
    }
  }

  fun playRiderChime(riderKey: Int) {
    scope.launch(Dispatchers.IO) {
      playPcm(YodelEarcons.synthesizeRiderChime(riderKey, codec.sampleRateHz))
    }
  }

  fun playRogerBeep(isStart: Boolean) {
    playCue(if (isStart) YodelCue.START_TX else YodelCue.STOP_TX)
  }

  /**
   * Captures a short (~1.1s) RNNoise-cleaned PCM sample for on-device few-shot wake-word training.
   * When `useDemoPhrase` is true (e.g., on a headless emulator), synthesizes a distinct formant-like
   * vocal sweep seeded by `label` so training & live matching can be tested end-to-end without a mic.
   */
  @SuppressLint("MissingPermission")
  suspend fun captureWakeTrainingSample(label: String, sampleIndex: Int, useDemoPhrase: Boolean): ShortArray {
    val totalSamples = codec.frameSamples * 18 // 18 x 60ms = 1.08s
    if (useDemoPhrase) {
      val pcm = ShortArray(totalSamples)
      val hash = kotlin.math.abs(label.lowercase().hashCode())
      val f1Base = 320.0 + (hash % 420)
      val f2Base = 900.0 + ((hash / 17) % 1400)
      val pitchJitter = 1.0 + ((sampleIndex - 2) * 0.015)
      var p1 = 0.0
      var p2 = 0.0
      for (i in pcm.indices) {
        val t = i.toDouble() / totalSamples
        val f1 = (f1Base + 180.0 * sin(PI * t * 2.0)) * pitchJitter
        val f2 = (f2Base - 300.0 * t) * pitchJitter
        p1 += 2.0 * PI * f1 / codec.sampleRateHz
        p2 += 2.0 * PI * f2 / codec.sampleRateHz
        val env = sin(PI * t)
        pcm[i] = ((sin(p1) * 0.65 + sin(p2) * 0.35) * env * 12000.0).toInt().toShort()
      }
      windDenoiser.processInPlace(pcm)
      return pcm
    }

    val minBuf = AudioRecord.getMinBufferSize(
      codec.sampleRateHz,
      AudioFormat.CHANNEL_IN_MONO,
      AudioFormat.ENCODING_PCM_16BIT,
    ).coerceAtLeast(codec.frameSamples * 4)

    val recorder = try {
      AudioRecord(
        MediaRecorder.AudioSource.VOICE_COMMUNICATION,
        codec.sampleRateHz,
        AudioFormat.CHANNEL_IN_MONO,
        AudioFormat.ENCODING_PCM_16BIT,
        minBuf,
      )
    } catch (_: Exception) {
      null
    }

    if (recorder == null || recorder.state != AudioRecord.STATE_INITIALIZED) {
      recorder?.release()
      return captureWakeTrainingSample(label, sampleIndex, useDemoPhrase = true)
    }

    val out = ShortArray(totalSamples)
    val frame = ShortArray(codec.frameSamples)
    try {
      recorder.startRecording()
      var pos = 0
      while (pos + frame.size <= totalSamples) {
        val n = recorder.read(frame, 0, frame.size)
        if (n <= 0) break
        windDenoiser.processInPlace(frame)
        _micLevel.value = ImaAdpcmCodec.rmsLevel(frame)
        frame.copyInto(out, pos, 0, n)
        pos += n
      }
    } finally {
      _micLevel.value = 0f
      runCatching {
        recorder.stop()
        recorder.release()
      }
    }
    return out
  }

  private fun ensureTrack(): AudioTrack {
    audioTrack?.let { if (it.state == AudioTrack.STATE_INITIALIZED) return it }
    val minBuf = AudioTrack.getMinBufferSize(
      codec.sampleRateHz,
      AudioFormat.CHANNEL_OUT_MONO,
      AudioFormat.ENCODING_PCM_16BIT,
    ).coerceAtLeast(codec.frameSamples * 4)

    val track = AudioTrack.Builder()
      .setAudioAttributes(playbackAttributes)
      .setAudioFormat(
        AudioFormat.Builder()
          .setSampleRate(codec.sampleRateHz)
          .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
          .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
          .build(),
      )
      .setBufferSizeInBytes(minBuf)
      .setTransferMode(AudioTrack.MODE_STREAM)
      .build()
    track.play()
    audioTrack = track
    return track
  }

  @Synchronized
  private fun playPcm(pcm: ShortArray) {
    runCatching {
      val track = ensureTrack()
      track.write(pcm, 0, pcm.size)
    }
  }

  private fun synthesizeChirp(freqStartHz: Double, freqEndHz: Double, durationMs: Int): ShortArray {
    val samples = (codec.sampleRateHz * durationMs) / 1000
    val out = ShortArray(samples)
    var phase = 0.0
    for (i in 0 until samples) {
      val t = i.toDouble() / samples
      val freq = freqStartHz + (freqEndHz - freqStartHz) * t
      phase += 2.0 * PI * freq / codec.sampleRateHz
      val env = sin(PI * t) // smooth fade in/out
      out[i] = (sin(phase) * env * 8500.0).toInt().toShort()
    }
    return out
  }

  private fun requestMusicDuck() {
    val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
      .setAudioAttributes(playbackAttributes)
      .setAcceptsDelayedFocusGain(false)
      .build()
    focusRequest = req
    audioManager.requestAudioFocus(req)
  }

  private fun releaseMusicDuck() {
    focusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
    focusRequest = null
  }

  private fun enableBluetoothMic(enable: Boolean) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      if (enable) {
        val scoDevice = audioManager.availableCommunicationDevices.firstOrNull {
          it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO || it.type == AudioDeviceInfo.TYPE_BLE_HEADSET
        }
        if (scoDevice != null) {
          audioManager.mode = AudioManager.MODE_IN_COMMUNICATION
          audioManager.setCommunicationDevice(scoDevice)
        }
      } else {
        audioManager.clearCommunicationDevice()
        audioManager.mode = AudioManager.MODE_NORMAL
      }
    } else {
      @Suppress("DEPRECATION")
      if (enable && audioManager.isBluetoothScoAvailableOffCall) {
        audioManager.mode = AudioManager.MODE_IN_COMMUNICATION
        audioManager.startBluetoothSco()
        audioManager.isBluetoothScoOn = true
      } else {
        audioManager.isBluetoothScoOn = false
        audioManager.stopBluetoothSco()
        audioManager.mode = AudioManager.MODE_NORMAL
      }
    }
  }

  fun release() {
    stopCapture()
    windDenoiser.release()
    codec.release()
    runCatching {
      audioTrack?.stop()
      audioTrack?.release()
    }
    audioTrack = null
  }
}
