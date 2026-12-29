#include <assert.h>
#include <math.h>
#include <stdio.h>
#include <string.h>
#include "yodel_cad_fallback.h"
#include "yodel_relay_core.h"
#include "yodel_serial_bridge.h"

using namespace yodel_fw;

static void makePacket(
    uint8_t* buf,
    size_t len,
    uint8_t ver,
    uint8_t type,
    uint16_t roomId,
    uint16_t senderId,
    uint16_t clipId,
    uint8_t hopCount,
    uint8_t maxHops,
    uint32_t salt) {
  memset(buf, 0xAB, len);
  buf[0] = static_cast<uint8_t>(((ver & 0x0F) << 4) | (type & 0x0F));
  buf[1] = static_cast<uint8_t>((roomId >> 8) & 0xFF);
  buf[2] = static_cast<uint8_t>(roomId & 0xFF);
  buf[3] = static_cast<uint8_t>((senderId >> 8) & 0xFF);
  buf[4] = static_cast<uint8_t>(senderId & 0xFF);
  buf[5] = static_cast<uint8_t>((clipId >> 8) & 0xFF);
  buf[6] = static_cast<uint8_t>(clipId & 0xFF);
  buf[7] = static_cast<uint8_t>(((hopCount & 0x0F) << 4) | (maxHops & 0x0F));
  buf[8] = static_cast<uint8_t>((salt >> 24) & 0xFF);
  buf[9] = static_cast<uint8_t>((salt >> 16) & 0xFF);
  buf[10] = static_cast<uint8_t>((salt >> 8) & 0xFF);
  buf[11] = static_cast<uint8_t>(salt & 0xFF);
}

