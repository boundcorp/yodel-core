#include <Arduino.h>
#include <SPI.h>
#include <RadioLib.h>
#include "nrf_wdt.h"
#include "t1000e_pins.h"
#include "yodel_cad_fallback.h"
#include "yodel_relay_core.h"
#include "yodel_serial_bridge.h"

#if !YODEL_RELAY_ONLY
#include <bluefruit.h>
#endif

// Yodel SenseCAP T1000-E Firmware (nRF52840 + Semtech LR1110 + SoftDevice S140 v7.3.0)
// Two PlatformIO build targets:
//   1. `t1000e`       : Crew puck BLE <-> LR1110 bridge + button PTT + USB-Serial RF bridge (relay OFF by default)
//   2. `t1000e_relay` : Headless blind repeater (zero BLE, 4-slot FIFO relay queue, USB-Serial RF bridge)

static SPIClass loraSpi(NRF_SPIM2, YODEL_LR1110_MISO, YODEL_LR1110_SCK, YODEL_LR1110_MOSI);
static LR1110 radio = new Module(
  YODEL_LR1110_NSS,
  YODEL_LR1110_IRQ,
  YODEL_LR1110_RESET,
  YODEL_LR1110_BUSY,
  loraSpi
);

// T1000-E LR1110 internal RF switch matrix (DIO5..DIO8 -> external Sub-GHz LNA / LP / HP PA)
static const uint32_t kRfSwitchDioPins[Module::RFSWITCH_MAX_PINS] = {
  RADIOLIB_LR11X0_DIO5,
  RADIOLIB_LR11X0_DIO6,
  RADIOLIB_LR11X0_DIO7,
  RADIOLIB_LR11X0_DIO8,
  RADIOLIB_NC,
};

static const Module::RfSwitchMode_t kRfSwitchTable[] = {
  { LR11x0::MODE_STBY,  { LOW,  LOW,  LOW,  LOW,  LOW } },
  { LR11x0::MODE_RX,    { LOW,  HIGH, LOW,  LOW,  LOW } },
  { LR11x0::MODE_TX,    { LOW,  HIGH, LOW,  HIGH, LOW } },
  { LR11x0::MODE_TX_HP, { LOW,  HIGH, HIGH, HIGH, LOW } },
  { LR11x0::MODE_GNSS,  { HIGH, LOW,  LOW,  LOW,  LOW } },
  END_OF_MODE_TABLE,
};

#if !YODEL_RELAY_ONLY
static BLEService yodelService(YODEL_BLE_SVC_UUID);
static BLECharacteristic configChar(YODEL_BLE_CONFIG_UUID);
static BLECharacteristic packetChar(YODEL_BLE_PACKET_UUID);
static BLECharacteristic buttonChar(YODEL_BLE_BUTTON_UUID);
#endif

static volatile bool radioIrqFlag = false;
static bool radioReady = false;
static int16_t radioInitState = RADIOLIB_ERR_NONE;
static bool txInFlight = false;
static bool txInFlightFromSerial = false;
static uint16_t txInFlightLen = 0;
static uint32_t txStartedMs = 0;
static constexpr uint32_t TX_TIMEOUT_SF7_MS = 1500;
static constexpr uint32_t TX_TIMEOUT_SF10_MS = 3200;

static yodel_fw::BleRadioConfig activeConfig;
static yodel_fw::BleRadioConfig pendingConfig;
static volatile bool hasPendingConfig = false;

static bool relayRuntimeEnabled = (YODEL_ENABLE_RELAY != 0);
static uint32_t rxPacketCount = 0;
static uint32_t txPacketCount = 0;
static uint32_t serialDropCount = 0;
static uint32_t serialCrcErrors = 0;
static char serialLineBuf[yodel_fw::YODEL_SERIAL_LINE_MAX];
static size_t serialLineLen = 0;
static bool serialLineOverflow = false;

// 8-slot FIFO queue for BLE & Serial outgoing LoRa packets (prevents single-slot overwrite)
static yodel_fw::TxRingQueue<8> txQueue;
static yodel_fw::BlindRelayEngine relayEngine;
static yodel_fw::DualModemCadScheduler cadScheduler;

