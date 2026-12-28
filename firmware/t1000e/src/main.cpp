#include <Arduino.h>
#include <SPI.h>
#include <RadioLib.h>
#include "t1000e_pins.h"
#include "yodel_relay_core.h"
#include "yodel_serial_bridge.h"

#if !YODEL_RELAY_ONLY
#include <bluefruit.h>
#endif

// Yodel SenseCAP T1000-E Firmware (nRF52840 + Semtech LR1110)
// Supports two build targets:
//   1. `t1000e`       : Crew puck BLE <-> LoRa bridge + physical button PTT + opportunistic blind relay
//   2. `t1000e_relay` : Headless blind repeater (zero BLE, loop-safe multi-slot relay queue)

static SPIClass loraSpi(NRF_SPIM2, YODEL_LR1110_MISO, YODEL_LR1110_SCK, YODEL_LR1110_MOSI);
static LR1110 radio = new Module(
  YODEL_LR1110_NSS,
  YODEL_LR1110_IRQ,
  YODEL_LR1110_RESET,
  YODEL_LR1110_BUSY,
  loraSpi
);

#if !YODEL_RELAY_ONLY
static BLEService yodelService(YODEL_BLE_SVC_UUID);
static BLECharacteristic configChar(YODEL_BLE_CONFIG_UUID);
static BLECharacteristic packetChar(YODEL_BLE_PACKET_UUID);
static BLECharacteristic buttonChar(YODEL_BLE_BUTTON_UUID);
#endif

static volatile bool rxFlag = false;
static bool radioReady = false;
static yodel_fw::BleRadioConfig activeConfig;
static bool relayRuntimeEnabled = (YODEL_ENABLE_RELAY != 0);
static uint32_t rxPacketCount = 0;
static uint32_t txPacketCount = 0;
static char serialLineBuf[yodel_fw::YODEL_SERIAL_LINE_MAX];
static size_t serialLineLen = 0;
static bool serialLineOverflow = false;

#if !YODEL_RELAY_ONLY
static bool lastBtnState = false;
static uint32_t lastBtnChangeMs = 0;
static uint32_t lastBtnReleaseMs = 0;
static uint8_t txBuf[yodel_fw::YODEL_MAX_PACKET_LEN];
static volatile uint16_t txLen = 0;
#endif

// Loop-safe 4-slot blind relay engine
static yodel_fw::BlindRelayEngine relayEngine;

static void onRadioIrq() {
  rxFlag = true;
}

static void applyRadioConfig(const yodel_fw::BleRadioConfig& cfg) {
  activeConfig = cfg;
  if (!radioReady) return;
  radio.standby();
  radio.setFrequency(cfg.freqMhz);
  radio.setSpreadingFactor(cfg.sf);
  radio.setBandwidth(cfg.bwKhz);
  radio.setCodingRate(5);
  radio.setOutputPower(cfg.txDbm);
  radio.setSyncWord(0x34);
  radio.startReceive();
}

static void printSerialStatus() {
  const uint32_t freqKhz = static_cast<uint32_t>(activeConfig.freqMhz * 1000.0f + 0.5f);
  const uint16_t bwKhz = static_cast<uint16_t>(activeConfig.bwKhz + 0.5f);
  Serial.printf(
      "YSTAT,READY=%d,FREQ=%lu,SF=%u,BW=%u,TXP=%d,RELAY=%d,RELAYED=%lu,RX=%lu,TX=%lu\n",
      radioReady ? 1 : 0,
      static_cast<unsigned long>(freqKhz),
      static_cast<unsigned>(activeConfig.sf),
      static_cast<unsigned>(bwKhz),
      static_cast<int>(activeConfig.txDbm),
      relayRuntimeEnabled ? 1 : 0,
      static_cast<unsigned long>(relayEngine.relayedCount()),
      static_cast<unsigned long>(rxPacketCount),
      static_cast<unsigned long>(txPacketCount));
}

static void handleSerialLine(const char* line) {
  yodel_fw::SerialCommand cmd = yodel_fw::parseSerialCommand(line);
  switch (cmd.kind) {
    case yodel_fw::SerialCmdKind::NONE:
      break;
    case yodel_fw::SerialCmdKind::GET_STAT:
      printSerialStatus();
      break;
    case yodel_fw::SerialCmdKind::SET_RELAY:
      relayRuntimeEnabled = cmd.relayEnabled;
      Serial.printf("YOK,RELAY,%d\n", relayRuntimeEnabled ? 1 : 0);
      break;
    case yodel_fw::SerialCmdKind::SET_CONFIG:
      applyRadioConfig(cmd.config);
      Serial.printf(
          "YOK,CFG,%lu,%u,%u,%d\n",
          static_cast<unsigned long>(cmd.config.freqMhz * 1000.0f + 0.5f),
          static_cast<unsigned>(cmd.config.sf),
          static_cast<unsigned>(cmd.config.bwKhz + 0.5f),
          static_cast<int>(cmd.config.txDbm));
      break;
    case yodel_fw::SerialCmdKind::TX_PACKET:
      if (!radioReady) {
        Serial.println("YERR,RADIO_NOT_READY");
      } else {
        relayEngine.markLocalTx(cmd.packet, cmd.packetLen);
        rxFlag = false;
        radio.transmit(cmd.packet, cmd.packetLen);
        radio.startReceive();
        txPacketCount++;
        Serial.printf("YOK,TX,%u\n", static_cast<unsigned>(cmd.packetLen));
      }
      break;
    case yodel_fw::SerialCmdKind::INVALID:
      Serial.println("YERR,BAD_CMD");
      break;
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
        Serial.println("YERR,LINE_TOO_LONG");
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
    applyRadioConfig(cfg);
  }
}

