package net.boundcorp.yodel.radio

import net.boundcorp.yodel.radio.audio.ImaAdpcmCodec
import net.boundcorp.yodel.radio.audio.VoiceCodec
import net.boundcorp.yodel.radio.protocol.ClipDeliveryStatus
import net.boundcorp.yodel.radio.protocol.ClipKey
import net.boundcorp.yodel.radio.protocol.ClipRepairManager
import net.boundcorp.yodel.radio.protocol.CodecId
import net.boundcorp.yodel.radio.protocol.PacketType
import net.boundcorp.yodel.radio.protocol.YodelCrypto
import net.boundcorp.yodel.radio.protocol.YodelHeader
import net.boundcorp.yodel.radio.protocol.YodelPacket
import net.boundcorp.yodel.radio.protocol.YodelPayload
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin

class YodelProtocolTest {

  @Test
  fun sealAndOpenClipFrameRoundTrip() {
    val crypto = YodelCrypto("powder-day")
    val original = YodelPacket(
      header = YodelHeader(
        type = PacketType.CLIP_FRAME,
        roomId = 101,
        senderId = 0x1234,
        clipId = 42,
        hopCount = 0,
        maxHops = 1,
        nonceSalt = 98765,
      ),
      payload = YodelPayload.ClipFrame(
        codec = CodecId.OPUS_8K,
        frameIndex = 7,
        isRepair = false,
        frameData = byteArrayOf(1, 2, 3, 4, 5, 6, 7, 8),
      ),
    )

    val wire = crypto.seal(original)
    val decoded = crypto.open(wire)

    assertNotNull(decoded)
    assertEquals(original.header, decoded!!.header)
    assertEquals(original.payload, decoded.payload)
  }

  @Test
  fun relayCanIncrementHopCountWithoutBreakingGcmAuth() {
    val crypto = YodelCrypto("powder-day")
    val original = YodelPacket(
      header = YodelHeader(
        type = PacketType.CLIP_FRAME,
        roomId = 101,
        senderId = 0x2222,
        clipId = 7,
        hopCount = 0,
        maxHops = 2,
        nonceSalt = 555,
      ),
      payload = YodelPayload.ClipFrame(CodecId.OPUS_8K, frameIndex = 3, isRepair = true, frameData = byteArrayOf(9, 8, 7)),
    )

    val wire = crypto.seal(original)
    val relayed = wire.copyOf()
    val hopByte = relayed[7].toInt() and 0xFF
    val nextHop = ((hopByte ushr 4) + 1) and 0x0F
    relayed[7] = ((nextHop shl 4) or (hopByte and 0x0F)).toByte()

    val decoded = crypto.open(relayed)
    assertNotNull(decoded)
    assertEquals(1, decoded!!.header.hopCount)
    assertEquals(original.payload, decoded.payload)
  }

  @Test
  fun wrongPassphraseOrTamperedPayloadIsRejected() {
    val senderCrypto = YodelCrypto("powder-day")
    val wrongCrypto = YodelCrypto("different-crew")
    val packet = YodelPacket(
      header = YodelHeader(
        type = PacketType.BEACON,
        roomId = 101,
        senderId = 11,
        clipId = 0,
        nonceSalt = 123,
      ),
      payload = YodelPayload.Beacon(batteryPct = 88, callsign = "SHREDDER"),
    )

    val wire = senderCrypto.seal(packet)
    assertNull(wrongCrypto.open(wire))

    val tampered = wire.copyOf()
    tampered[tampered.lastIndex] = (tampered.last().toInt() xor 0xFF).toByte()
    assertNull(senderCrypto.open(tampered))
  }

  @Test
  fun unifiedLiveStreamAndSelectiveNackRepair() {
    val senderMgr = ClipRepairManager()
    val receiverMgr = ClipRepairManager()

    val frames = (0 until 6).map { idx -> ByteArray(50) { (idx * 17 + it).toByte() } }
    val key = ClipKey(roomId = 101, senderId = 77, clipId = 5)
    senderMgr.storeForRepair(key, frames)

    fun hdr(type: PacketType, salt: Int) = YodelHeader(
      type = type,
      roomId = key.roomId,
      senderId = key.senderId,
      clipId = key.clipId,
      nonceSalt = salt,
    )

    // Deliver frames 0, 1, [DROP 2, 3], 4, 5 live
    for (idx in listOf(0, 1, 4, 5)) {
      val out = receiverMgr.ingestFrame(
        hdr(PacketType.CLIP_FRAME, idx),
        YodelPayload.ClipFrame(CodecId.OPUS_8K, idx, isRepair = false, frames[idx]),
      )
      assertNull(out.completedClip)
      if (idx == 4) assertEquals(2, out.missedBeforeThisLiveFrame)
    }

    // CLIP_END arrives -> receiver should NACK ONLY frames 2 and 3 (bitmask 0b1100)
    val endOut = receiverMgr.ingestEnd(
      hdr(PacketType.CLIP_END, 99),
      YodelPayload.ClipEnd(CodecId.OPUS_8K, totalFrames = 6, durationMs = 360),
    )
    assertNull(endOut.completedClip)
    assertEquals(1, endOut.nackWindows.size)
    assertEquals(0b001100, endOut.nackWindows[0].missingBitmask)

    // Sender (or any caching peer!) fulfills NACK
    val repairs = senderMgr.getFramesForNack(key, 0, endOut.nackWindows[0].missingBitmask)
    assertEquals(listOf(2, 3), repairs.map { it.first })

    var verified = receiverMgr.ingestFrame(
      hdr(PacketType.CLIP_FRAME, 200),
      YodelPayload.ClipFrame(CodecId.OPUS_8K, repairs[0].first, isRepair = true, repairs[0].second),
    ).completedClip
    assertNull(verified)

    verified = receiverMgr.ingestFrame(
      hdr(PacketType.CLIP_FRAME, 201),
      YodelPayload.ClipFrame(CodecId.OPUS_8K, repairs[1].first, isRepair = true, repairs[1].second),
    ).completedClip

    assertNotNull(verified)
    assertEquals(ClipDeliveryStatus.REPAIRED, verified!!.status)
    assertEquals(2, verified.repairedFrameCount)
    assertEquals(6, verified.orderedFrames.size)
    for (i in 0 until 6) {
      assertArrayEquals(frames[i], verified.orderedFrames[i])
    }
  }

