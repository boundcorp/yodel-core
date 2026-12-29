#pragma once

#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "yodel_relay_core.h"

namespace yodel_fw {

static constexpr size_t YODEL_SERIAL_LINE_MAX = 560;  // "YTX," + 480 hex chars + margin

enum class SerialCmdKind : uint8_t {
  NONE = 0,
  TX_PACKET,
  TX_DEEP_SF10,
  SET_CONFIG,
  SET_RELAY,
  SET_AUTO_CAD,
  GET_STAT,
  INVALID,
};

struct SerialCommand {
  SerialCmdKind kind = SerialCmdKind::NONE;
  uint8_t packet[YODEL_MAX_PACKET_LEN] = {0};
  uint16_t packetLen = 0;
  BleRadioConfig config;
  bool relayEnabled = false;
  bool autoCadEnabled = true;
};

inline int hexNibble(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'A' && c <= 'F') return 10 + (c - 'A');
  if (c >= 'a' && c <= 'f') return 10 + (c - 'a');
  return -1;
}

inline size_t encodeHexUpper(const uint8_t* data, size_t len, char* out, size_t outCap) {
  static constexpr char kHexChars[] = "0123456789ABCDEF";
  if (data == nullptr || out == nullptr || len * 2 + 1 > outCap) return 0;
  for (size_t i = 0; i < len; ++i) {
    out[i * 2] = kHexChars[(data[i] >> 4) & 0x0F];
    out[i * 2 + 1] = kHexChars[data[i] & 0x0F];
  }
  out[len * 2] = '\0';
  return len * 2;
}

inline bool decodeHex(const char* hex, uint8_t* out, size_t outCap, uint16_t* outLen) {
  if (hex == nullptr || out == nullptr || outLen == nullptr) return false;
  size_t len = strlen(hex);
  while (len > 0 && (hex[len - 1] == '\r' || hex[len - 1] == '\n' || hex[len - 1] == ' ' || hex[len - 1] == '\t')) {
    len--;
  }
  if (len == 0 || (len % 2) != 0) return false;
  const size_t bytes = len / 2;
  if (bytes > outCap) return false;
  for (size_t i = 0; i < bytes; ++i) {
    const int hi = hexNibble(hex[i * 2]);
    const int lo = hexNibble(hex[i * 2 + 1]);
    if (hi < 0 || lo < 0) return false;
    out[i] = static_cast<uint8_t>((hi << 4) | lo);
  }
  *outLen = static_cast<uint16_t>(bytes);
  return true;
}

/**
 * Formats an incoming LoRa packet as a newline-terminated USB-Serial bridge line:
 *   YRX,<rssiDbm>,<snrQuarterDb>,<HEX>\n
 */
inline size_t formatSerialRxLine(
    int16_t rssiDbm,
    float snrDb,
    const uint8_t* packet,
    size_t packetLen,
    char* outBuf,
    size_t outCap) {
  if (packet == nullptr || outBuf == nullptr || packetLen == 0 || packetLen > YODEL_MAX_PACKET_LEN) {
    return 0;
  }
  int snrScaled = static_cast<int>(snrDb * 4.0f);
  if (snrScaled < -128) snrScaled = -128;
  if (snrScaled > 127) snrScaled = 127;

  int hdrLen = snprintf(outBuf, outCap, "YRX,%d,%d,", static_cast<int>(rssiDbm), snrScaled);
  if (hdrLen <= 0 || static_cast<size_t>(hdrLen) + packetLen * 2 + 2 > outCap) {
    return 0;
  }
  size_t hexLen = encodeHexUpper(packet, packetLen, outBuf + hdrLen, outCap - static_cast<size_t>(hdrLen) - 1);
  if (hexLen == 0) return 0;
  outBuf[hdrLen + hexLen] = '\n';
  outBuf[hdrLen + hexLen + 1] = '\0';
  return static_cast<size_t>(hdrLen) + hexLen + 1;
}

inline bool isLineEndOrSpace(const char* p) {
  while (*p == ' ' || *p == '\t' || *p == '\r' || *p == '\n') p++;
  return *p == '\0';
}

/**
 * Parses a single newline-stripped ASCII command received over USB-CDC Serial:
 *   YTX,<hex>
 *   YCFG,<freqKhz>,<sf>,<bwKhz>,<txDbm>
 *   YRELAY,<0|1>
 *   YSTAT
 */
