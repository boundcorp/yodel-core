#pragma once

#include <stdint.h>

namespace yodel_fw {

enum class RfModemTier : uint8_t {
  FAST_SF7 = 0,   // Primary live voice: SF7 / 500 kHz, 8-symbol preamble (~2.05 ms)
  DEEP_SF10 = 1,  // Long-range fallback: SF10 / 250 kHz, 150-symbol preamble (~614.4 ms)
};

enum class DualModemState : uint8_t {
  RX_SF7 = 0,
  CAD_SF10 = 1,
  RX_SF10_DWELL = 2,
  TX_ACTIVE = 3,
};

struct ModemProfileParams {
  uint8_t sf;
  float bwKhz;
  uint16_t preambleSymbols;
};

static constexpr uint8_t YODEL_FAST_SF = 7;
static constexpr float YODEL_FAST_BW_KHZ = 500.0f;
static constexpr uint16_t YODEL_FAST_PREAMBLE_SYMS = 8;

static constexpr uint8_t YODEL_DEEP_SF = 10;
static constexpr float YODEL_DEEP_BW_KHZ = 250.0f;
// 150 symbols @ SF10/250k (4.096 ms/sym) = 614.4 ms > 500 ms CAD scan period + margin
static constexpr uint16_t YODEL_DEEP_PREAMBLE_SYMS = 150;

static constexpr uint32_t YODEL_CAD_INTERVAL_MS = 500;
static constexpr uint32_t YODEL_SF7_BUSY_HOLDOFF_MS = 1500;
static constexpr uint32_t YODEL_CAD_TIMEOUT_MS = 40;
static constexpr uint32_t YODEL_SF10_RX_DWELL_MS = 1200;

inline ModemProfileParams profileForTier(RfModemTier tier, uint8_t primarySf, float primaryBwKhz) {
  if (tier == RfModemTier::DEEP_SF10) {
    return {YODEL_DEEP_SF, YODEL_DEEP_BW_KHZ, YODEL_DEEP_PREAMBLE_SYMS};
  }
  return {primarySf, primaryBwKhz, YODEL_FAST_PREAMBLE_SYMS};
}

enum class CadTickAction : uint8_t {
  NONE = 0,
  START_SF10_CAD,   // Retune to SF10/250k + startChannelScan()
  RETURN_TO_SF7_RX, // Restore primary SF7/500k + preamble 8 + startReceive()
};

/**
 * Deterministic state machine for Auto SF7/500k + CAD-Scanned SF10/250k Long-Range Fallback.
 *
 * - Stays on SF7/500k RX ~98% of the time for zero-latency 60 ms live Opus frames.
 * - Suppresses SF10 CAD peeks for 1500 ms after any SF7 RX/TX activity so active voice bursts
 *   are never interrupted.
 * - When idle on SF7 for >= 500 ms, performs a ~10 ms LR1110 CAD peek on SF10/250k.
 *   - CAD_FREE     -> immediately snaps back to SF7/500k RX.
 *   - CAD_DETECTED -> holds SF10/250k RX dwell up to 1200 ms to capture the incoming packet
 *                     (whose TX used a 150-symbol / 614.4 ms extended preamble), then snaps
 *                     straight back to SF7/500k RX as soon as RX_DONE arrives or dwell expires.
 * - Automatically stands down if the radio is manually locked to a non-SF7/500k config.
 */
class DualModemCadScheduler {
 public:
  void reset(uint32_t nowMs = 0) {
    state_ = DualModemState::RX_SF7;
    activeTxTier_ = RfModemTier::FAST_SF7;
    lastCadMs_ = nowMs;
    lastSf7ActivityMs_ = nowMs;
    stateEnteredMs_ = nowMs;
    cadPeeks_ = 0;
    cadDetects_ = 0;
    sf10RxCount_ = 0;
    sf10TxCount_ = 0;
  }

  void setEnabled(bool enabled) { enabled_ = enabled; }
  bool isEnabled() const { return enabled_; }

  void setPrimaryConfig(uint8_t sf, float bwKhz) {
    primarySf_ = sf;
    primaryBwKhz_ = bwKhz;
  }

  bool isAutoCadEligible() const {
    return enabled_ && primarySf_ == YODEL_FAST_SF &&
           primaryBwKhz_ >= 499.0f && primaryBwKhz_ <= 501.0f;
  }

  DualModemState state() const { return state_; }
  RfModemTier activeTxTier() const { return activeTxTier_; }

  RfModemTier currentRxTier() const {
    if (state_ == DualModemState::RX_SF10_DWELL || state_ == DualModemState::CAD_SF10) {
      return RfModemTier::DEEP_SF10;
    }
    return (primarySf_ == YODEL_DEEP_SF && primaryBwKhz_ <= 251.0f)
               ? RfModemTier::DEEP_SF10
               : RfModemTier::FAST_SF7;
  }

  void onSf7Activity(uint32_t nowMs) {
    lastSf7ActivityMs_ = nowMs;
  }