  @Test
  fun imaAdpcmCodecPreservesSineWaveEnergy() {
    val codec = ImaAdpcmCodec(sampleRateHz = 8000, frameSamples = 320)
    val pcm = ShortArray(320) { i ->
      (sin(2.0 * PI * 440.0 * i / 8000.0) * 16000.0).toInt().toShort()
    }
    val encoded = codec.encodeFrame(pcm)
    assertEquals(163, encoded.size)
    val decoded = codec.decodeFrame(encoded)
    assertTrue(decoded.size >= pcm.size)
    var maxErr = 0
    for (i in pcm.indices) {
      val err = abs(pcm[i].toInt() - decoded[i].toInt())
      if (err > maxErr) maxErr = err
    }
    assertTrue("ADPCM error too high: $maxErr", maxErr < 3500)
  }

  @Test
  fun variableLengthOpusFramePackingRoundTrip() {
    val frames = listOf(
      byteArrayOf(0x01, 0x02, 0x03),
      ByteArray(60) { it.toByte() },
      ByteArray(45) { (it * 3).toByte() },
    )
    val packed = VoiceCodec.packFrames(frames)
    val unpacked = VoiceCodec.unpackFrames(packed)
    assertEquals(frames.size, unpacked.size)
    for (i in frames.indices) {
      assertArrayEquals(frames[i], unpacked[i])
    }
  }

  @Test
  fun wakeArbiterStateScopingAndFewShotTraining() {
    val arbiter = net.boundcorp.yodel.radio.wake.WakeArbiter()

    // "over" must NOT trigger while IDLE, only in ACTIVE_TX
    assertNull(
      arbiter.evaluatePhrase(
        "over",
        confidence = 0.95f,
        currentState = net.boundcorp.yodel.radio.wake.WakeStateScope.IDLE,
      ),
    )
    val endHit = arbiter.evaluatePhrase(
      "over",
      confidence = 0.95f,
      currentState = net.boundcorp.yodel.radio.wake.WakeStateScope.ACTIVE_TX,
    )
    assertNotNull(endHit)
    assertEquals(net.boundcorp.yodel.radio.wake.WakeActionType.END_TX, endHit!!.action.type)

    // Train a custom acoustic yodel sound and verify it matches itself cleanly & rejects unrelated tone
    val sr = 48_000
    fun synthTone(f1: Double, f2: Double): ShortArray = ShortArray(sr / 2) { i ->
      val t = i.toDouble() / (sr / 2)
      val f = f1 + (f2 - f1) * t
      (sin(2.0 * PI * f * i / sr) * 14000.0).toInt().toShort()
    }
    val samples = listOf(synthTone(440.0, 880.0), synthTone(445.0, 890.0), synthTone(435.0, 870.0))
    val trained = arbiter.trainFewShotRule(
      id = "yodel-custom",
      label = "Alpine Yodel",
      action = net.boundcorp.yodel.radio.wake.WakeAction(
        net.boundcorp.yodel.radio.wake.WakeActionType.SPEAK_IN_ROOM,
        roomId = 104,
      ),
      allowedStates = setOf(net.boundcorp.yodel.radio.wake.WakeStateScope.IDLE),
      samplesPcm = samples,
      sampleRateHz = sr,
      threshold = 0.80f,
    )
    assertEquals(3, trained.sampleCount)

    val match = arbiter.evaluateAudioWindow(
      pcmWindow = synthTone(442.0, 884.0),
      sampleRateHz = sr,
      currentState = net.boundcorp.yodel.radio.wake.WakeStateScope.IDLE,
    )
    assertNotNull(match)
    assertEquals("yodel-custom", match!!.ruleId)

    // Distinct rider chimes synthesize non-empty PCM
    val chimeA = net.boundcorp.yodel.radio.audio.YodelEarcons.synthesizeRiderChime(101, 48_000)
    val chimeB = net.boundcorp.yodel.radio.audio.YodelEarcons.synthesizeRiderChime(102, 48_000)
    assertTrue(chimeA.isNotEmpty() && chimeB.isNotEmpty())
  }