#if !YODEL_RELAY_ONLY
static bool lastBtnState = false;
static uint32_t lastBtnChangeMs = 0;
static uint32_t lastBtnReleaseMs = 0;
#endif

static void onRadioIrq() {
  radioIrqFlag = true;
}

static void initWatchdog6s() {
  NRF_WDT->CONFIG = (WDT_CONFIG_HALT_Pause << WDT_CONFIG_HALT_Pos) |
                    (WDT_CONFIG_SLEEP_Run << WDT_CONFIG_SLEEP_Pos);
  NRF_WDT->CRV = 32768U * 6U;  // 6 seconds
  NRF_WDT->RREN = WDT_RREN_RR0_Msk;
  NRF_WDT->TASKS_START = 1;
}

static inline void feedWatchdog() {
  NRF_WDT->RR[0] = WDT_RR_RR_Reload;
}

static void serialWriteNonBlocking(const char* str, size_t len) {
  if (len == 0) return;
  if (static_cast<size_t>(Serial.availableForWrite()) >= len) {
    Serial.write(reinterpret_cast<const uint8_t*>(str), len);
  } else {
    serialDropCount++;
  }
}

static void tuneModemTier(yodel_fw::RfModemTier tier, bool enterReceive) {
  if (!radioReady) return;
  const yodel_fw::ModemProfileParams p =
      yodel_fw::profileForTier(tier, activeConfig.sf, activeConfig.bwKhz);
  radio.standby();
  radio.setSpreadingFactor(p.sf);
  radio.setBandwidth(p.bwKhz);
  radio.setPreambleLength(p.preambleSymbols);
  radioIrqFlag = false;
  if (enterReceive) {
    radio.startReceive();
  }
}

static void applyRadioConfig(const yodel_fw::BleRadioConfig& cfg) {
  activeConfig = cfg;
  cadScheduler.setPrimaryConfig(cfg.sf, cfg.bwKhz);
  cadScheduler.reset(millis());
#if !YODEL_RELAY_ONLY
  uint8_t packed[8];
  yodel_fw::encodeBleConfig(cfg, packed);
  configChar.write(packed, sizeof(packed));
#endif
  if (!radioReady) return;
  radio.standby();
  radio.setFrequency(cfg.freqMhz);
  radio.setSpreadingFactor(cfg.sf);
  radio.setBandwidth(cfg.bwKhz);
  radio.setCodingRate(5);
  radio.setOutputPower(cfg.txDbm);
  radio.setSyncWord(YODEL_LORA_SYNC_WORD);
  radio.setPreambleLength(yodel_fw::YODEL_FAST_PREAMBLE_SYMS);
  radioIrqFlag = false;
  radio.startReceive();
}

static void printSerialStatus() {
  char buf[260];
  const uint32_t freqKhz = static_cast<uint32_t>(activeConfig.freqMhz * 1000.0f + 0.5f);
  const uint16_t bwKhz = static_cast<uint16_t>(activeConfig.bwKhz + 0.5f);
  int n = snprintf(
      buf,
      sizeof(buf),
      "YSTAT,READY=%d,ERR=%d,FREQ=%lu,SF=%u,BW=%u,TXP=%d,RELAY=%d,RELAYED=%lu,RX=%lu,TX=%lu,QDROP=%lu,CAD=%d,CADP=%lu,CADD=%lu,RX10=%lu,TX10=%lu,CRCE=%lu,TS=%lu\n",
      radioReady ? 1 : 0,
      static_cast<int>(radioInitState),
      static_cast<unsigned long>(freqKhz),
      static_cast<unsigned>(activeConfig.sf),
      static_cast<unsigned>(bwKhz),
      static_cast<int>(activeConfig.txDbm),
      relayRuntimeEnabled ? 1 : 0,
      static_cast<unsigned long>(relayEngine.relayedCount()),
      static_cast<unsigned long>(rxPacketCount),
      static_cast<unsigned long>(txPacketCount),
      static_cast<unsigned long>(txQueue.droppedCount() + serialDropCount),
      cadScheduler.isAutoCadEligible() ? 1 : 0,
      static_cast<unsigned long>(cadScheduler.cadPeeks()),
      static_cast<unsigned long>(cadScheduler.cadDetects()),
      static_cast<unsigned long>(cadScheduler.sf10RxCount()),
      static_cast<unsigned long>(cadScheduler.sf10TxCount()),
      static_cast<unsigned long>(serialCrcErrors),
      static_cast<unsigned long>(millis()));
  if (n > 0) {
    serialWriteNonBlocking(buf, static_cast<size_t>(n));
  }
}

