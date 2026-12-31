#pragma once

#include <stddef.h>
#include <stdint.h>
#include <string.h>

namespace yodel_fw {

static constexpr uint8_t YODEL_WIRE_VERSION = 2;
static constexpr uint8_t YODEL_PKT_CLIP_FRAME = 1;
static constexpr uint8_t YODEL_PKT_CLIP_END = 2;
static constexpr uint8_t YODEL_PKT_CLIP_NACK = 3;
static constexpr uint8_t YODEL_PKT_BEACON = 4;
static constexpr uint8_t YODEL_PKT_CLIP_TRANSCRIPT = 5;
static constexpr uint8_t YODEL_PKT_LOCATION_PIN = 6;
static constexpr uint8_t YODEL_PKT_MEDIA_CHUNK = 7;
static constexpr uint8_t YODEL_PKT_MEDIA_END = 8;
static constexpr uint8_t YODEL_PKT_SYNC_INVENTORY = 9;
static constexpr uint8_t YODEL_PKT_SYNC_REQUEST = 10;
static constexpr uint8_t YODEL_MAX_ALLOWED_HOPS = 4;
static constexpr size_t YODEL_MIN_PACKET_LEN = 24;  // 12B header + 12B AES-GCM tag
static constexpr size_t YODEL_MAX_PACKET_LEN = 240;
static constexpr size_t DEDUP_RING_SIZE = 64;
static constexpr size_t RELAY_QUEUE_SIZE = 4;

inline bool isValidPacketType(uint8_t ptype) {
  return ptype >= YODEL_PKT_CLIP_FRAME && ptype <= YODEL_PKT_SYNC_REQUEST;
}

/**
 * 64-bit FNV-1a dedup fingerprint over the immutable routing fields:
 *   pkt[0..6]  (ver|type, roomId, senderId, clipId)
 *   pkt[8..11] (nonceSalt)
 *
 * Intentionally EXCLUDES pkt[7] (hopCount|maxHops) so a 0-hop packet and its
 * 1-hop / 2-hop rebroadcasts produce the exact same fingerprint, preventing RF loops.
 */
inline uint64_t packetDedupKey(const uint8_t* pkt) {
  uint64_t h = 14695981039346656037ULL;
  for (size_t i = 0; i < 12; ++i) {
    if (i == 7) continue;  // skip hopCount/maxHops byte
    h ^= static_cast<uint64_t>(pkt[i]);
    h *= 1099511628211ULL;
  }
  return h;
}

template <size_t N = DEDUP_RING_SIZE>
class DedupRing {
 public:
  void clear() {
    head_ = 0;
    count_ = 0;
  }

  bool markSeenIfNew(uint64_t key) {
    const size_t limit = (count_ < N) ? count_ : N;
    for (size_t i = 0; i < limit; ++i) {
      if (keys_[i] == key) return false;
    }
    keys_[head_] = key;
    head_ = (head_ + 1) % N;
    if (count_ < N) count_++;
    return true;
  }

  size_t size() const { return count_; }

 private:
  uint64_t keys_[N] = {0};
  size_t head_ = 0;
  size_t count_ = 0;
};

struct RelaySlot {
  uint8_t data[YODEL_MAX_PACKET_LEN];
  uint16_t len = 0;
  uint32_t dueMs = 0;
  uint8_t modemTier = 0;  // 0 = primary SF7/500k, 1 = deep SF10/250k extended preamble
  bool active = false;
};

/**
 * Loop-safe blind relay scheduler with a 4-slot FIFO queue so back-to-back 60 ms
 * Opus bursts never overwrite pending rebroadcasts during random backoff jitter.
 */
class BlindRelayEngine {
 public:
  void reset() {
    dedup_.clear();
    for (size_t i = 0; i < RELAY_QUEUE_SIZE; ++i) {
      slots_[i].active = false;
      slots_[i].len = 0;
    }
    relayedCount_ = 0;
  }

  void markLocalTx(const uint8_t* pkt, size_t len) {
    if (len >= YODEL_MIN_PACKET_LEN) {
      dedup_.markSeenIfNew(packetDedupKey(pkt));
    }
  }