  /**
   * Called periodically from loop() when radio is ready and not transmitting.
   * `hasPendingTx` must be true whenever TX or due relay frames are waiting so TX wins.
   */
  CadTickAction poll(uint32_t nowMs, bool hasPendingTx) {
    if (state_ == DualModemState::TX_ACTIVE) {
      return CadTickAction::NONE;
    }
    if (state_ == DualModemState::CAD_SF10) {
      if (static_cast<uint32_t>(nowMs - stateEnteredMs_) >= YODEL_CAD_TIMEOUT_MS) {
        state_ = DualModemState::RX_SF7;
        stateEnteredMs_ = nowMs;
        return CadTickAction::RETURN_TO_SF7_RX;
      }
      return CadTickAction::NONE;
    }
    if (state_ == DualModemState::RX_SF10_DWELL) {
      if (static_cast<uint32_t>(nowMs - stateEnteredMs_) >= YODEL_SF10_RX_DWELL_MS) {
        state_ = DualModemState::RX_SF7;
        stateEnteredMs_ = nowMs;
        return CadTickAction::RETURN_TO_SF7_RX;
      }
      return CadTickAction::NONE;
    }

    // state_ == RX_SF7
    if (!isAutoCadEligible() || hasPendingTx) {
      return CadTickAction::NONE;
    }
    if (static_cast<uint32_t>(nowMs - lastSf7ActivityMs_) < YODEL_SF7_BUSY_HOLDOFF_MS) {
      return CadTickAction::NONE;
    }
    if (static_cast<uint32_t>(nowMs - lastCadMs_) < YODEL_CAD_INTERVAL_MS) {
      return CadTickAction::NONE;
    }

    lastCadMs_ = nowMs;
    state_ = DualModemState::CAD_SF10;
    stateEnteredMs_ = nowMs;
    cadPeeks_++;
    return CadTickAction::START_SF10_CAD;
  }

  /**
   * Called when LR1110 CAD IRQ fires during CAD_SF10.
   * Returns true if the radio should enter SF10 RX dwell (`startReceive()`),
   * or false if the channel was free and radio must snap straight back to SF7 RX.
   */
  bool onCadComplete(bool detected, uint32_t nowMs) {
    if (state_ != DualModemState::CAD_SF10) return false;
    if (detected) {
      cadDetects_++;
      state_ = DualModemState::RX_SF10_DWELL;
      stateEnteredMs_ = nowMs;
      return true;
    }
    state_ = DualModemState::RX_SF7;
    stateEnteredMs_ = nowMs;
    return false;
  }

  /**
   * Called when an RX_DONE packet is decoded.
   * Returns true if the radio was in SF10 dwell and should now restore primary SF7 RX.
   */
  bool onRxPacket(uint32_t nowMs, RfModemTier* outRxTier = nullptr) {
    if (state_ == DualModemState::RX_SF10_DWELL) {
      sf10RxCount_++;
      if (outRxTier != nullptr) *outRxTier = RfModemTier::DEEP_SF10;
      state_ = DualModemState::RX_SF7;
      stateEnteredMs_ = nowMs;
      return true;
    }
    const RfModemTier rxTier = currentRxTier();
    if (rxTier == RfModemTier::DEEP_SF10) {
      sf10RxCount_++;
    } else {
      lastSf7ActivityMs_ = nowMs;
    }
    if (outRxTier != nullptr) *outRxTier = rxTier;
    return false;
  }

  void onTxStart(RfModemTier tier, uint32_t nowMs) {
    activeTxTier_ = tier;
    state_ = DualModemState::TX_ACTIVE;
    stateEnteredMs_ = nowMs;
    if (tier == RfModemTier::DEEP_SF10) {
      sf10TxCount_++;
    } else {
      lastSf7ActivityMs_ = nowMs;
    }
  }

  /**
   * Called when TX finishes or times out.
   * Returns true if modem parameters differed from primary config and must be restored.
   */
  bool onTxComplete(uint32_t nowMs) {
    const bool needRestore = (activeTxTier_ == RfModemTier::DEEP_SF10) && isAutoCadEligible();
    state_ = DualModemState::RX_SF7;
    stateEnteredMs_ = nowMs;
    if (activeTxTier_ == RfModemTier::FAST_SF7) {
      lastSf7ActivityMs_ = nowMs;
    }
    return needRestore;
  }

  uint32_t cadPeeks() const { return cadPeeks_; }
  uint32_t cadDetects() const { return cadDetects_; }
  uint32_t sf10RxCount() const { return sf10RxCount_; }
  uint32_t sf10TxCount() const { return sf10TxCount_; }

 private:
  bool enabled_ = true;
  uint8_t primarySf_ = YODEL_FAST_SF;
  float primaryBwKhz_ = YODEL_FAST_BW_KHZ;
  DualModemState state_ = DualModemState::RX_SF7;
  RfModemTier activeTxTier_ = RfModemTier::FAST_SF7;
  uint32_t lastCadMs_ = 0;
  uint32_t lastSf7ActivityMs_ = 0;
  uint32_t stateEnteredMs_ = 0;
  uint32_t cadPeeks_ = 0;
  uint32_t cadDetects_ = 0;
  uint32_t sf10RxCount_ = 0;
  uint32_t sf10TxCount_ = 0;
};

}  // namespace yodel_fw