static void handleSerialLine(const char* line) {
  yodel_fw::SerialCommand cmd = yodel_fw::parseSerialCommand(line);
  char resp[96];
  switch (cmd.kind) {
    case yodel_fw::SerialCmdKind::NONE:
      break;
    case yodel_fw::SerialCmdKind::GET_STAT:
      printSerialStatus();
      break;
    case yodel_fw::SerialCmdKind::SET_RELAY: {
      relayRuntimeEnabled = cmd.relayEnabled;
      int n = snprintf(resp, sizeof(resp), "YOK,RELAY,%d\n", relayRuntimeEnabled ? 1 : 0);
      if (n > 0) serialWriteNonBlocking(resp, static_cast<size_t>(n));
      break;
    }
    case yodel_fw::SerialCmdKind::SET_AUTO_CAD: {
      cadScheduler.setEnabled(cmd.autoCadEnabled);
      int n = snprintf(resp, sizeof(resp), "YOK,CAD,%d\n", cadScheduler.isEnabled() ? 1 : 0);
      if (n > 0) serialWriteNonBlocking(resp, static_cast<size_t>(n));
      break;
    }
    case yodel_fw::SerialCmdKind::SET_CONFIG: {
      taskENTER_CRITICAL();
      pendingConfig = cmd.config;
      hasPendingConfig = true;
      taskEXIT_CRITICAL();
      int n = snprintf(
          resp,
          sizeof(resp),
          "YOK,CFG,%lu,%u,%u,%d\n",
          static_cast<unsigned long>(cmd.config.freqMhz * 1000.0f + 0.5f),
          static_cast<unsigned>(cmd.config.sf),
          static_cast<unsigned>(cmd.config.bwKhz + 0.5f),
          static_cast<int>(cmd.config.txDbm));
      if (n > 0) serialWriteNonBlocking(resp, static_cast<size_t>(n));
      break;
    }
    case yodel_fw::SerialCmdKind::TX_PACKET:
    case yodel_fw::SerialCmdKind::TX_DEEP_SF10: {
      if (!radioReady) {
        const char* err = "YERR,RADIO_NOT_READY\n";
        serialWriteNonBlocking(err, strlen(err));
      } else {
        const uint8_t tier = (cmd.kind == yodel_fw::SerialCmdKind::TX_DEEP_SF10)
                                 ? static_cast<uint8_t>(yodel_fw::RfModemTier::DEEP_SF10)
                                 : static_cast<uint8_t>(yodel_fw::RfModemTier::FAST_SF7);
        taskENTER_CRITICAL();
        bool queued = txQueue.push(cmd.packet, cmd.packetLen, true, tier);
        const size_t qDepth = txQueue.size();
        taskEXIT_CRITICAL();
        if (!queued) {
          const char* err = "YERR,TX_QUEUE_FULL\n";
          serialWriteNonBlocking(err, strlen(err));
        } else {
          int n = snprintf(resp, sizeof(resp), "YOK,Q,%u,8\n", static_cast<unsigned>(qDepth));
          if (n > 0) serialWriteNonBlocking(resp, static_cast<size_t>(n));
        }
      }
      break;
    }
    case yodel_fw::SerialCmdKind::CRC_ERROR: {
      serialCrcErrors++;
      const char* err = "YERR,BAD_CRC\n";
      serialWriteNonBlocking(err, strlen(err));
      break;
    }
    case yodel_fw::SerialCmdKind::INVALID: {
      const char* err = "YERR,BAD_CMD\n";
      serialWriteNonBlocking(err, strlen(err));
      break;
    }
  }
}