  @Test
  fun clipTranscriptPiggybackRoundTrip() {
    val crypto = YodelCrypto("mt-rose-crew")
    val pkt = YodelPacket(
      header = YodelHeader(
        type = PacketType.CLIP_TRANSCRIPT,
        roomId = 101,
        senderId = 0x4242,
        clipId = 19,
        hopCount = 0,
        maxHops = 2,
        nonceSalt = 777,
      ),
      payload = YodelPayload.ClipTranscript("Fresh powder on #CHAIR4, meet by the lift!"),
    )
    val wire = crypto.seal(pkt)
    val decoded = crypto.open(wire)
    assertNotNull(decoded)
    assertEquals(PacketType.CLIP_TRANSCRIPT, decoded!!.header.type)
    assertEquals(pkt.payload, decoded.payload)
  }

  @Test
  fun crewSyncUriEncodeDecodeRoundTrip() {
    val pack = net.boundcorp.yodel.radio.protocol.CrewSyncPack(
      groupPassphrase = "tahoe-powder-99",
      radioProfile = net.boundcorp.yodel.radio.transport.RadioProfile.DEEP_SF10_BW250,
      opusBitrateKbps = 6,
      rooms = listOf(
        net.boundcorp.yodel.radio.service.YodelRoom(101, "#CHAIR4"),
        net.boundcorp.yodel.radio.service.YodelRoom(104, "#BACKCOUNTRY"),
      ),
      textWakeRules = listOf(
        net.boundcorp.yodel.radio.wake.WakeRule(
          id = "r1",
          label = "Backcountry Call",
          engine = net.boundcorp.yodel.radio.wake.WakeEngineType.TEXT_KWS,
          phrase = "backcountry",
          allowedStates = setOf(net.boundcorp.yodel.radio.wake.WakeStateScope.IDLE),
          action = net.boundcorp.yodel.radio.wake.WakeAction(
            net.boundcorp.yodel.radio.wake.WakeActionType.SPEAK_IN_ROOM,
            roomId = 104,
          ),
        ),
      ),
    )

    val uri = net.boundcorp.yodel.radio.protocol.CrewSyncCodec.encode(pack)
    assertTrue(uri.startsWith("yodel://crew/v1?p="))
    val decoded = net.boundcorp.yodel.radio.protocol.CrewSyncCodec.decode(uri)
    assertNotNull(decoded)
    assertEquals("tahoe-powder-99", decoded!!.groupPassphrase)
    assertEquals(net.boundcorp.yodel.radio.transport.RadioProfile.DEEP_SF10_BW250, decoded.radioProfile)
    assertEquals(6, decoded.opusBitrateKbps)
    assertEquals(2, decoded.rooms.size)
    assertEquals("#BACKCOUNTRY", decoded.rooms[1].name)
    assertEquals(1, decoded.textWakeRules.size)
    assertEquals("backcountry", decoded.textWakeRules[0].phrase)
  }

  @Test
  fun yodelStorePersistsConfigAndVoiceFeed() {
    val tmpDir = java.nio.file.Files.createTempDirectory("yodel-store-test").toFile()
    try {
      val store = net.boundcorp.yodel.radio.service.YodelStore(tmpDir)
      val cfg = net.boundcorp.yodel.radio.service.PersistedConfig(
        callsign = "MTROSE",
        groupPassphrase = "chutes-key",
        rooms = listOf(
          net.boundcorp.yodel.radio.service.YodelRoom(101, "#CHAIR4"),
          net.boundcorp.yodel.radio.service.YodelRoom(105, "#SLIDEBOWL"),
        ),
        activeRoomIndex = 1,
        radioProfile = net.boundcorp.yodel.radio.transport.RadioProfile.DEEP_SF10_BW250,
        opusBitrateKbps = 6,
        windDenoiseEnabled = true,
        maxHops = 3,
        volumePttEnabled = false,
        shareLocation = false,
      )
      store.saveConfig(cfg)
      val loadedCfg = store.loadConfig()
      assertNotNull(loadedCfg)
      assertEquals("MTROSE", loadedCfg!!.callsign)
      assertEquals(3, loadedCfg.maxHops)
      assertEquals(false, loadedCfg.volumePttEnabled)
      assertEquals(false, loadedCfg.shareLocation)
      assertEquals("#SLIDEBOWL", loadedCfg.rooms[1].name)

      val pcm = shortArrayOf(100, -200, 300, -400, 500)
      val item = net.boundcorp.yodel.radio.service.VoiceFeedItem(
        id = "in-77-1",
        clipId = 1,
        roomId = 105,
        senderId = 77,
        senderCallsign = "AUDREY",
        chimeName = "C-E",
        transcript = "Meet at the Slide Bowl cornice!",
        isOutgoing = false,
        deliveryStatus = ClipDeliveryStatus.REPAIRED,
        repairedFrames = 2,
        totalFrames = 10,
        durationMs = 600,
        rssiDbm = -78,
        hopCount = 1,
        liveLossPct = 20,
        timestampMs = 1_700_000_000_000L,
        pcmAudio = pcm,
      )
      store.saveFeed(listOf(item))
      val loadedFeed = store.loadFeed()
      assertEquals(1, loadedFeed.size)
      assertEquals("Meet at the Slide Bowl cornice!", loadedFeed[0].transcript)
      assertEquals(1, loadedFeed[0].hopCount)
      assertEquals(20, loadedFeed[0].liveLossPct)
      assertArrayEquals(pcm, loadedFeed[0].pcmAudio)
    } finally {
      tmpDir.deleteRecursively()
    }
  }

