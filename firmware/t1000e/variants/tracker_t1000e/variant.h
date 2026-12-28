#ifndef _VARIANT_TRACKER_T1000E_
#define _VARIANT_TRACKER_T1000E_

/** Master clock frequency */
#define VARIANT_MCK (64000000ul)

#define USE_LFXO  // T1000-E has a 32.768 kHz LF crystal

#include "WVariant.h"

#ifdef __cplusplus
extern "C" {
#endif

// Full 48-pin 1:1 nRF52840 GPIO map (P0.00..P0.31 = 0..31, P1.00..P1.15 = 32..47)
#define PINS_COUNT         (48)
#define NUM_DIGITAL_PINS   (48)
#define NUM_ANALOG_INPUTS  (8)
#define NUM_ANALOG_OUTPUTS (0)

// Onboard green LED is P0.24 (NEVER map LED_BLUE to P1.10 / LR1110_RESET!)
#define PIN_LED1     (24)
#define PIN_LED2     (24)
#define LED_BUILTIN  PIN_LED1
#define LED_CONN     PIN_LED1
#define LED_RED      PIN_LED1
#define LED_BLUE     PIN_LED1
#define LED_STATE_ON 1

// Tactile button (P0.06, active-high)
#define PIN_BUTTON1  (6)

// Analog pins (nRF52840 SAADC inputs)
#define PIN_A0 (2)   // P0.02 (VBAT ADC)
#define PIN_A1 (3)   // P0.03
#define PIN_A2 (4)   // P0.04
#define PIN_A3 (5)   // P0.05 (USB/EXT power detect)
#define PIN_A4 (28)  // P0.28
#define PIN_A5 (29)  // P0.29
#define PIN_A6 (30)  // P0.30
#define PIN_A7 (31)  // P0.31

static const uint8_t A0 = PIN_A0;
static const uint8_t A1 = PIN_A1;
static const uint8_t A2 = PIN_A2;
static const uint8_t A3 = PIN_A3;
static const uint8_t A4 = PIN_A4;
static const uint8_t A5 = PIN_A5;
static const uint8_t A6 = PIN_A6;
static const uint8_t A7 = PIN_A7;
#define ADC_RESOLUTION 14

#define PIN_VBAT PIN_A0
#define PIN_AREF PIN_A7
static const uint8_t AREF = PIN_AREF;

// Hardware UART1 (GNSS)
#define PIN_SERIAL1_RX (14)  // P0.14
#define PIN_SERIAL1_TX (13)  // P0.13

// SPI0 / LR1110 Sub-GHz Radio
#define SPI_INTERFACES_COUNT 1
#define PIN_SPI_SCK  (11)       // P0.11
#define PIN_SPI_MISO (32 + 8)   // P1.08 (40)
#define PIN_SPI_MOSI (32 + 9)   // P1.09 (41)

static const uint8_t SS   = (12);  // P0.12
static const uint8_t SCK  = PIN_SPI_SCK;
static const uint8_t MISO = PIN_SPI_MISO;
static const uint8_t MOSI = PIN_SPI_MOSI;

// I2C (accelerometer / sensors)
#define WIRE_INTERFACES_COUNT 1
#define PIN_WIRE_SDA (26)  // P0.26
#define PIN_WIRE_SCL (27)  // P0.27

#ifdef __cplusplus
}
#endif

#define SERIAL_PORT_MONITOR  Serial
#define SERIAL_PORT_USBVIRTUAL Serial
#define SERIAL_PORT_HARDWARE Serial1

#endif /* _VARIANT_TRACKER_T1000E_ */