static void pollSerialBridge() {
  while (Serial.available() > 0) {
    const int ch = Serial.read();
    if (ch < 0) break;
    if (ch == '\n') {
      if (!serialLineOverflow && serialLineLen > 0) {
        serialLineBuf[serialLineLen] = '\0';
        handleSerialLine(serialLineBuf);
      } else if (serialLineOverflow) {
        const char* err = "YERR,LINE_TOO_LONG\n";
        serialWriteNonBlocking(err, strlen(err));
      }
      serialLineLen = 0;
      serialLineOverflow = false;
    } else if (ch != '\r') {
      if (serialLineLen + 1 < sizeof(serialLineBuf)) {
        serialLineBuf[serialLineLen++] = static_cast<char>(ch);
      } else {
        serialLineOverflow = true;
      }
    }
  }
}

#if !YODEL_RELAY_ONLY
static void onConfigWrite(uint16_t conn_hdl, BLECharacteristic* chr, uint8_t* data, uint16_t len) {
  (void)conn_hdl;
  (void)chr;
  yodel_fw::BleRadioConfig cfg;
  if (yodel_fw::parseBleConfig(data, len, &cfg)) {
    // Defer SPI reconfiguration to loop() so ada_callback never races with radio SPI
    taskENTER_CRITICAL();
    pendingConfig = cfg;
    hasPendingConfig = true;
    taskEXIT_CRITICAL();
  }
}

static void onPacketWrite(uint16_t conn_hdl, BLECharacteristic* chr, uint8_t* data, uint16_t len) {
  (void)conn_hdl;
  (void)chr;
  if (data == nullptr || len < yodel_fw::YODEL_MIN_PACKET_LEN || len > yodel_fw::YODEL_MAX_PACKET_LEN) return;
  const uint8_t ver = (data[0] >> 4) & 0x0F;
  const uint8_t ptype = data[0] & 0x0F;
  if ((ver != yodel_fw::YODEL_WIRE_VERSION && ver != 3) || !yodel_fw::isValidPacketType(ptype)) return;
  taskENTER_CRITICAL();
  txQueue.push(data, len, false);
  taskEXIT_CRITICAL();
}

static void setupBle() {
  // CRITICAL: disable Bluefruit autoConnLed so advertising never toggles LED pins
  Bluefruit.autoConnLed(false);
  Bluefruit.configPrphBandwidth(BANDWIDTH_MAX);
  Bluefruit.begin();
  Bluefruit.setTxPower(4);
  Bluefruit.setName("Yodel-T1000E");

  yodelService.begin();

  configChar.setProperties(CHR_PROPS_WRITE | CHR_PROPS_READ);
  configChar.setPermission(SECMODE_ENC_NO_MITM, SECMODE_ENC_NO_MITM);
  configChar.setMaxLen(8);
  configChar.setWriteCallback(onConfigWrite);
  configChar.begin();
  uint8_t initCfg[8];
  yodel_fw::encodeBleConfig(activeConfig, initCfg);
  configChar.write(initCfg, sizeof(initCfg));

  // +3 bytes for [2B rssiDbm][1B snrQuarterDb] BLE RX notify prefix (243 B total)
  packetChar.setProperties(CHR_PROPS_WRITE_WO_RESP | CHR_PROPS_NOTIFY);
  packetChar.setPermission(SECMODE_ENC_NO_MITM, SECMODE_ENC_NO_MITM);
  packetChar.setMaxLen(yodel_fw::YODEL_MAX_PACKET_LEN + 3);
  packetChar.setWriteCallback(onPacketWrite);
  packetChar.begin();

  buttonChar.setProperties(CHR_PROPS_NOTIFY);
  buttonChar.setPermission(SECMODE_OPEN, SECMODE_NO_ACCESS);
  buttonChar.setFixedLen(1);
  buttonChar.begin();

  Bluefruit.Advertising.addFlags(BLE_GAP_ADV_FLAGS_LE_ONLY_GENERAL_DISC_MODE);
  Bluefruit.Advertising.addService(yodelService);
  Bluefruit.ScanResponse.addName();
  Bluefruit.Advertising.restartOnDisconnect(true);
  Bluefruit.Advertising.start(0);
}
#endif