  @Test
  fun meshtasticProtobufPrivateAppRoundTripAndFiltering() {
    val crypto = YodelCrypto("open-mesh")
    val pkt = YodelPacket(
      header = YodelHeader(
        type = PacketType.CLIP_TRANSCRIPT,
        roomId = 101,
        senderId = 0x1337,
        clipId = 55,
        hopCount = 0,
        maxHops = 3,
        nonceSalt = 999,
      ),
      payload = YodelPayload.ClipTranscript("Town mesh relay check!"),
    )
    val sealed = crypto.seal(pkt)

    // Verify ToRadio handshake & packet encoding produce non-empty protobufs
    val wantCfg = net.boundcorp.yodel.radio.transport.MeshtasticProtobuf.encodeWantConfig(42)
    assertTrue(wantCfg.isNotEmpty())
    val toRadio = net.boundcorp.yodel.radio.transport.MeshtasticProtobuf.encodeToRadio(
      yodelBytes = sealed,
      channelIndex = 0,
      hopLimit = 3,
    )
    assertTrue(toRadio.size > sealed.size)

    // Simulate receiving that MeshPacket wrapped inside FromRadio with RSSI & SNR
    val meshBytes = net.boundcorp.yodel.radio.transport.MeshtasticProtobuf.encodeMeshPacket(
      yodelBytes = sealed,
      channelIndex = 0,
      hopLimit = 3,
      fromNodeId = 0xAABBCCDDL,
      rssiDbm = -94,
      snrDb = 6.25f,
    )
    val fromRadio = net.boundcorp.yodel.radio.transport.MeshtasticProtobuf.encodeFromRadioPacket(meshBytes)
    val decodedRx = net.boundcorp.yodel.radio.transport.MeshtasticProtobuf.decodeFromRadio(fromRadio)
    assertNotNull(decodedRx)
    assertArrayEquals(sealed, decodedRx!!.yodelBytes)
    assertEquals(0xAABBCCDDL, decodedRx.fromNodeId)
    assertEquals(-94, decodedRx.rssiDbm)
    assertEquals(6.25f, decodedRx.snrDb, 0.01f)

    // Sealed Yodel packet opens cleanly after riding over Meshtastic PRIVATE_APP
    val opened = crypto.open(decodedRx.yodelBytes)
    assertNotNull(opened)
    assertEquals(pkt.payload, opened!!.payload)

    // Non-Yodel / empty FromRadio packets are ignored cleanly
    assertNull(net.boundcorp.yodel.radio.transport.MeshtasticProtobuf.decodeFromRadio(ByteArray(0)))
    assertNull(net.boundcorp.yodel.radio.transport.MeshtasticProtobuf.decodeFromRadio(wantCfg))
  }

  @Test
  fun sherpaModelPackManagerVerifiesSha256AndRejectsTampering() {
    val tmpDir = java.nio.file.Files.createTempDirectory("yodel-sherpa-test").toFile()
    try {
      val encBytes = "fake-encoder-onnx-weights".toByteArray()
      val decBytes = "fake-decoder-onnx-weights".toByteArray()
      val artifacts = listOf(
        net.boundcorp.yodel.radio.speech.SherpaPackArtifact(
          localName = "encoder.int8.onnx",
          url = "mock://encoder",
          expectedBytes = encBytes.size.toLong(),
          expectedSha256 = net.boundcorp.yodel.radio.speech.SherpaModelPackManager.sha256Hex(encBytes),
        ),
        net.boundcorp.yodel.radio.speech.SherpaPackArtifact(
          localName = "decoder.int8.onnx",
          url = "mock://decoder",
          expectedBytes = decBytes.size.toLong(),
          expectedSha256 = net.boundcorp.yodel.radio.speech.SherpaModelPackManager.sha256Hex(decBytes),
        ),
      )

      // 1. Tampered bytes must be rejected and leave pack NOT_INSTALLED / ERROR
      val tamperedMgr = net.boundcorp.yodel.radio.speech.SherpaModelPackManager(
        modelDir = tmpDir,
        artifacts = artifacts,
        streamOpener = { url ->
          val data = if (url.endsWith("encoder")) "CORRUPTED".toByteArray() else decBytes
          java.io.ByteArrayInputStream(data)
        },
      )
      assertFalse(tamperedMgr.isPackInstalled())
      val tamperOk = kotlinx.coroutines.runBlocking { tamperedMgr.downloadBlocking() }
      assertFalse(tamperOk)
      assertEquals(
        net.boundcorp.yodel.radio.speech.SherpaPackState.ERROR,
        tamperedMgr.status.value.state,
      )
      assertTrue(tamperedMgr.status.value.detail.contains("SHA-256 mismatch"))
      assertFalse(tamperedMgr.isPackInstalled())

      // 2. Valid bytes must pass SHA-256 verification and atomically install
      val validMgr = net.boundcorp.yodel.radio.speech.SherpaModelPackManager(
        modelDir = tmpDir,
        artifacts = artifacts,
        streamOpener = { url ->
          val data = if (url.endsWith("encoder")) encBytes else decBytes
          java.io.ByteArrayInputStream(data)
        },
      )
      val ok = kotlinx.coroutines.runBlocking { validMgr.downloadBlocking() }
      assertTrue(ok)
      assertTrue(validMgr.isPackInstalled())
      assertEquals(
        net.boundcorp.yodel.radio.speech.SherpaPackState.INSTALLED,
        validMgr.status.value.state,
      )
      assertEquals(100, validMgr.status.value.progressPct)

      // 3. Uninstall cleans files and resets state
      validMgr.uninstall()
      assertFalse(validMgr.isPackInstalled())
      assertEquals(
        net.boundcorp.yodel.radio.speech.SherpaPackState.NOT_INSTALLED,
        validMgr.status.value.state,
      )
    } finally {
      tmpDir.deleteRecursively()
    }
  }

