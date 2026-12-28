#pragma once

// SenseCAP Card Tracker T1000-E (nRF52840 + Semtech LR1110)
// Exact 1:1 pin mapping backed by custom `variants/tracker_t1000e/variant.cpp`
// (`PINS_COUNT = 48`, `g_ADigitalPinMap[i] == i` for P0.00..P1.15).

#define NRF_PIN(port, pin) (((port) * 32) + (pin))

// LR1110 SPI & Control Lines
#define YODEL_LR1110_SCK    NRF_PIN(0, 11)  // P0.11
#define YODEL_LR1110_MOSI   NRF_PIN(1, 9)   // P1.09
#define YODEL_LR1110_MISO   NRF_PIN(1, 8)   // P1.08
#define YODEL_LR1110_NSS    NRF_PIN(0, 12)  // P0.12
#define YODEL_LR1110_RESET  NRF_PIN(1, 10)  // P1.10
#define YODEL_LR1110_IRQ    NRF_PIN(1, 1)   // P1.01 (DIO9 / IRQ)
#define YODEL_LR1110_BUSY   NRF_PIN(0, 7)   // P0.07

// LR1110 DIO3 TCXO voltage & private LoRa sync word (0x12 avoids public LoRaWAN 0x34)
#define YODEL_LR1110_TCXO_V  1.6f
#define YODEL_LORA_SYNC_WORD 0x12

// Tactile button (active-high with pulldown), green LED, battery & buzzer pins
#define YODEL_BUTTON_PIN    NRF_PIN(0, 6)   // P0.06
#define YODEL_LED_PIN       NRF_PIN(0, 24)  // P0.24
#define YODEL_VBAT_ADC_PIN  NRF_PIN(0, 2)   // P0.02 (AIN0)
#define YODEL_USB_PWR_PIN   NRF_PIN(0, 5)   // P0.05 (EXT_PWR_DETECT)
#define YODEL_BUZZER_PIN    NRF_PIN(0, 25)  // P0.25
#define YODEL_BUZZER_EN_PIN NRF_PIN(1, 5)   // P1.05
#define YODEL_3V3_EN_PIN    NRF_PIN(1, 6)   // P1.06 (Sensor rail only; kept OFF when unused)

// Shared Yodel BLE GATT UUIDs (must match android/.../T1000eBleTransport.kt)
#define YODEL_BLE_SVC_UUID     "796f6465-6c00-4a10-8000-000000000001"
#define YODEL_BLE_CONFIG_UUID  "796f6465-6c01-4a10-8000-000000000001"
#define YODEL_BLE_PACKET_UUID  "796f6465-6c02-4a10-8000-000000000001"
#define YODEL_BLE_BUTTON_UUID  "796f6465-6c03-4a10-8000-000000000001"