static void startNonBlockingTx(
    const uint8_t* buf,
    uint16_t len,
    bool fromSerial,
    yodel_fw::RfModemTier tier = yodel_fw::RfModemTier::FAST_SF7) {
  relayEngine.markLocalTx(buf, len);
  if (tier == yodel_fw::RfModemTier::DEEP_SF10) {
    // Extended 150-symbol (~614 ms) SF10/250k preamble guarantees receivers peeking SF10
    // every 500 ms catch CAD_DETECTED and dwell to receive the packet.
    tuneModemTier(yodel_fw::RfModemTier::DEEP_SF10, false);
  } else if (cadScheduler.state() != yodel_fw::DualModemState::RX_SF7) {
    tuneModemTier(yodel_fw::RfModemTier::FAST_SF7, false);
  }
  radioIrqFlag = false;
  int16_t st = radio.startTransmit(const_cast<uint8_t*>(buf), len);
  if (st == RADIOLIB_ERR_NONE) {
    txInFlight = true;
    txInFlightFromSerial = fromSerial;
    txInFlightLen = len;
    txStartedMs = millis();
    cadScheduler.onTxStart(tier, txStartedMs);
    digitalWrite(YODEL_LED_PIN, LOW);
  } else {
    if (fromSerial) {
      char err[48];
      int n = snprintf(err, sizeof(err), "YERR,TX_FAIL,%d\n", static_cast<int>(st));
      if (n > 0) serialWriteNonBlocking(err, static_cast<size_t>(n));
    }
    tuneModemTier(yodel_fw::RfModemTier::FAST_SF7, true);
  }
}

void setup() {
  pinMode(YODEL_LED_PIN, OUTPUT);
  digitalWrite(YODEL_LED_PIN, LOW);
  // Keep sensor rail P1.06 OFF (LR1110 is powered directly; P1.06 only feeds temp/lux sensors)
  pinMode(YODEL_3V3_EN_PIN, OUTPUT);
  digitalWrite(YODEL_3V3_EN_PIN, LOW);
  pinMode(YODEL_BUTTON_PIN, INPUT_PULLDOWN);

  Serial.begin(115200);
  loraSpi.begin();

  // Default: US915, SF7, BW 500 kHz, CR 4/5, private sync word 0x12, +22 dBm, TCXO 1.6V
  radioInitState = radio.begin(
      915.0,
      500.0,
      7,
      5,
      YODEL_LORA_SYNC_WORD,
      22,
      8,
      YODEL_LR1110_TCXO_V);
  if (radioInitState == RADIOLIB_ERR_NONE) {
    // Configure T1000-E DIO5..DIO8 RF switch matrix, DC-DC buck regulator, & boosted RX gain
    radio.setRfSwitchTable(kRfSwitchDioPins, kRfSwitchTable);
    radio.setRegulatorDCDC();
    radio.setRxBoostedGainMode(true);
    radio.setPacketReceivedAction(onRadioIrq);
    radioReady = true;
    radioIrqFlag = false;
    radio.startReceive();
    digitalWrite(YODEL_LED_PIN, HIGH);
  }

#if !YODEL_RELAY_ONLY
  setupBle();
#endif

  initWatchdog6s();
}