  @Test
  fun pebbleBridgeAppMessageCodecRoundTripAndInboxBudget() {
    val cases = listOf(
      net.boundcorp.yodel.radio.pebble.PebbleBridge.CMD_PTT_DOWN to net.boundcorp.yodel.radio.pebble.PebbleCommand.PTT_DOWN,
      net.boundcorp.yodel.radio.pebble.PebbleBridge.CMD_PTT_UP to net.boundcorp.yodel.radio.pebble.PebbleCommand.PTT_UP,
      net.boundcorp.yodel.radio.pebble.PebbleBridge.CMD_ASYNC_TOGGLE to net.boundcorp.yodel.radio.pebble.PebbleCommand.ASYNC_TOGGLE,
      net.boundcorp.yodel.radio.pebble.PebbleBridge.CMD_ROOM_NEXT to net.boundcorp.yodel.radio.pebble.PebbleCommand.ROOM_NEXT,
      net.boundcorp.yodel.radio.pebble.PebbleBridge.CMD_ROOM_PREV to net.boundcorp.yodel.radio.pebble.PebbleCommand.ROOM_PREV,
      net.boundcorp.yodel.radio.pebble.PebbleBridge.CMD_REPLAY_LAST to net.boundcorp.yodel.radio.pebble.PebbleCommand.REPLAY_LAST,
      net.boundcorp.yodel.radio.pebble.PebbleBridge.CMD_MUTE_TOGGLE to net.boundcorp.yodel.radio.pebble.PebbleCommand.MUTE_TOGGLE,
    )
    for ((wireVal, expected) in cases) {
      val json = """[{"key":0,"type":"int","length":4,"value":$wireVal}]"""
      assertEquals(expected, net.boundcorp.yodel.radio.pebble.PebbleBridge.decodeCommandPayload(json))
    }
    assertNull(net.boundcorp.yodel.radio.pebble.PebbleBridge.decodeCommandPayload("""[{"key":0,"value":99}]"""))
    assertNull(net.boundcorp.yodel.radio.pebble.PebbleBridge.decodeCommandPayload("not-json"))

    // Worst-case HUD payload with overlong caption must truncate to 72 chars and fit inside 256B Pebble inbox
    val longCaption = "AUDREY: " + "x".repeat(120)
    val payload = net.boundcorp.yodel.radio.pebble.PebbleBridge.encodeWatchStatePayload(
      roomName = "#LONG-RANGE-CHANNEL-NAME-OVERFLOW",
      statusText = "RX: AUDREY-CALLSIGN-OVERFLOW-TEXT",
      unreadCount = 12,
      rssiDbm = -91,
      captionText = longCaption,
    )
    assertEquals(5, payload.length())
    val capObj = payload.getJSONObject(4)
    assertEquals(net.boundcorp.yodel.radio.pebble.PebbleBridge.KEY_CAPTION_TEXT, capObj.getInt("key"))
    assertEquals(72, capObj.getString("value").length)

    val dictBytes = net.boundcorp.yodel.radio.pebble.PebbleBridge.estimateBinaryDictBytes(payload)
    assertTrue("Pebble binary dict ($dictBytes B) exceeds 256 B inbox", dictBytes <= 256)

    // Without caption, only 4 tuples are emitted
    val noCap = net.boundcorp.yodel.radio.pebble.PebbleBridge.encodeWatchStatePayload(
      roomName = "#MAIN",
      statusText = "READY",
      unreadCount = 0,
      rssiDbm = 0,
      captionText = null,
    )
    assertEquals(4, noCap.length())
  }

  @Test
  fun windDenoiserButterworthHpfRejectsSub120HzWindRumble() {
    val sr = 48_000.0
    val frameSamples = 2_880 // 60 ms @ 48 kHz

    // 1. Pure 45 Hz helmet wind rumble should be heavily attenuated (>= 15 dB after filter settles)
    val windDenoiser = net.boundcorp.yodel.radio.audio.WindDenoiser(hpfCutoffHz = 120.0, sampleRateHz = sr)
    var windCutDb = 0f
    for (f in 0 until 6) {
      val pcm = ShortArray(frameSamples) { i ->
        val sampleIdx = f * frameSamples + i
        (sin(2.0 * PI * 45.0 * sampleIdx / sr) * 14_000.0).toInt().toShort()
      }
      val res = windDenoiser.processInPlace(pcm)
      if (f >= 2) windCutDb = res.reductionDb
    }
    assertTrue("Expected >= 15 dB rumble cut at 45 Hz, got $windCutDb dB", windCutDb >= 15.0f)

    // 2. 600 Hz human voice formant must pass through cleanly (< 1.5 dB attenuation)
    val voiceDenoiser = net.boundcorp.yodel.radio.audio.WindDenoiser(hpfCutoffHz = 120.0, sampleRateHz = sr)
    var voiceLossDb = 0f
    for (f in 0 until 4) {
      val pcm = ShortArray(frameSamples) { i ->
        val sampleIdx = f * frameSamples + i
        (sin(2.0 * PI * 600.0 * sampleIdx / sr) * 12_000.0).toInt().toShort()
      }
      val res = voiceDenoiser.processInPlace(pcm)
      if (f >= 2) voiceLossDb = res.reductionDb
    }
    assertTrue("Expected < 1.5 dB passband loss at 600 Hz, got $voiceLossDb dB", voiceLossDb < 1.5f)
  }