  bool scheduleIfEligible(const uint8_t* pkt, size_t len, uint32_t nowMs, uint8_t modemTier = 0) {
    if (len < YODEL_MIN_PACKET_LEN || len > YODEL_MAX_PACKET_LEN) return false;
    const uint8_t ver = (pkt[0] >> 4) & 0x0F;
    const uint8_t ptype = pkt[0] & 0x0F;
    if ((ver != YODEL_WIRE_VERSION && ver != 3) || !isValidPacketType(ptype)) return false;

    const uint8_t hopCount = (pkt[7] >> 4) & 0x0F;
    const uint8_t maxHops = pkt[7] & 0x0F;
    if (maxHops == 0 || maxHops > YODEL_MAX_ALLOWED_HOPS || hopCount >= maxHops) return false;

    const uint64_t key = packetDedupKey(pkt);
    if (!dedup_.markSeenIfNew(key)) return false;

    // Find a free queue slot
    size_t slotIdx = RELAY_QUEUE_SIZE;
    for (size_t i = 0; i < RELAY_QUEUE_SIZE; ++i) {
      if (!slots_[i].active) {
        slotIdx = i;
        break;
      }
    }
    if (slotIdx == RELAY_QUEUE_SIZE) return false;

    RelaySlot& slot = slots_[slotIdx];
    memcpy(slot.data, pkt, len);
    // Increment hopCount (masked out of AES-GCM AAD so blind relay preserves authentication)
    slot.data[7] = static_cast<uint8_t>((((hopCount + 1) & 0x0F) << 4) | (maxHops & 0x0F));
    slot.len = static_cast<uint16_t>(len);
    slot.modemTier = modemTier;

    // Tight jitter for live audio (8-17 ms), medium for control/NACK/beacon/pin,
    // widest for background MEDIA & SYNC catch-up so live voice always wins the channel.
    const bool isBackground =
        (ptype == YODEL_PKT_MEDIA_CHUNK || ptype == YODEL_PKT_MEDIA_END ||
         ptype == YODEL_PKT_SYNC_INVENTORY || ptype == YODEL_PKT_SYNC_REQUEST);
    const uint32_t backoff =
        (ptype == YODEL_PKT_CLIP_FRAME)
            ? (8U + (nowMs % 10U))
            : (isBackground
                   ? (35U + (nowMs % 45U))
                   : (20U + (nowMs % 35U)));
    slot.dueMs = nowMs + backoff;
    slot.active = true;
    return true;
  }

  bool popDue(uint32_t nowMs, uint8_t* outBuf, uint16_t* outLen, uint8_t* outModemTier = nullptr) {
    size_t bestIdx = RELAY_QUEUE_SIZE;
    for (size_t i = 0; i < RELAY_QUEUE_SIZE; ++i) {
      if (!slots_[i].active) continue;
      if (static_cast<int32_t>(nowMs - slots_[i].dueMs) >= 0) {
        if (bestIdx == RELAY_QUEUE_SIZE ||
            static_cast<int32_t>(slots_[i].dueMs - slots_[bestIdx].dueMs) < 0) {
          bestIdx = i;
        }
      }
    }
    if (bestIdx == RELAY_QUEUE_SIZE) return false;

    RelaySlot& slot = slots_[bestIdx];
    memcpy(outBuf, slot.data, slot.len);
    *outLen = slot.len;
    if (outModemTier != nullptr) *outModemTier = slot.modemTier;
    slot.active = false;
    slot.len = 0;
    slot.modemTier = 0;
    relayedCount_++;
    return true;
  }

  size_t pendingCount() const {
    size_t n = 0;
    for (size_t i = 0; i < RELAY_QUEUE_SIZE; ++i) {
      if (slots_[i].active) n++;
    }
    return n;
  }

  uint32_t relayedCount() const { return relayedCount_; }