static void onPacketWrite(uint16_t conn_hdl, BLECharacteristic* chr, uint8_t* data, uint16_t len) {
  (void)conn_hdl;
  (void)chr;
  if (len == 0 || len > sizeof(txBuf)) return;
  memcpy(txBuf, data, len);
  txLen = len;
}

static void setupBle() {
  Bluefruit.configPrphBandwidth(BANDWIDTH_MAX);
  Bluefruit.begin();
  Bluefruit.setTxPower(4);
  Bluefruit.setName("Yodel-T1000E");

  yodelService.begin();

  configChar.setProperties(CHR_PROPS_WRITE | CHR_PROPS_READ);
  configChar.setPermission(SECMODE_OPEN, SECMODE_OPEN);
  configChar.setMaxLen(8);
  configChar.setWriteCallback(onConfigWrite);
  configChar.begin();

  packetChar.setProperties(CHR_PROPS_WRITE_WO_RESP | CHR_PROPS_NOTIFY);
  packetChar.setPermission(SECMODE_OPEN, SECMODE_OPEN);
  packetChar.setMaxLen(yodel_fw::YODEL_MAX_PACKET_LEN);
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

void setup() {
  pinMode(YODEL_LED_PIN, OUTPUT);
  pinMode(YODEL_3V3_EN_PIN, OUTPUT);
  digitalWrite(YODEL_3V3_EN_PIN, HIGH);
  pinMode(YODEL_BUTTON_PIN, INPUT_PULLDOWN);

  Serial.begin(115200);
  loraSpi.begin();

  // Default: US915, SF7, BW 500 kHz, CR 4/5, +22 dBm (Yodel-ARQ live + repair)
  int state = radio.begin(915.0, 500.0, 7, 5, 0x34, 22, 8, YODEL_LR1110_TCXO_V);
  if (state == RADIOLIB_ERR_NONE) {
    radioReady = true;
    radio.setPacketReceivedAction(onRadioIrq);
    radio.startReceive();
    digitalWrite(YODEL_LED_PIN, HIGH);
  } else {
    Serial.printf("LR1110 init failed: %d\n", state);
  }

#if !YODEL_RELAY_ONLY
  setupBle();
#else
  Serial.println("Yodel Headless Blind Relay active (915 MHz SF7/500k +22dBm)");
#endif
}

void loop() {
  // 0. USB-CDC Serial RF Bridge (bench sniffer / parrot repeater / Yodel Base gateway)
  pollSerialBridge();

#if !YODEL_RELAY_ONLY
  // 1. Hardware PTT button on the T1000-E card (debounced + double-tap room cycle)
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

  // 2. Pending TX packet from Android (mark seen so we never self-relay)
  if (radioReady && txLen > 0) {
    uint16_t len = txLen;
    txLen = 0;
    relayEngine.markLocalTx(txBuf, len);
    rxFlag = false;
    radio.transmit(txBuf, len);
    radio.startReceive();
    txPacketCount++;
  }
#endif

  // 3. Pending blind-relay rebroadcasts when jitter backoff expires
  if (radioReady && relayRuntimeEnabled) {
    uint8_t relayOut[yodel_fw::YODEL_MAX_PACKET_LEN];
    uint16_t relayOutLen = 0;
    if (relayEngine.popDue(millis(), relayOut, &relayOutLen)) {
      rxFlag = false;
      digitalWrite(YODEL_LED_PIN, LOW);
      radio.transmit(relayOut, relayOutLen);
      radio.startReceive();
      digitalWrite(YODEL_LED_PIN, HIGH);
    }
  }

  // 4. Incoming LoRa packet -> USB-Serial bridge + BLE notify (if crew puck) + blind-relay
  if (radioReady && rxFlag) {
    rxFlag = false;
    uint8_t rawBuf[yodel_fw::YODEL_MAX_PACKET_LEN];
    size_t len = radio.getPacketLength();
    if (len > 0 && len <= sizeof(rawBuf)) {
      int st = radio.readData(rawBuf, len);
      if (st == RADIOLIB_ERR_NONE) {
        rxPacketCount++;
        const int16_t rssi = static_cast<int16_t>(radio.getRSSI());
        const float snr = radio.getSNR();

        char rxLine[yodel_fw::YODEL_SERIAL_LINE_MAX];
        if (yodel_fw::formatSerialRxLine(rssi, snr, rawBuf, len, rxLine, sizeof(rxLine)) > 0) {
          Serial.print(rxLine);
        }

        if (relayRuntimeEnabled) {
          relayEngine.scheduleIfEligible(rawBuf, len, millis());
        }
#if !YODEL_RELAY_ONLY
        if (Bluefruit.connected()) {
          uint8_t bleNotify[yodel_fw::YODEL_MAX_PACKET_LEN + 3];
          size_t notifyLen = yodel_fw::encodeBleRxNotify(
            rssi,
            snr,
            rawBuf,
            len,
            bleNotify,
            sizeof(bleNotify)
          );
          if (notifyLen > 0) {
            packetChar.notify(bleNotify, notifyLen);
          }
        }
#endif
      }
    }
    radio.startReceive();
  }

  delay(2);
}