  @Test
  fun encryptedBeaconGpsBackwardCompatAndLocationPinRoundTrip() {
    val crypto = YodelCrypto("crew-mesh-key")
    val wrongCrypto = YodelCrypto("other-crew")

    // 1. BEACON with encrypted GPS coordinates
    val gpsBeacon = YodelPacket(
      header = YodelHeader(
        type = PacketType.BEACON,
        roomId = 101,
        senderId = 0xA001,
        clipId = 0,
        hopCount = 0,
        maxHops = 2,
        nonceSalt = 4101,
      ),
      payload = YodelPayload.Beacon(
        batteryPct = 92,
        callsign = "AUDREY",
        latE7 = 393_315_000,
        lonE7 = -1_198_810_000,
        altM = 2558,
      ),
    )
    val gpsWire = crypto.seal(gpsBeacon)
    assertTrue("GPS BEACON should stay compact (<= 64 B), got ${gpsWire.size}", gpsWire.size <= 64)
    val decodedGps = crypto.open(gpsWire)
    assertNotNull(decodedGps)
    val beaconOut = decodedGps!!.payload as YodelPayload.Beacon
    assertEquals("AUDREY", beaconOut.callsign)
    assertEquals(92, beaconOut.batteryPct)
    assertEquals(393_315_000, beaconOut.latE7)
    assertEquals(-1_198_810_000, beaconOut.lonE7)
    assertEquals(2558, beaconOut.altM)

    // 2. Legacy BEACON without GPS coordinates still decodes cleanly
    val legacyBeacon = YodelPacket(
      header = YodelHeader(
        type = PacketType.BEACON,
        roomId = 101,
        senderId = 0xB002,
        clipId = 0,
        nonceSalt = 4102,
      ),
      payload = YodelPayload.Beacon(batteryPct = 77, callsign = "RELAY-1"),
    )
    val legacyOut = crypto.open(crypto.seal(legacyBeacon))!!.payload as YodelPayload.Beacon
    assertEquals("RELAY-1", legacyOut.callsign)
    assertNull(legacyOut.latE7)
    assertNull(legacyOut.lonE7)
    assertNull(legacyOut.altM)

    // 3. LOCATION_PIN encrypted round-trip + relay hopCount increment + wrong-key rejection
    val pinPkt = YodelPacket(
      header = YodelHeader(
        type = PacketType.LOCATION_PIN,
        roomId = 101,
        senderId = 0xA001,
        clipId = 88,
        hopCount = 0,
        maxHops = 3,
        nonceSalt = 4103,
      ),
      payload = YodelPayload.LocationPin(
        latE7 = 393_298_000,
        lonE7 = -1_198_832_000,
        altM = 2540,
        label = "Meet Point",
      ),
    )
    val pinWire = crypto.seal(pinPkt)
    assertNull(wrongCrypto.open(pinWire))
    val relayedPin = pinWire.copyOf()
    val hb = relayedPin[7].toInt() and 0xFF
    relayedPin[7] = ((((hb ushr 4) + 1) shl 4) or (hb and 0x0F)).toByte()
    val openedPin = crypto.open(relayedPin)
    assertNotNull(openedPin)
    assertEquals(PacketType.LOCATION_PIN, openedPin!!.header.type)
    assertEquals(1, openedPin.header.hopCount)
    val pinOut = openedPin.payload as YodelPayload.LocationPin
    assertEquals(393_298_000, pinOut.latE7)
    assertEquals(-1_198_832_000, pinOut.lonE7)
    assertEquals(2540, pinOut.altM)
    assertEquals("Meet Point", pinOut.label)
  }