 private:
  DedupRing<DEDUP_RING_SIZE> dedup_;
  RelaySlot slots_[RELAY_QUEUE_SIZE];
  uint32_t relayedCount_ = 0;
};

struct BleRadioConfig {
  float freqMhz = 915.0f;
  uint8_t sf = 7;
  float bwKhz = 500.0f;
  int8_t txDbm = 22;
};

/**
 * Decodes and validates the 8-byte BLE CONFIG characteristic payload from Android:
 *   [4B freqKhz uint32 BE][1B sf][2B bwKhz uint16 BE][1B txPowerDbm int8]
 */
inline bool parseBleConfig(const uint8_t* data, size_t len, BleRadioConfig* out) {
  if (len < 8 || data == nullptr || out == nullptr) return false;
  const uint32_t freqKhz = (static_cast<uint32_t>(data[0]) << 24) |
                           (static_cast<uint32_t>(data[1]) << 16) |
                           (static_cast<uint32_t>(data[2]) << 8) |
                           static_cast<uint32_t>(data[3]);
  const uint8_t sf = data[4];
  const uint16_t bwKhz = static_cast<uint16_t>((static_cast<uint16_t>(data[5]) << 8) | data[6]);
  const int8_t txDbm = static_cast<int8_t>(data[7]);

#if defined(YODEL_REGION_US915)
  const bool validBand = (freqKhz >= 902000U && freqKhz <= 928000U);
#elif defined(YODEL_REGION_EU868)
  const bool validBand = (freqKhz >= 863000U && freqKhz <= 870000U);
#else
  const bool validBand =
      (freqKhz >= 902000U && freqKhz <= 928000U) || (freqKhz >= 863000U && freqKhz <= 870000U);
#endif
  const bool validSf = (sf >= 5 && sf <= 12);
  const bool validBw = (bwKhz == 125 || bwKhz == 250 || bwKhz == 500);
  if (!validBand || !validSf || !validBw) return false;

  int8_t clampedTx = txDbm;
  if (clampedTx < -9) clampedTx = -9;
  if (clampedTx > 22) clampedTx = 22;

  out->freqMhz = static_cast<float>(freqKhz) / 1000.0f;
  out->sf = sf;
  out->bwKhz = static_cast<float>(bwKhz);
  out->txDbm = clampedTx;
  return true;
}

/**
 * Encodes BleRadioConfig back into the 8-byte BLE CONFIG characteristic format
 * so BLE readers stay in sync after USB-Serial `YCFG` retuning.
 */
inline void encodeBleConfig(const BleRadioConfig& cfg, uint8_t out[8]) {
  const uint32_t freqKhz = static_cast<uint32_t>(cfg.freqMhz * 1000.0f + 0.5f);
  const uint16_t bwKhz = static_cast<uint16_t>(cfg.bwKhz + 0.5f);
  out[0] = static_cast<uint8_t>((freqKhz >> 24) & 0xFF);
  out[1] = static_cast<uint8_t>((freqKhz >> 16) & 0xFF);
  out[2] = static_cast<uint8_t>((freqKhz >> 8) & 0xFF);
  out[3] = static_cast<uint8_t>(freqKhz & 0xFF);
  out[4] = cfg.sf;
  out[5] = static_cast<uint8_t>((bwKhz >> 8) & 0xFF);
  out[6] = static_cast<uint8_t>(bwKhz & 0xFF);
  out[7] = static_cast<uint8_t>(cfg.txDbm);
}

/**
 * Fixed-capacity FIFO TX ring queue (zero heap allocation) so back-to-back BLE
 * `WRITE_NO_RESPONSE` bursts (`CLIP_FRAME`, `CLIP_END`, `CLIP_TRANSCRIPT`) and
 * USB-Serial `YTX` frames never overwrite an in-flight LoRa transmission.
 */
template <size_t Capacity = 8>
class TxRingQueue {
 public:
  struct Entry {
    uint8_t data[YODEL_MAX_PACKET_LEN] = {0};
    uint16_t len = 0;
    bool fromSerial = false;
    uint8_t modemTier = 0;  // 0 = primary SF7/500k, 1 = deep SF10/250k extended preamble
  };

  void clear() {
    head_ = 0;
    tail_ = 0;
    count_ = 0;
    dropped_ = 0;
  }

  bool push(const uint8_t* pkt, uint16_t len, bool fromSerial = false, uint8_t modemTier = 0) {
    if (pkt == nullptr || len == 0 || len > YODEL_MAX_PACKET_LEN) return false;
    if (count_ >= Capacity) {
      dropped_++;
      return false;
    }
    Entry& dst = entries_[tail_];
    memcpy(dst.data, pkt, len);
    dst.len = len;
    dst.fromSerial = fromSerial;
    dst.modemTier = modemTier;
    tail_ = (tail_ + 1) % Capacity;
    count_++;
    return true;
  }

  bool pop(uint8_t* outBuf, uint16_t* outLen, bool* outFromSerial = nullptr, uint8_t* outModemTier = nullptr) {
    if (count_ == 0 || outBuf == nullptr || outLen == nullptr) return false;
    const Entry& src = entries_[head_];
    memcpy(outBuf, src.data, src.len);
    *outLen = src.len;
    if (outFromSerial != nullptr) *outFromSerial = src.fromSerial;
    if (outModemTier != nullptr) *outModemTier = src.modemTier;
    head_ = (head_ + 1) % Capacity;
    count_--;
    return true;
  }

  size_t size() const { return count_; }
  bool empty() const { return count_ == 0; }
  uint32_t droppedCount() const { return dropped_; }

 private:
  Entry entries_[Capacity];
  size_t head_ = 0;
  size_t tail_ = 0;
  size_t count_ = 0;
  uint32_t dropped_ = 0;
};

/**
 * Encodes BLE PACKET notify frame sent from T1000-E -> Android:
 *   [2B rssiDbm int16 BE][1B snrQuarterDb int8][rawPacket...]
 */
inline size_t encodeBleRxNotify(
    int16_t rssiDbm,
    float snrDb,
    const uint8_t* packet,
    size_t packetLen,
    uint8_t* outBuf,
    size_t outCapacity) {
  if (packet == nullptr || outBuf == nullptr || packetLen == 0 || packetLen + 3 > outCapacity) {
    return 0;
  }
  int snrScaled = static_cast<int>(snrDb * 4.0f);
  if (snrScaled < -128) snrScaled = -128;
  if (snrScaled > 127) snrScaled = 127;

  outBuf[0] = static_cast<uint8_t>((static_cast<uint16_t>(rssiDbm) >> 8) & 0xFF);
  outBuf[1] = static_cast<uint8_t>(static_cast<uint16_t>(rssiDbm) & 0xFF);
  outBuf[2] = static_cast<uint8_t>(static_cast<int8_t>(snrScaled));
  memcpy(outBuf + 3, packet, packetLen);
  return packetLen + 3;
}

}  // namespace yodel_fw
