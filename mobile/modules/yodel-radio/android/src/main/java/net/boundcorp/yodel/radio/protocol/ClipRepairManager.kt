package net.boundcorp.yodel.radio.protocol

enum class ClipDeliveryStatus {
  SENT,
  LIVE_CLEAN,
  REPAIRING,
  REPAIRED,
  PARTIAL,
}

data class ClipKey(
  val roomId: Int,
  val senderId: Int,
  val clipId: Int,
)

data class NackWindow(
  val baseFrameIndex: Int,
  val missingBitmask: Int,
  val missingCount: Int,
)

data class VerifiedClip(
  val key: ClipKey,
  val codec: CodecId,
  val totalFrames: Int,
  val durationMs: Int,
  val orderedFrames: List<ByteArray>,
  val repairedFrameCount: Int,
  val liveDropRatio: Float,
  val status: ClipDeliveryStatus,
  val completedAtMs: Long,
)

data class FrameIngestOutcome(
  val missedBeforeThisLiveFrame: Int,
  val wasDuplicate: Boolean,
  val completedClip: VerifiedClip?,
)

data class ClipEndOutcome(
  val completedClip: VerifiedClip?,
  val nackWindows: List<NackWindow>,
  val receivedCount: Int,
  val totalFrames: Int,
)

/**
 * Unified Yodel-ARQ session manager:
 * - Caches live incoming frames as they arrive for real-time playback.
 * - On CLIP_END, computes exact missing-frame bitmasks for selective NACK repair.
 * - Patches arriving repair frames silently and emits a VerifiedClip once 100% complete.
 * - Also caches recent sent & received clips so any peer can answer NACKs (swarm repair).
 */