  @Test
  fun wakeArbiterThresholdTuningWindGuardAndPersistence() {
    val tmpDir = java.nio.file.Files.createTempDirectory("yodel-wake-thresh").toFile()
    try {
      val storeFile = java.io.File(tmpDir, "wake_rules.json")
      val arbiter = net.boundcorp.yodel.radio.wake.WakeArbiter(storageFile = storeFile)
      val firstRule = arbiter.getRules().first { it.phrase.equals("over", ignoreCase = true) }

      // Clamping bounds (0.50 .. 0.95)
      assertEquals(0.50f, arbiter.setRuleThreshold(firstRule.id, 0.20f)!!, 0.001f)
      assertEquals(0.95f, arbiter.setRuleThreshold(firstRule.id, 0.99f)!!, 0.001f)
      assertEquals(0.80f, arbiter.setRuleThreshold(firstRule.id, 0.80f)!!, 0.001f)

      // 0.82 confidence passes in calm air (0 dB wind cut)
      val calmHit = arbiter.evaluatePhrase(
        spokenText = "over",
        confidence = 0.82f,
        currentState = net.boundcorp.yodel.radio.wake.WakeStateScope.ACTIVE_TX,
        windCutDb = 0f,
        nowMs = 10_000L,
      )
      assertNotNull(calmHit)

      // Same 0.82 confidence is rejected in heavy wind (15 dB cut -> +0.05 wind guard -> 0.85 effective)
      val windBlocked = arbiter.evaluatePhrase(
        spokenText = "over",
        confidence = 0.82f,
        currentState = net.boundcorp.yodel.radio.wake.WakeStateScope.ACTIVE_TX,
        windCutDb = 15f,
        nowMs = 20_000L,
      )
      assertNull(windBlocked)

      // 0.86 confidence clears the wind-guarded threshold cleanly
      val windHit = arbiter.evaluatePhrase(
        spokenText = "over",
        confidence = 0.86f,
        currentState = net.boundcorp.yodel.radio.wake.WakeStateScope.ACTIVE_TX,
        windCutDb = 15f,
        nowMs = 30_000L,
      )
      assertNotNull(windHit)

      // Reload from disk and assert threshold persisted
      val reloaded = net.boundcorp.yodel.radio.wake.WakeArbiter(storageFile = storeFile)
      val persisted = reloaded.getRules().first { it.id == firstRule.id }
      assertEquals(0.80f, persisted.threshold, 0.001f)
    } finally {
      tmpDir.deleteRecursively()
    }
  }

  @Test
  fun yodelStorePersistsAndPrunesCrewPinsAndPeerGpsCache() {
    val tmpDir = java.nio.file.Files.createTempDirectory("yodel-map-cache").toFile()
    try {
      val store = net.boundcorp.yodel.radio.service.YodelStore(tmpDir)
      val now = 1_750_000_000_000L
      val staleTs = now - (30L * 60L * 60L * 1000L) // 30 hours old (exceeds 24h TTL)

      val peers = listOf(
        net.boundcorp.yodel.radio.service.PeerRider(
          senderId = 0xA001,
          callsign = "AUDREY",
          chimeName = "E-C",
          rssiDbm = -76,
          lastSeenMs = now - 5_000L,
          lat = 39.3315,
          lon = -119.8810,
          altM = 2558,
          gpsUpdatedAtMs = now - 5_000L,
        ),
        net.boundcorp.yodel.radio.service.PeerRider(
          senderId = 0xB002,
          callsign = "OLD-NODE",
          chimeName = "C-E",
          rssiDbm = -102,
          lastSeenMs = staleTs,
          lat = 39.3000,
          lon = -119.8000,
          altM = 2000,
          gpsUpdatedAtMs = staleTs,
        ),
      )
      val pins = listOf(
        net.boundcorp.yodel.radio.service.CrewPin(
          id = "pin-a001-1",
          senderId = 0xA001,
          senderCallsign = "AUDREY",
          label = "Meet Point",
          lat = 39.3298,
          lon = -119.8832,
          altM = 2540,
          timestampMs = now - 2_000L,
        ),
        net.boundcorp.yodel.radio.service.CrewPin(
          id = "pin-stale",
          senderId = 0xB002,
          senderCallsign = "OLD-NODE",
          label = "Expired Pin",
          lat = 39.3100,
          lon = -119.8100,
          altM = 2100,
          timestampMs = staleTs,
        ),
      )

      store.saveMapCache(peers, pins)
      val loaded = store.loadMapCache(nowMs = now)
      assertEquals(1, loaded.peers.size)
      assertEquals("AUDREY", loaded.peers[0].callsign)
      assertEquals(39.3315, loaded.peers[0].lat!!, 0.00001)
      assertEquals(-119.8810, loaded.peers[0].lon!!, 0.00001)
      assertEquals(2558, loaded.peers[0].altM)

      assertEquals(1, loaded.pins.size)
      assertEquals("Meet Point", loaded.pins[0].label)
      assertEquals(2540, loaded.pins[0].altM)
    } finally {
      tmpDir.deleteRecursively()
    }
  }

  @Test
  fun pebblePinAlertFormattingAnd256ByteBudget() {
    val withGps = net.boundcorp.yodel.radio.pebble.PebbleBridge.formatPinAlertCaption(
      senderCallsign = "AUDREY",
      label = "Meet Point",
      selfLat = 39.3280,
      selfLon = -119.8850,
      pinLat = 39.3298,
      pinLon = -119.8832,
    )
    assertTrue("Expected PIN: prefix, got $withGps", withGps.startsWith("PIN: Meet Point ("))
    assertTrue("Expected NE bearing in $withGps", withGps.contains("m NE - AUDREY)"))
    assertTrue(withGps.length <= 72)

    val noGps = net.boundcorp.yodel.radio.pebble.PebbleBridge.formatPinAlertCaption(
      senderCallsign = "AUDREY",
      label = "Staging",
      selfLat = null,
      selfLon = null,
      pinLat = 39.3298,
      pinLon = -119.8832,
    )
    assertEquals("PIN: Staging (AUDREY)", noGps)

    val payload = net.boundcorp.yodel.radio.pebble.PebbleBridge.encodeWatchStatePayload(
      roomName = "#MAIN",
      statusText = "READY",
      unreadCount = 3,
      rssiDbm = -79,
      captionText = withGps,
    )
    val bytes = net.boundcorp.yodel.radio.pebble.PebbleBridge.estimateBinaryDictBytes(payload)
    assertTrue("Pebble pin alert dict ($bytes B) exceeds 256 B inbox", bytes <= 256)
  }