void loop() {
  feedWatchdog();

  // 0. Blink LED slowly if LR1110 failed to initialize (field-visible hardware diagnostic)
  if (!radioReady) {
    digitalWrite(YODEL_LED_PIN, ((millis() / 250U) % 2U) == 0U ? HIGH : LOW);
  }

  // 1. USB-CDC Serial RF Bridge (non-blocking)
  pollSerialBridge();

#if !YODEL_RELAY_ONLY
  // 2. Hardware PTT button on the T1000-E card (debounced + double-tap room cycle)
  bool btn = digitalRead(YODEL_BUTTON_PIN) == HIGH;
  if (btn != lastBtnState && (millis() - lastBtnChangeMs) > 30) {
    lastBtnState = btn;
    uint32_t now = millis();
    lastBtnChangeMs = now;
    if (Bluefruit.connected()) {
      if (!btn && (now - lastBtnReleaseMs) < 350) {
        uint8_t ev = 0x02;  // DOUBLE_TAP
        buttonChar.notify(&ev, 1);
      } else {
        uint8_t ev = btn ? 0x01 : 0x00;
        buttonChar.notify(&ev, 1);
      }
    }
    if (!btn) lastBtnReleaseMs = now;
  }
#endif

  // 3. Handle radio IRQ (TX_DONE, CAD_DONE/CAD_DETECTED, or RX_DONE)
  if (radioReady && radioIrqFlag) {
    radioIrqFlag = false;
    const uint32_t irqFlags = radio.getIrqStatus();
    const uint32_t nowMs = millis();

    if (txInFlight) {
      if ((irqFlags & RADIOLIB_LR11X0_IRQ_TX_DONE) != 0U ||
          (irqFlags & RADIOLIB_LR11X0_IRQ_TIMEOUT) != 0U) {
        radio.finishTransmit();
        txInFlight = false;
        txPacketCount++;
        digitalWrite(YODEL_LED_PIN, HIGH);
        if (txInFlightFromSerial) {
          char ack[56];
          int n = snprintf(
              ack,
              sizeof(ack),
              "YOK,TX,%u,%lu\n",
              static_cast<unsigned>(txInFlightLen),
              static_cast<unsigned long>(nowMs));
          if (n > 0) serialWriteNonBlocking(ack, static_cast<size_t>(n));
        }
        if (cadScheduler.onTxComplete(nowMs)) {
          tuneModemTier(yodel_fw::RfModemTier::FAST_SF7, true);
        } else {
          radioIrqFlag = false;
          radio.startReceive();
        }
      }
    } else if (cadScheduler.state() == yodel_fw::DualModemState::CAD_SF10) {
      const bool detected = (irqFlags & RADIOLIB_LR11X0_IRQ_CAD_DETECTED) != 0U;
      const bool done = (irqFlags & RADIOLIB_LR11X0_IRQ_CAD_DONE) != 0U;
      if (detected || done) {
        if (cadScheduler.onCadComplete(detected, nowMs)) {
          // Stay on SF10/250k and dwell for incoming long-range packet
          radioIrqFlag = false;
          radio.startReceive();
        } else {
          // Channel free: snap immediately back to SF7/500k RX
          tuneModemTier(yodel_fw::RfModemTier::FAST_SF7, true);
        }
      }
    } else if ((irqFlags & RADIOLIB_LR11X0_IRQ_RX_DONE) != 0U) {
      uint8_t rawBuf[yodel_fw::YODEL_MAX_PACKET_LEN];
      size_t len = radio.getPacketLength();
      bool restoreSf7 = false;
      if (len > 0 && len <= sizeof(rawBuf)) {
        int st = radio.readData(rawBuf, len);
        if (st == RADIOLIB_ERR_NONE) {
          rxPacketCount++;
          yodel_fw::RfModemTier rxTier = yodel_fw::RfModemTier::FAST_SF7;
          restoreSf7 = cadScheduler.onRxPacket(nowMs, &rxTier);
          const int16_t rssi = static_cast<int16_t>(radio.getRSSI());
          const float snr = radio.getSNR();

          const uint8_t rxSf =
              (rxTier == yodel_fw::RfModemTier::DEEP_SF10)
                  ? yodel_fw::YODEL_DEEP_SF
                  : activeConfig.sf;
          char rxLine[yodel_fw::YODEL_SERIAL_LINE_MAX];
          size_t rxLineLen = yodel_fw::formatSerialRxFrame(
              nowMs, rxSf, rssi, snr, rawBuf, len, rxLine, sizeof(rxLine));
          if (rxLineLen > 0) {
            serialWriteNonBlocking(rxLine, rxLineLen);
          }

          if (relayRuntimeEnabled) {
            relayEngine.scheduleIfEligible(rawBuf, len, nowMs, static_cast<uint8_t>(rxTier));
          }
#if !YODEL_RELAY_ONLY
          if (Bluefruit.connected()) {
            BLEConnection* conn = Bluefruit.Connection(Bluefruit.connHandle());
            uint8_t bleNotify[yodel_fw::YODEL_MAX_PACKET_LEN + 3];
            size_t notifyLen = yodel_fw::encodeBleRxNotify(
                rssi, snr, rawBuf, len, bleNotify, sizeof(bleNotify));
            if (notifyLen > 0 && conn != nullptr && conn->getMtu() >= notifyLen + 3U) {
              packetChar.notify(bleNotify, notifyLen);
            }
          }
#endif
        }
      }
      if (restoreSf7) {
        tuneModemTier(yodel_fw::RfModemTier::FAST_SF7, true);
      } else {
        radioIrqFlag = false;
        radio.startReceive();
      }
    }
  }

  // 4. Safety timeout guard if TX_DONE IRQ was somehow missed
  const uint32_t txTimeoutMs =
      (cadScheduler.activeTxTier() == yodel_fw::RfModemTier::DEEP_SF10)
          ? TX_TIMEOUT_SF10_MS
          : TX_TIMEOUT_SF7_MS;
  if (radioReady && txInFlight && (millis() - txStartedMs) > txTimeoutMs) {
    radio.finishTransmit();
    txInFlight = false;
    digitalWrite(YODEL_LED_PIN, HIGH);
    if (txInFlightFromSerial) {
      const char* err = "YERR,TX_TIMEOUT\n";
      serialWriteNonBlocking(err, strlen(err));
    }
    if (cadScheduler.onTxComplete(millis())) {
      tuneModemTier(yodel_fw::RfModemTier::FAST_SF7, true);
    } else {
      radioIrqFlag = false;
      radio.startReceive();
    }
  }

  // 5. Apply deferred BLE/Serial radio config safely on loop() when radio is idle
  if (radioReady && !txInFlight && hasPendingConfig) {
    yodel_fw::BleRadioConfig cfg;
    taskENTER_CRITICAL();
    cfg = pendingConfig;
    hasPendingConfig = false;
    taskEXIT_CRITICAL();
    applyRadioConfig(cfg);
  }

  // 6. Drain queued BLE/Serial TX frames (non-blocking) when radio is idle
  if (radioReady && !txInFlight && cadScheduler.state() != yodel_fw::DualModemState::CAD_SF10) {
    uint8_t nextPkt[yodel_fw::YODEL_MAX_PACKET_LEN];
    uint16_t nextLen = 0;
    bool fromSerial = false;
    uint8_t modemTier = 0;
    bool hasNext = false;
    taskENTER_CRITICAL();
    hasNext = txQueue.pop(nextPkt, &nextLen, &fromSerial, &modemTier);
    taskEXIT_CRITICAL();
    if (hasNext) {
      startNonBlockingTx(
          nextPkt,
          nextLen,
          fromSerial,
          static_cast<yodel_fw::RfModemTier>(modemTier));
    }
  }

  // 7. Drain due blind-relay rebroadcasts when radio is idle (preserving RX SF7 vs SF10 tier)
  if (radioReady && !txInFlight && relayRuntimeEnabled &&
      cadScheduler.state() != yodel_fw::DualModemState::CAD_SF10) {
    uint8_t relayOut[yodel_fw::YODEL_MAX_PACKET_LEN];
    uint16_t relayOutLen = 0;
    uint8_t relayTier = 0;
    if (relayEngine.popDue(millis(), relayOut, &relayOutLen, &relayTier)) {
      startNonBlockingTx(
          relayOut,
          relayOutLen,
          false,
          static_cast<yodel_fw::RfModemTier>(relayTier));
    }
  }

  // 8. Auto SF7 + CAD-Scanned SF10 Long-Range Fallback scheduler
  if (radioReady && !txInFlight) {
    const bool hasPendingTx = !txQueue.empty() || (relayRuntimeEnabled && relayEngine.pendingCount() > 0);
    const yodel_fw::CadTickAction cadAct = cadScheduler.poll(millis(), hasPendingTx);
    if (cadAct == yodel_fw::CadTickAction::START_SF10_CAD) {
      tuneModemTier(yodel_fw::RfModemTier::DEEP_SF10, false);
      int16_t cadSt = radio.startChannelScan();
      if (cadSt != RADIOLIB_ERR_NONE) {
        cadScheduler.onCadComplete(false, millis());
        tuneModemTier(yodel_fw::RfModemTier::FAST_SF7, true);
      }
    } else if (cadAct == yodel_fw::CadTickAction::RETURN_TO_SF7_RX) {
      tuneModemTier(yodel_fw::RfModemTier::FAST_SF7, true);
    }
  }

  delay(1);
}