class ClipRepairManager(
  private val maxCachedClips: Int = 16,
  private val staleTimeoutMs: Long = 60_000L,
) {
  private class InflightSession(
    val key: ClipKey,
    var codec: CodecId,
    var lastUpdatedMs: Long,
  ) {
    val frames = HashMap<Int, ByteArray>()
    var lastLiveFrameIndex: Int = -1
    var totalFrames: Int? = null
    var durationMs: Int = 0
    var repairedFrames: Int = 0
    var liveReceivedCount: Int = 0
    var finalized: Boolean = false
  }

  private val inflight = LinkedHashMap<ClipKey, InflightSession>()
  // Stores full clips (sent or completed) for peer-to-peer selective NACK repair
  private val repairCache = LinkedHashMap<ClipKey, List<ByteArray>>()

  @Synchronized
  fun storeForRepair(key: ClipKey, frames: List<ByteArray>) {
    repairCache[key] = frames
    while (repairCache.size > maxCachedClips) {
      val eldest = repairCache.entries.iterator().next().key
      repairCache.remove(eldest)
    }
  }

  @Synchronized
  fun getFramesForNack(
    key: ClipKey,
    baseFrameIndex: Int,
    missingBitmask: Int,
  ): List<Pair<Int, ByteArray>> {
    val cached = repairCache[key] ?: return emptyList()
    val result = mutableListOf<Pair<Int, ByteArray>>()
    for (bit in 0 until 32) {
      if ((missingBitmask and (1 shl bit)) != 0) {
        val idx = baseFrameIndex + bit
        if (idx in cached.indices) {
          result += idx to cached[idx]
        }
      }
    }
    return result
  }

  @Synchronized
  fun ingestFrame(
    header: YodelHeader,
    frame: YodelPayload.ClipFrame,
    nowMs: Long = System.currentTimeMillis(),
  ): FrameIngestOutcome {
    pruneStale(nowMs)
    val key = ClipKey(header.roomId, header.senderId, header.clipId)
    val session = inflight.getOrPut(key) { InflightSession(key, frame.codec, nowMs) }
    session.lastUpdatedMs = nowMs

    val alreadyHad = session.frames.containsKey(frame.frameIndex)
    var missedLive = 0

    if (!frame.isRepair) {
      if (session.lastLiveFrameIndex >= 0 && frame.frameIndex > session.lastLiveFrameIndex + 1) {
        missedLive = (frame.frameIndex - session.lastLiveFrameIndex - 1).coerceAtMost(4)
      }
      if (frame.frameIndex > session.lastLiveFrameIndex) {
        session.lastLiveFrameIndex = frame.frameIndex
      }
      if (!alreadyHad) {
        session.frames[frame.frameIndex] = frame.frameData
        session.liveReceivedCount++
      }
    } else if (!alreadyHad) {
      session.frames[frame.frameIndex] = frame.frameData
      session.repairedFrames++
    }

    val completed = tryFinalize(session, nowMs)
    return FrameIngestOutcome(
      missedBeforeThisLiveFrame = missedLive,
      wasDuplicate = alreadyHad,
      completedClip = completed,
    )
  }

  @Synchronized
  fun ingestEnd(
    header: YodelHeader,
    end: YodelPayload.ClipEnd,
    nowMs: Long = System.currentTimeMillis(),
  ): ClipEndOutcome {
    pruneStale(nowMs)
    val key = ClipKey(header.roomId, header.senderId, header.clipId)
    val session = inflight.getOrPut(key) { InflightSession(key, end.codec, nowMs) }
    session.lastUpdatedMs = nowMs
    session.codec = end.codec
    session.totalFrames = end.totalFrames
    session.durationMs = end.durationMs

    val completed = tryFinalize(session, nowMs)
    val nacks = if (completed == null) computeMissingWindows(session) else emptyList()
    return ClipEndOutcome(
      completedClip = completed,
      nackWindows = nacks,
      receivedCount = session.frames.size,
      totalFrames = end.totalFrames,
    )
  }

  @Synchronized
  fun computePendingNacks(key: ClipKey): List<NackWindow> {
    val session = inflight[key] ?: return emptyList()
    if (session.finalized) return emptyList()
    return computeMissingWindows(session)
  }

  @Synchronized
  fun finalizePartial(key: ClipKey, nowMs: Long = System.currentTimeMillis()): VerifiedClip? {
    val session = inflight.remove(key) ?: return null
    if (session.finalized || session.frames.isEmpty()) return null
    val total = session.totalFrames ?: ((session.frames.keys.maxOrNull() ?: 0) + 1)
    val ordered = (0 until total).mapNotNull { session.frames[it] }
    val dropRatio = 1f - (session.liveReceivedCount.toFloat() / total.coerceAtLeast(1))
    return VerifiedClip(
      key = key,
      codec = session.codec,
      totalFrames = total,
      durationMs = session.durationMs.coerceAtLeast(ordered.size * 60),
      orderedFrames = ordered,
      repairedFrameCount = session.repairedFrames,
      liveDropRatio = dropRatio.coerceIn(0f, 1f),
      status = ClipDeliveryStatus.PARTIAL,
      completedAtMs = nowMs,
    )
  }

  private fun tryFinalize(session: InflightSession, nowMs: Long): VerifiedClip? {
    val total = session.totalFrames ?: return null
    if (total <= 0 || session.finalized) return null
    if (session.frames.size < total) return null

    val ordered = ArrayList<ByteArray>(total)
    for (i in 0 until total) {
      val f = session.frames[i] ?: return null
      ordered += f
    }

    session.finalized = true
    inflight.remove(session.key)
    storeForRepair(session.key, ordered)

    val dropRatio = 1f - (session.liveReceivedCount.toFloat() / total.coerceAtLeast(1))
    val status = if (session.repairedFrames > 0) {
      ClipDeliveryStatus.REPAIRED
    } else {
      ClipDeliveryStatus.LIVE_CLEAN
    }

    return VerifiedClip(
      key = session.key,
      codec = session.codec,
      totalFrames = total,
      durationMs = session.durationMs.coerceAtLeast(total * 60),
      orderedFrames = ordered,
      repairedFrameCount = session.repairedFrames,
      liveDropRatio = dropRatio.coerceIn(0f, 1f),
      status = status,
      completedAtMs = nowMs,
    )
  }

  private fun computeMissingWindows(session: InflightSession): List<NackWindow> {
    val total = session.totalFrames ?: return emptyList()
    if (total <= 0) return emptyList()
    val windows = mutableListOf<NackWindow>()
    var base = 0
    while (base < total) {
      var mask = 0
      var count = 0
      val end = minOf(base + 32, total)
      for (i in base until end) {
        if (!session.frames.containsKey(i)) {
          mask = mask or (1 shl (i - base))
          count++
        }
      }
      if (mask != 0) {
        windows += NackWindow(baseFrameIndex = base, missingBitmask = mask, missingCount = count)
      }
      base += 32
    }
    return windows
  }

  private fun pruneStale(nowMs: Long) {
    val iter = inflight.entries.iterator()
    while (iter.hasNext()) {
      if (nowMs - iter.next().value.lastUpdatedMs > staleTimeoutMs) {
        iter.remove()
      }
    }
  }
}