inline SerialCommand parseSerialCommand(const char* rawLine) {
  SerialCommand cmd;
  if (rawLine == nullptr) return cmd;

  // Skip leading whitespace
  while (*rawLine == ' ' || *rawLine == '\t' || *rawLine == '\r' || *rawLine == '\n') rawLine++;
  if (*rawLine == '\0') return cmd;

  if (strncmp(rawLine, "YSTAT", 5) == 0 && isLineEndOrSpace(rawLine + 5)) {
    cmd.kind = SerialCmdKind::GET_STAT;
    return cmd;
  }

  if (strncmp(rawLine, "YTX,", 4) == 0) {
    uint16_t pktLen = 0;
    if (decodeHex(rawLine + 4, cmd.packet, YODEL_MAX_PACKET_LEN, &pktLen) &&
        pktLen >= YODEL_MIN_PACKET_LEN) {
      cmd.kind = SerialCmdKind::TX_PACKET;
      cmd.packetLen = pktLen;
    } else {
      cmd.kind = SerialCmdKind::INVALID;
    }
    return cmd;
  }

  if (strncmp(rawLine, "YTX10,", 6) == 0) {
    uint16_t pktLen = 0;
    if (decodeHex(rawLine + 6, cmd.packet, YODEL_MAX_PACKET_LEN, &pktLen) &&
        pktLen >= YODEL_MIN_PACKET_LEN) {
      cmd.kind = SerialCmdKind::TX_DEEP_SF10;
      cmd.packetLen = pktLen;
    } else {
      cmd.kind = SerialCmdKind::INVALID;
    }
    return cmd;
  }

  if (strncmp(rawLine, "YCAD,", 5) == 0) {
    if ((rawLine[5] == '0' || rawLine[5] == '1') && isLineEndOrSpace(rawLine + 6)) {
      cmd.kind = SerialCmdKind::SET_AUTO_CAD;
      cmd.autoCadEnabled = (rawLine[5] == '1');
    } else {
      cmd.kind = SerialCmdKind::INVALID;
    }
    return cmd;
  }

  if (strncmp(rawLine, "YRELAY,", 7) == 0) {
    if ((rawLine[7] == '0' || rawLine[7] == '1') && isLineEndOrSpace(rawLine + 8)) {
      cmd.kind = SerialCmdKind::SET_RELAY;
      cmd.relayEnabled = (rawLine[7] == '1');
    } else {
      cmd.kind = SerialCmdKind::INVALID;
    }
    return cmd;
  }

  if (strncmp(rawLine, "YCFG,", 5) == 0) {
    unsigned long freqKhz = 0;
    unsigned long sf = 0;
    unsigned long bwKhz = 0;
    long txDbm = 0;
    int consumed = 0;
    if (sscanf(rawLine + 5, "%lu,%lu,%lu,%ld%n", &freqKhz, &sf, &bwKhz, &txDbm, &consumed) == 4 &&
        consumed > 0 && isLineEndOrSpace(rawLine + 5 + consumed) &&
        sf <= 255UL && bwKhz <= 65535UL && txDbm >= -128L && txDbm <= 127L) {
      uint8_t packed[8] = {
          static_cast<uint8_t>((freqKhz >> 24) & 0xFF),
          static_cast<uint8_t>((freqKhz >> 16) & 0xFF),
          static_cast<uint8_t>((freqKhz >> 8) & 0xFF),
          static_cast<uint8_t>(freqKhz & 0xFF),
          static_cast<uint8_t>(sf & 0xFF),
          static_cast<uint8_t>((bwKhz >> 8) & 0xFF),
          static_cast<uint8_t>(bwKhz & 0xFF),
          static_cast<uint8_t>(static_cast<int8_t>(txDbm)),
      };
      if (parseBleConfig(packed, sizeof(packed), &cmd.config)) {
        cmd.kind = SerialCmdKind::SET_CONFIG;
        return cmd;
      }
    }
    cmd.kind = SerialCmdKind::INVALID;
    return cmd;
  }

  cmd.kind = SerialCmdKind::INVALID;
  return cmd;
}

}  // namespace yodel_fw
