#include "variant.h"
#include "nrf.h"
#include "wiring_constants.h"
#include "wiring_digital.h"

// Exact 1:1 nRF52840 GPIO map so raw NRF_PIN(port, pin) values map directly to hardware
// with zero out-of-bounds translation (P0.00..P0.31 = 0..31, P1.00..P1.15 = 32..47).
const uint32_t g_ADigitalPinMap[PINS_COUNT] = {
    0,  1,  2,  3,  4,  5,  6,  7,   // P0.00..P0.07
    8,  9,  10, 11, 12, 13, 14, 15,  // P0.08..P0.15
    16, 17, 18, 19, 20, 21, 22, 23,  // P0.16..P0.23
    24, 25, 26, 27, 28, 29, 30, 31,  // P0.24..P0.31
    32, 33, 34, 35, 36, 37, 38, 39,  // P1.00..P1.07
    40, 41, 42, 43, 44, 45, 46, 47,  // P1.08..P1.15
};

void initVariant() {
  // Keep P0.24 LED off at boot; intentionally DO NOT touch P1.10 (LR1110_RESET),
  // P1.06 (sensor 3V3_EN), or any Feather-specific pins.
  pinMode(PIN_LED1, OUTPUT);
  digitalWrite(PIN_LED1, LOW);
}