int main() {
  // 1. Dedup key ignores hopCount/maxHops (loop safety) but distinguishes packet type & salt
  uint8_t p0[40], p1[40], pEnd[40];
  makePacket(p0, sizeof(p0), 2, 1, 101, 0x1234, 7, 0, 3, 0x00000042);
  makePacket(p1, sizeof(p1), 2, 1, 101, 0x1234, 7, 1, 3, 0x00000042);
  makePacket(pEnd, sizeof(pEnd), 2, 2, 101, 0x1234, 7, 0, 3, 0x00000042);
  assert(packetDedupKey(p0) == packetDedupKey(p1));
  assert(packetDedupKey(p0) != packetDedupKey(pEnd));

  // 2. DedupRing handles key 0 and evicts oldest after 64 unique entries
  DedupRing<64> ring;
  assert(ring.markSeenIfNew(0ULL) == true);
  assert(ring.markSeenIfNew(0ULL) == false);
  for (uint64_t i = 1; i < 64; ++i) {
    assert(ring.markSeenIfNew(i) == true);
  }
  assert(ring.size() == 64);
  assert(ring.markSeenIfNew(0ULL) == false);
  // Inserting 65th unique key evicts slot 0 (key 0ULL)
  assert(ring.markSeenIfNew(999ULL) == true);
  assert(ring.markSeenIfNew(0ULL) == true);

  // 3. BlindRelayEngine: rejects bad version, short packet, hopCount >= maxHops
  BlindRelayEngine engine;
  uint8_t badVer[40], tooShort[20], hopExhausted[40];
  makePacket(badVer, sizeof(badVer), 1, 1, 101, 1, 1, 0, 2, 1);
  makePacket(tooShort, sizeof(tooShort), 2, 1, 101, 1, 1, 0, 2, 2);
  makePacket(hopExhausted, sizeof(hopExhausted), 2, 1, 101, 1, 1, 2, 2, 3);
  assert(!engine.scheduleIfEligible(badVer, sizeof(badVer), 1000));
  assert(!engine.scheduleIfEligible(tooShort, sizeof(tooShort), 1000));
  assert(!engine.scheduleIfEligible(hopExhausted, sizeof(hopExhausted), 1000));

  // 4. Local TX packets are marked seen and never self-relayed
  uint8_t localTx[48];
  makePacket(localTx, sizeof(localTx), 2, 1, 101, 0xCAFE, 9, 0, 2, 55);
  engine.markLocalTx(localTx, sizeof(localTx));
  assert(!engine.scheduleIfEligible(localTx, sizeof(localTx), 1000));

  // 5. Multi-slot FIFO queue handles 4 back-to-back Opus frames without overwriting earlier slots
  for (uint32_t i = 0; i < 4; ++i) {
    uint8_t pkt[64];
    makePacket(pkt, sizeof(pkt), 2, 1, 101, 0xA001, 12, 0, 3, 100 + i);
    assert(engine.scheduleIfEligible(pkt, sizeof(pkt), 2000 + i));
  }
  assert(engine.pendingCount() == 4);

  // Duplicate 1-hop copy of salt=100 must be rejected (loop prevention)
  uint8_t dupHop1[64];
  makePacket(dupHop1, sizeof(dupHop1), 2, 1, 101, 0xA001, 12, 1, 3, 100);
  assert(!engine.scheduleIfEligible(dupHop1, sizeof(dupHop1), 2005));

  // Pop all 4 after backoff expires and verify hopCount incremented 0 -> 1, maxHops preserved (3)
  uint8_t out[240];
  uint16_t outLen = 0;
  int popped = 0;
  while (engine.popDue(2100, out, &outLen)) {
    assert(outLen == 64);
    assert(((out[7] >> 4) & 0x0F) == 1);  // hopCount == 1
    assert((out[7] & 0x0F) == 3);         // maxHops == 3
    popped++;
  }
  assert(popped == 4);
  assert(engine.relayedCount() == 4);
  assert(engine.pendingCount() == 0);

  // 6. BLE CONFIG parser: valid US915 SF7/500k +22dBm & SF10/250k, plus invalid band/SF rejection
  BleRadioConfig cfg;
  // 915000 kHz = 0x000DF638, SF7, BW 500 = 0x01F4, +22 dBm
  const uint8_t cfgSf7[8] = {0x00, 0x0D, 0xF6, 0x38, 7, 0x01, 0xF4, 22};
  assert(parseBleConfig(cfgSf7, sizeof(cfgSf7), &cfg));
  assert(fabs(cfg.freqMhz - 915.0f) < 0.001f);
  assert(cfg.sf == 7);
  assert(fabs(cfg.bwKhz - 500.0f) < 0.001f);
  assert(cfg.txDbm == 22);

  // Out-of-band frequency (433 MHz) or bad SF (3) rejected
  const uint8_t badFreq[8] = {0x00, 0x06, 0x9B, 0x68, 7, 0x01, 0xF4, 22};
  const uint8_t badSf[8] = {0x00, 0x0D, 0xF6, 0x38, 3, 0x01, 0xF4, 22};
  assert(!parseBleConfig(badFreq, sizeof(badFreq), &cfg));
  assert(!parseBleConfig(badSf, sizeof(badSf), &cfg));

  // 7. BLE RX notify framing: signed negative RSSI (-112 dBm) & negative SNR (-6.25 dB -> -25)
  uint8_t notifyBuf[64];
  const uint8_t sampleRaw[4] = {0x21, 0x00, 0x65, 0xAA};
  size_t nLen = encodeBleRxNotify(-112, -6.25f, sampleRaw, sizeof(sampleRaw), notifyBuf, sizeof(notifyBuf));
  assert(nLen == 7);
  int16_t decodedRssi = static_cast<int16_t>((notifyBuf[0] << 8) | notifyBuf[1]);
  int8_t decodedSnrQ = static_cast<int8_t>(notifyBuf[2]);
  assert(decodedRssi == -112);
  assert(decodedSnrQ == -25);
  assert(memcmp(notifyBuf + 3, sampleRaw, sizeof(sampleRaw)) == 0);

  // 8. Encrypted GPS BEACON (type=4, 44B) & 2x resilient LOCATION_PIN (type=6, 56B) blind-relay pass-through
  uint8_t gpsBeacon[44], pinTx1[56], pinTx2[56];
  makePacket(gpsBeacon, sizeof(gpsBeacon), 2, YODEL_PKT_BEACON, 101, 0xA001, 0, 0, 2, 7001);
  makePacket(pinTx1, sizeof(pinTx1), 2, YODEL_PKT_LOCATION_PIN, 101, 0xA001, 42, 0, 3, 7002);
  makePacket(pinTx2, sizeof(pinTx2), 2, YODEL_PKT_LOCATION_PIN, 101, 0xA001, 42, 0, 3, 7003);
  assert(engine.scheduleIfEligible(gpsBeacon, sizeof(gpsBeacon), 5000));
  assert(engine.scheduleIfEligible(pinTx1, sizeof(pinTx1), 5005));
  assert(engine.scheduleIfEligible(pinTx2, sizeof(pinTx2), 5045));
  assert(engine.pendingCount() == 3);
  // Echo of pinTx1 at hop=1 must be rejected by loop guard
  uint8_t pinEcho[56];
  memcpy(pinEcho, pinTx1, sizeof(pinTx1));
  pinEcho[7] = static_cast<uint8_t>((1 << 4) | 3);
  assert(!engine.scheduleIfEligible(pinEcho, sizeof(pinEcho), 5050));

  // Verify control backoff (>=20 ms) holds at 5015 and pops all 3 cleanly by 5120 with ciphertext intact
  assert(!engine.popDue(5015, out, &outLen));
  int gpsPopped = 0;
  while (engine.popDue(5120, out, &outLen)) {
    const uint8_t t = out[0] & 0x0F;
    assert(t == YODEL_PKT_BEACON || t == YODEL_PKT_LOCATION_PIN);
    assert(((out[7] >> 4) & 0x0F) == 1);  // hopCount incremented 0 -> 1
    // Ciphertext + GCM tag bytes [12..outLen) must remain untouched byte-for-byte
    for (size_t k = 12; k < outLen; ++k) {
      assert(out[k] == 0xAB);
    }
    gpsPopped++;
  }
  assert(gpsPopped == 3);

  // 9. Rejects invalid packet types (0, 11, 15) and excessive maxHops (0, 15)
  uint8_t badType0[40], badType11[40], badHops15[40];
  makePacket(badType0, sizeof(badType0), 2, 0, 101, 1, 1, 0, 2, 8001);
  makePacket(badType11, sizeof(badType11), 2, 11, 101, 1, 1, 0, 2, 8002);
  makePacket(badHops15, sizeof(badHops15), 2, YODEL_PKT_LOCATION_PIN, 101, 1, 1, 0, 15, 8003);
  assert(!engine.scheduleIfEligible(badType0, sizeof(badType0), 6000));
  assert(!engine.scheduleIfEligible(badType11, sizeof(badType11), 6000));
  assert(!engine.scheduleIfEligible(badHops15, sizeof(badHops15), 6000));

  // 10. 32-bit millis() wraparound safety (0xFFFFFFFA -> 0x00000040)
  uint8_t wrapPkt[48];
  makePacket(wrapPkt, sizeof(wrapPkt), 2, YODEL_PKT_LOCATION_PIN, 101, 0xA001, 99, 0, 2, 9001);
  assert(engine.scheduleIfEligible(wrapPkt, sizeof(wrapPkt), 0xFFFFFFFAU));
  assert(!engine.popDue(0xFFFFFFFEU, out, &outLen));
  assert(engine.popDue(0x00000040U, out, &outLen));
  assert(outLen == sizeof(wrapPkt));
  assert(((out[7] >> 4) & 0x0F) == 1);

  // 11. USB-Serial RF Bridge: formatSerialRxLine & YTX round-trip
  uint8_t serPkt[30];
  makePacket(serPkt, sizeof(serPkt), 2, YODEL_PKT_BEACON, 101, 0xA001, 0, 0, 2, 0x778899AAU);
  char rxLine[YODEL_SERIAL_LINE_MAX];
  size_t rxLen = formatSerialRxLine(-82, 6.25f, serPkt, sizeof(serPkt), rxLine, sizeof(rxLine));
  assert(rxLen > 0);
  assert(strncmp(rxLine, "YRX,-82,25,", 11) == 0);
  assert(rxLine[rxLen - 1] == '\n');

  char ytxCmd[YODEL_SERIAL_LINE_MAX];
  snprintf(ytxCmd, sizeof(ytxCmd), "YTX,%s", rxLine + 11);
  SerialCommand parsedTx = parseSerialCommand(ytxCmd);
  assert(parsedTx.kind == SerialCmdKind::TX_PACKET);
  assert(parsedTx.packetLen == sizeof(serPkt));
  assert(memcmp(parsedTx.packet, serPkt, sizeof(serPkt)) == 0);

  // 12. USB-Serial RF Bridge: YCFG, YRELAY, YSTAT parsing & validation
  SerialCommand parsedCfg = parseSerialCommand("YCFG,915000,10,250,22");
  assert(parsedCfg.kind == SerialCmdKind::SET_CONFIG);
  assert(fabsf(parsedCfg.config.freqMhz - 915.0f) < 0.01f);
  assert(parsedCfg.config.sf == 10);
  assert(fabsf(parsedCfg.config.bwKhz - 250.0f) < 0.01f);
  assert(parsedCfg.config.txDbm == 22);

  SerialCommand parsedRelayOff = parseSerialCommand("YRELAY,0");
  assert(parsedRelayOff.kind == SerialCmdKind::SET_RELAY);
  assert(!parsedRelayOff.relayEnabled);

  SerialCommand parsedStat = parseSerialCommand("YSTAT");
  assert(parsedStat.kind == SerialCmdKind::GET_STAT);

  // 13. USB-Serial RF Bridge rejects malformed hex, short packets, out-of-band freq, trailing junk, and unknown cmds
  assert(parseSerialCommand("YTX,ABCD").kind == SerialCmdKind::INVALID);        // < 24B min
  assert(parseSerialCommand("YTX,ZZZZZZZZ").kind == SerialCmdKind::INVALID);    // non-hex
  assert(parseSerialCommand("YCFG,433000,7,500,22").kind == SerialCmdKind::INVALID);  // out-of-band
  assert(parseSerialCommand("YCFG,915000,7,500,22,junk").kind == SerialCmdKind::INVALID);  // trailing junk
  assert(parseSerialCommand("YRELAY,9").kind == SerialCmdKind::INVALID);
  assert(parseSerialCommand("YRELAY,1extra").kind == SerialCmdKind::INVALID);
  assert(parseSerialCommand("UNKNOWN,1").kind == SerialCmdKind::INVALID);

  // 14. TxRingQueue<4> preserves FIFO bursts & counts overflow cleanly without corrupting queued frames
  TxRingQueue<4> txq;
  assert(txq.empty());
  for (uint8_t i = 0; i < 4; ++i) {
    uint8_t fp[26];
    makePacket(fp, sizeof(fp), 2, YODEL_PKT_CLIP_FRAME, 101, 0xA001, 42, 0, 2, 1000U + i);
    assert(txq.push(fp, sizeof(fp), (i % 2) == 0));
  }
  uint8_t overflowPkt[26];
  makePacket(overflowPkt, sizeof(overflowPkt), 2, YODEL_PKT_CLIP_END, 101, 0xA001, 42, 0, 2, 1999U);
  assert(!txq.push(overflowPkt, sizeof(overflowPkt), false));
  assert(txq.droppedCount() == 1);
  assert(txq.size() == 4);
  for (uint8_t i = 0; i < 4; ++i) {
    uint8_t popped[YODEL_MAX_PACKET_LEN];
    uint16_t popLen = 0;
    bool fromSer = false;
    assert(txq.pop(popped, &popLen, &fromSer));
    assert(popLen == 26);
    assert(fromSer == ((i % 2) == 0));
    uint32_t salt = (static_cast<uint32_t>(popped[8]) << 24) |
                    (static_cast<uint32_t>(popped[9]) << 16) |
                    (static_cast<uint32_t>(popped[10]) << 8) |
                    static_cast<uint32_t>(popped[11]);
    assert(salt == 1000U + i);
  }
  assert(txq.empty());

  // 15. encodeBleConfig <-> parseBleConfig lossless round-trip
  BleRadioConfig srcCfg;
  srcCfg.freqMhz = 915.0f;
  srcCfg.sf = 10;
  srcCfg.bwKhz = 250.0f;
  srcCfg.txDbm = 20;
  uint8_t encodedCfg[8];
  encodeBleConfig(srcCfg, encodedCfg);
  BleRadioConfig decodedCfg;
  assert(parseBleConfig(encodedCfg, sizeof(encodedCfg), &decodedCfg));
  assert(fabsf(decodedCfg.freqMhz - 915.0f) < 0.01f);
  assert(decodedCfg.sf == 10);
  assert(fabsf(decodedCfg.bwKhz - 250.0f) < 0.01f);
  assert(decodedCfg.txDbm == 20);

  // 16. MEDIA_CHUNK (type=7) & MEDIA_END (type=8) blind-relay ciphertext intact + wider backoff
  {
    BlindRelayEngine mediaRelay;
    uint8_t mChunk[208];
    makePacket(mChunk, sizeof(mChunk), 2, YODEL_PKT_MEDIA_CHUNK, 101, 0xA001, 777, 0, 2, 9101);
    uint8_t mEnd[64];
    makePacket(mEnd, sizeof(mEnd), 2, YODEL_PKT_MEDIA_END, 101, 0xA001, 777, 0, 2, 9102);

    assert(isValidPacketType(YODEL_PKT_MEDIA_CHUNK));
    assert(isValidPacketType(YODEL_PKT_MEDIA_END));
    assert(isValidPacketType(YODEL_PKT_SYNC_INVENTORY));
    assert(isValidPacketType(YODEL_PKT_SYNC_REQUEST));
    assert(!isValidPacketType(11));
    assert(mediaRelay.scheduleIfEligible(mChunk, sizeof(mChunk), 5000));
    assert(mediaRelay.scheduleIfEligible(mEnd, sizeof(mEnd), 5000));
    // Must not fire before minimum 35ms media backoff (yielding to live voice)
    uint8_t outMedia[YODEL_MAX_PACKET_LEN];
    uint16_t outMediaLen = 0;
    assert(!mediaRelay.popDue(5025, outMedia, &outMediaLen));
    assert(mediaRelay.popDue(5100, outMedia, &outMediaLen));
    assert(outMediaLen == sizeof(mChunk));
    assert(((outMedia[7] >> 4) & 0x0F) == 1);
    assert(memcmp(outMedia + 12, mChunk + 12, sizeof(mChunk) - 12) == 0);
    assert(mediaRelay.popDue(5100, outMedia, &outMediaLen));
    assert(outMediaLen == sizeof(mEnd));
    assert(((outMedia[7] >> 4) & 0x0F) == 1);
  }

  // 17. SYNC_INVENTORY (type=9) & SYNC_REQUEST (type=10) blind relay preserves ciphertext + polite backoff
  {
    BlindRelayEngine syncRelay;
    uint8_t invPkt[205];
    makePacket(invPkt, sizeof(invPkt), 2, YODEL_PKT_SYNC_INVENTORY, 101, 0xA001, 0, 0, 2, 9201);
    uint8_t reqPkt[96];
    makePacket(reqPkt, sizeof(reqPkt), 2, YODEL_PKT_SYNC_REQUEST, 101, 0xB002, 0, 0, 2, 9202);

    assert(syncRelay.scheduleIfEligible(invPkt, sizeof(invPkt), 7000));
    assert(syncRelay.scheduleIfEligible(reqPkt, sizeof(reqPkt), 7000));
    uint8_t outSync[YODEL_MAX_PACKET_LEN];
    uint16_t outSyncLen = 0;
    assert(!syncRelay.popDue(7025, outSync, &outSyncLen));
    assert(syncRelay.popDue(7100, outSync, &outSyncLen));
    assert(outSyncLen == sizeof(invPkt));
    assert(((outSync[7] >> 4) & 0x0F) == 1);
    assert(memcmp(outSync + 12, invPkt + 12, sizeof(invPkt) - 12) == 0);
    assert(syncRelay.popDue(7100, outSync, &outSyncLen));
    assert(outSyncLen == sizeof(reqPkt));
    assert(((outSync[7] >> 4) & 0x0F) == 1);
    assert(memcmp(outSync + 12, reqPkt + 12, sizeof(reqPkt) - 12) == 0);
  }

  // 18. Auto SF7 + CAD-scanned SF10 fallback: 500ms peek cadence, CAD_FREE snap-back, CAD_DETECTED dwell + RX restore
  {
    DualModemCadScheduler cad;
    cad.reset(1000);
    assert(cad.isAutoCadEligible());
    assert(cad.state() == DualModemState::RX_SF7);
    // Inside initial 1500ms holdoff -> no CAD peek yet
    assert(cad.poll(2000, false) == CadTickAction::NONE);
    // Past 1500ms holdoff -> first SF10 CAD peek fires
    assert(cad.poll(2600, false) == CadTickAction::START_SF10_CAD);
    assert(cad.state() == DualModemState::CAD_SF10);
    assert(cad.cadPeeks() == 1);
    // Channel free -> snap straight back to SF7
    assert(!cad.onCadComplete(false, 2610));
    assert(cad.state() == DualModemState::RX_SF7);
    // Next peek blocked until >= 500ms since lastCadMs (2600)
    assert(cad.poll(3050, false) == CadTickAction::NONE);
    assert(cad.poll(3100, false) == CadTickAction::START_SF10_CAD);
    assert(cad.cadPeeks() == 2);
    // CAD detected -> enter SF10 RX dwell
    assert(cad.onCadComplete(true, 3110));
    assert(cad.state() == DualModemState::RX_SF10_DWELL);
    assert(cad.cadDetects() == 1);
    assert(cad.currentRxTier() == RfModemTier::DEEP_SF10);
    // Receiving the SF10 packet restores SF7 RX immediately
    RfModemTier rxTier = RfModemTier::FAST_SF7;
    assert(cad.onRxPacket(3550, &rxTier));
    assert(rxTier == RfModemTier::DEEP_SF10);
    assert(cad.sf10RxCount() == 1);
    assert(cad.state() == DualModemState::RX_SF7);
  }

  // 19. SF7 live voice burst holdoff (1500ms) & pending TX preemption prevent CAD interruptions
  {
    DualModemCadScheduler cad;
    cad.reset(0);
    // Advance past initial holdoff, then simulate live SF7 RX packet
    RfModemTier rxTier = RfModemTier::DEEP_SF10;
    assert(!cad.onRxPacket(5000, &rxTier));
    assert(rxTier == RfModemTier::FAST_SF7);
    // Must stay suppressed for 1500ms after SF7 activity
    assert(cad.poll(6400, false) == CadTickAction::NONE);
    // Even after holdoff, pending TX preempts CAD
    assert(cad.poll(6600, true) == CadTickAction::NONE);
    // Once TX queue is idle, CAD resumes
    assert(cad.poll(6600, false) == CadTickAction::START_SF10_CAD);
  }

  // 20. CAD timeout (40ms), SF10 RX dwell timeout (1200ms) & 32-bit millis() wraparound safety
  {
    DualModemCadScheduler cad;
    cad.reset(0xFFFFF000U);
    assert(cad.poll(0xFFFFF600U, false) == CadTickAction::START_SF10_CAD);
    // Missed CAD IRQ recovers after 40ms
    assert(cad.poll(0xFFFFF630U, false) == CadTickAction::RETURN_TO_SF7_RX);
    assert(cad.state() == DualModemState::RX_SF7);
    // Trigger CAD across 32-bit wraparound and test dwell timeout (1200ms)
    assert(cad.poll(0xFFFFF900U, false) == CadTickAction::START_SF10_CAD);
    assert(cad.onCadComplete(true, 0xFFFFF910U));
    assert(cad.poll(0xFFFFFD00U, false) == CadTickAction::NONE);
    assert(cad.poll(0x00000100U, false) == CadTickAction::RETURN_TO_SF7_RX);
    assert(cad.state() == DualModemState::RX_SF7);
  }

  // 21. Extended-preamble SF10 profile math, manual SF10 stand-down, YTX10 & YCAD serial commands
  {
    const ModemProfileParams deep = profileForTier(RfModemTier::DEEP_SF10, 7, 500.0f);
    assert(deep.sf == 10);
    assert(fabsf(deep.bwKhz - 250.0f) < 0.01f);
    assert(deep.preambleSymbols == 150);  // 150 * 4.096ms = 614.4ms > 500ms CAD period
    const ModemProfileParams fast = profileForTier(RfModemTier::FAST_SF7, 7, 500.0f);
    assert(fast.sf == 7 && fast.preambleSymbols == 8);

    DualModemCadScheduler cad;
    cad.reset(0);
    cad.setPrimaryConfig(10, 250.0f);
    assert(!cad.isAutoCadEligible());
    assert(cad.poll(10000, false) == CadTickAction::NONE);

    // SF10 TX on auto-CAD SF7 puck requires restoring SF7 on completion
    cad.setPrimaryConfig(7, 500.0f);
    cad.onTxStart(RfModemTier::DEEP_SF10, 12000);
    assert(cad.sf10TxCount() == 1);
    assert(cad.onTxComplete(13200));
    assert(cad.state() == DualModemState::RX_SF7);

    // Serial YCAD & YTX10 parsing
    SerialCommand cadOff = parseSerialCommand("YCAD,0");
    assert(cadOff.kind == SerialCmdKind::SET_AUTO_CAD && !cadOff.autoCadEnabled);
    SerialCommand cadOn = parseSerialCommand("YCAD,1");
    assert(cadOn.kind == SerialCmdKind::SET_AUTO_CAD && cadOn.autoCadEnabled);
    assert(parseSerialCommand("YCAD,2").kind == SerialCmdKind::INVALID);

    char ytx10Cmd[YODEL_SERIAL_LINE_MAX];
    snprintf(ytx10Cmd, sizeof(ytx10Cmd), "YTX10,%s", rxLine + 11);
    SerialCommand parsedTx10 = parseSerialCommand(ytx10Cmd);
    assert(parsedTx10.kind == SerialCmdKind::TX_DEEP_SF10);
    assert(parsedTx10.packetLen == sizeof(serPkt));
  }

  // 22. Dual-tier BlindRelayEngine & TxRingQueue preserve SF10 modemTier end-to-end
  {
    BlindRelayEngine dualRelay;
    uint8_t pinSf10[56];
    makePacket(pinSf10, sizeof(pinSf10), 2, YODEL_PKT_LOCATION_PIN, 101, 0xC003, 88, 0, 2, 9501);
    assert(dualRelay.scheduleIfEligible(
        pinSf10, sizeof(pinSf10), 4000, static_cast<uint8_t>(RfModemTier::DEEP_SF10)));
    uint8_t relOut[YODEL_MAX_PACKET_LEN];
    uint16_t relLen = 0;
    uint8_t relTier = 0;
    assert(dualRelay.popDue(4100, relOut, &relLen, &relTier));
    assert(relLen == sizeof(pinSf10));
    assert(relTier == static_cast<uint8_t>(RfModemTier::DEEP_SF10));

    TxRingQueue<4> dualTx;
    assert(dualTx.push(pinSf10, sizeof(pinSf10), true, static_cast<uint8_t>(RfModemTier::DEEP_SF10)));
    uint8_t popOut[YODEL_MAX_PACKET_LEN];
    uint16_t popLen = 0;
    bool popSer = false;
    uint8_t popTier = 0;
    assert(dualTx.pop(popOut, &popLen, &popSer, &popTier));
    assert(popSer && popTier == static_cast<uint8_t>(RfModemTier::DEEP_SF10));
  }

  // 23. CRC-8/SMBUS standard vector ("123456789" == 0xF4) & hardened YRX2 frame with tsMs/SF/CRC8
  {
    const uint8_t vec[9] = {'1', '2', '3', '4', '5', '6', '7', '8', '9'};
    assert(crc8Smbus(vec, sizeof(vec)) == 0xF4);

    char rx2[YODEL_SERIAL_LINE_MAX];
    size_t rx2Len = formatSerialRxFrame(123456U, 10, -108, -7.25f, serPkt, sizeof(serPkt), rx2, sizeof(rx2));
    assert(rx2Len > 10);
    assert(strncmp(rx2, "YRX2,123456,10,-108,-29,", 24) == 0);
    assert(rx2[rx2Len - 1] == '\n');
    assert(rx2[rx2Len - 4] == '*');
    // Verify embedded CRC-8 matches everything before '*'
    const uint8_t calcCrc = crc8Smbus(reinterpret_cast<const uint8_t*>(rx2), rx2Len - 4);
    const int hi = hexNibble(rx2[rx2Len - 3]);
    const int lo = hexNibble(rx2[rx2Len - 2]);
    assert(hi >= 0 && lo >= 0);
    assert(static_cast<uint8_t>((hi << 4) | lo) == calcCrc);
  }

  // 24. parseSerialCommand validates optional *CRC8 on YTX/YTX10/YSTAT and flags corruption as CRC_ERROR
  {
    char baseCmd[YODEL_SERIAL_LINE_MAX];
    int blen = snprintf(baseCmd, sizeof(baseCmd), "YTX10,");
    encodeHexUpper(serPkt, sizeof(serPkt), baseCmd + blen, sizeof(baseCmd) - static_cast<size_t>(blen) - 6);
    const size_t bodyLen = strlen(baseCmd);
    const uint8_t crc = crc8Smbus(reinterpret_cast<const uint8_t*>(baseCmd), bodyLen);
    char signedCmd[YODEL_SERIAL_LINE_MAX + 8];
    snprintf(signedCmd, sizeof(signedCmd), "%s*%02X\n", baseCmd, static_cast<unsigned>(crc));
    SerialCommand okCmd = parseSerialCommand(signedCmd);
    assert(okCmd.kind == SerialCmdKind::TX_DEEP_SF10);
    assert(okCmd.packetLen == sizeof(serPkt));
    assert(memcmp(okCmd.packet, serPkt, sizeof(serPkt)) == 0);

    // Flip 1 character in payload hex -> must return CRC_ERROR (never transmit corrupted bytes)
    signedCmd[8] = (signedCmd[8] == '0') ? '1' : '0';
    assert(parseSerialCommand(signedCmd).kind == SerialCmdKind::CRC_ERROR);

    // Malformed CRC trailer -> CRC_ERROR
    assert(parseSerialCommand("YSTAT*ZZ").kind == SerialCmdKind::CRC_ERROR);
    assert(parseSerialCommand("YSTAT*1").kind == SerialCmdKind::CRC_ERROR);

    // Valid CRC on YSTAT
    const uint8_t statCrc = crc8Smbus(reinterpret_cast<const uint8_t*>("YSTAT"), 5);
    char statSigned[32];
    snprintf(statSigned, sizeof(statSigned), "YSTAT*%02X", static_cast<unsigned>(statCrc));
    assert(parseSerialCommand(statSigned).kind == SerialCmdKind::GET_STAT);
  }

  // 25. Max 240-byte LoRa packet fits cleanly inside YODEL_SERIAL_LINE_MAX with YRX2 tsMs/SF/CRC8
  {
    uint8_t maxPkt[YODEL_MAX_PACKET_LEN];
    makePacket(maxPkt, sizeof(maxPkt), 2, YODEL_PKT_MEDIA_CHUNK, 101, 0xBEEF, 512, 0, 2, 0xDEADBEEFU);
    char maxLine[YODEL_SERIAL_LINE_MAX];
    size_t n = formatSerialRxFrame(0xFFFFFFFFU, 10, -120, -12.0f, maxPkt, sizeof(maxPkt), maxLine, sizeof(maxLine));
    assert(n > 500 && n < YODEL_SERIAL_LINE_MAX);
    assert(maxLine[n - 4] == '*' && maxLine[n - 1] == '\n');
  }

  printf("T1000E_FIRMWARE_HOST_TEST PASS (25/25 suites: dedup, ring64, relay4-fifo, loop-guard, ble-cfg, ble-rx, gps-beacon, location-pin, pkt-validation, millis-wrap, serial-rx-tx, serial-cfg-stat, serial-reject, tx-ring-fifo, cfg-roundtrip, media-relay, sync-relay, cad-scan-dwell, sf7-holdoff, cad-timeout-wrap, sf10-preamble-serial, dual-tier-relay, crc8-yrx2, serial-crc-guard, yrx2-max240)\n");
  return 0;
}