  @Test
  fun yodelStorePerRoomClearPrunesOnlyRemovedPcmFiles() {
    val tmpDir = java.nio.file.Files.createTempDirectory("yodel-room-clear").toFile()
    try {
      val store = net.boundcorp.yodel.radio.service.YodelStore(tmpDir)
      val clipMain = net.boundcorp.yodel.radio.service.VoiceFeedItem(
        id = "in-1-101",
        clipId = 1,
        roomId = 101,
        senderId = 1,
        senderCallsign = "AUDREY",
        chimeName = "E-C",
        transcript = "Main channel clip",
        isOutgoing = false,
        deliveryStatus = ClipDeliveryStatus.LIVE_CLEAN,
        repairedFrames = 0,
        totalFrames = 4,
        durationMs = 240,
        rssiDbm = -75,
        timestampMs = 1_750_000_000_000L,
        pcmAudio = shortArrayOf(10, 20, 30, 40),
      )
      val clipSquad = clipMain.copy(
        id = "in-2-102",
        clipId = 2,
        roomId = 102,
        transcript = "Squad channel clip",
        pcmAudio = shortArrayOf(-10, -20, -30, -40),
      )

      store.saveFeed(listOf(clipMain, clipSquad))
      val feedDir = java.io.File(tmpDir, "yodel_feed")
      assertTrue(java.io.File(feedDir, "in-1-101.pcm").exists())
      assertTrue(java.io.File(feedDir, "in-2-102.pcm").exists())

      // Clearing room 102 keeps room 101 audio and deletes orphaned room 102 PCM file
      store.saveFeed(listOf(clipMain))
      assertTrue(java.io.File(feedDir, "in-1-101.pcm").exists())
      assertFalse(java.io.File(feedDir, "in-2-102.pcm").exists())
      val reloaded = store.loadFeed()
      assertEquals(1, reloaded.size)
      assertEquals(101, reloaded[0].roomId)
    } finally {
      tmpDir.deleteRecursively()
    }
  }

  @Test
  fun crewSyncAndStorePersistMeshtasticTextOnlyOptIn() {
    // 1. CrewSyncCodec encodes & decodes mtxt=false and mtxt=true
    val voiceMeshPack = net.boundcorp.yodel.radio.protocol.CrewSyncPack(
      groupPassphrase = "private-shortfast",
      radioProfile = net.boundcorp.yodel.radio.transport.RadioProfile.LIVE_SF7_BW500,
      opusBitrateKbps = 8,
      rooms = listOf(net.boundcorp.yodel.radio.service.YodelRoom(101, "#MAIN")),
      textWakeRules = emptyList(),
      meshtasticTextOnly = false,
    )
    val uriFalse = net.boundcorp.yodel.radio.protocol.CrewSyncCodec.encode(voiceMeshPack)
    val decodedFalse = net.boundcorp.yodel.radio.protocol.CrewSyncCodec.decode(uriFalse)
    assertNotNull(decodedFalse)
    assertEquals(false, decodedFalse!!.meshtasticTextOnly)

    val textOnlyPack = voiceMeshPack.copy(meshtasticTextOnly = true)
    val uriTrue = net.boundcorp.yodel.radio.protocol.CrewSyncCodec.encode(textOnlyPack)
    val decodedTrue = net.boundcorp.yodel.radio.protocol.CrewSyncCodec.decode(uriTrue)
    assertNotNull(decodedTrue)
    assertEquals(true, decodedTrue!!.meshtasticTextOnly)

    // 2. Legacy QR URI without mtxt field defaults safely to true (good public-mesh citizen)
    val legacyJson = """{"v":1,"pass":"open-mesh","prof":"SF7","kbps":8,"rooms":[[101,"#MAIN"]],"wake":[]}"""
    val legacyB64 = java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(legacyJson.encodeToByteArray())
    val decodedLegacy = net.boundcorp.yodel.radio.protocol.CrewSyncCodec.decode("yodel://crew/v1?p=$legacyB64")
    assertNotNull(decodedLegacy)
    assertEquals(true, decodedLegacy!!.meshtasticTextOnly)

    // 3. YodelStore persists meshtasticTextOnly across restarts
    val tmpDir = java.nio.file.Files.createTempDirectory("yodel-mtxt-store").toFile()
    try {
      val store = net.boundcorp.yodel.radio.service.YodelStore(tmpDir)
      store.saveConfig(
        net.boundcorp.yodel.radio.service.PersistedConfig(
          callsign = "CREW-1",
          groupPassphrase = "open-mesh",
          rooms = listOf(net.boundcorp.yodel.radio.service.YodelRoom(101, "#MAIN")),
          activeRoomIndex = 0,
          radioProfile = net.boundcorp.yodel.radio.transport.RadioProfile.LIVE_SF7_BW500,
          opusBitrateKbps = 8,
          windDenoiseEnabled = true,
          maxHops = 2,
          meshtasticTextOnly = false,
        ),
      )
      assertEquals(false, store.loadConfig()!!.meshtasticTextOnly)
    } finally {
      tmpDir.deleteRecursively()
    }
  }
}
