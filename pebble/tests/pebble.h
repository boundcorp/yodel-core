#ifndef PEBBLE_HOST_STUB_H
#define PEBBLE_HOST_STUB_H

#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

// Message keys auto-assigned from pebble/package.json messageKeys array (Pebble SDK 3/4 starts at 10000)
#define MESSAGE_KEY_KEY_COMMAND      10000
#define MESSAGE_KEY_KEY_ROOM_NAME    10001
#define MESSAGE_KEY_KEY_STATUS_TEXT  10002
#define MESSAGE_KEY_KEY_UNREAD_COUNT 10003
#define MESSAGE_KEY_KEY_RSSI_DBM     10004
#define MESSAGE_KEY_KEY_CAPTION_TEXT 10005

#ifdef PBL_ROUND
#define PBL_IF_ROUND_ELSE(if_true, if_false) (if_true)
#else
#define PBL_IF_ROUND_ELSE(if_true, if_false) (if_false)
#endif

typedef enum {
  APP_MSG_OK = 0,
  APP_MSG_SEND_TIMEOUT = 2,
  APP_MSG_SEND_REJECTED = 4,
  APP_MSG_BUSY = 32,
  APP_MSG_BUFFER_OVERFLOW = 64
} AppMessageResult;

typedef enum {
  TUPLE_BYTE_ARRAY = 0,
  TUPLE_CSTRING = 1,
  TUPLE_UINT = 2,
  TUPLE_INT = 3
} TupleType;

typedef enum {
  BUTTON_ID_BACK = 0,
  BUTTON_ID_UP = 1,
  BUTTON_ID_SELECT = 2,
  BUTTON_ID_DOWN = 3
} ButtonId;

typedef enum {
  GColorBlack = 0,
  GColorWhite = 1,
  GColorClear = 2
} GColor;

typedef enum {
  GTextAlignmentLeft = 0,
  GTextAlignmentCenter = 1,
  GTextAlignmentRight = 2
} GTextAlignment;

#define FONT_KEY_GOTHIC_14      "GOTHIC_14"
#define FONT_KEY_GOTHIC_14_BOLD "GOTHIC_14_BOLD"
#define FONT_KEY_GOTHIC_18      "GOTHIC_18"
#define FONT_KEY_GOTHIC_18_BOLD "GOTHIC_18_BOLD"
#define FONT_KEY_GOTHIC_24_BOLD "GOTHIC_24_BOLD"
#define FONT_KEY_GOTHIC_28_BOLD "GOTHIC_28_BOLD"

typedef struct { int x; int y; } GPoint;
typedef struct { int w; int h; } GSize;
typedef struct { GPoint origin; GSize size; } GRect;
static inline GRect GRect_make(int x, int y, int w, int h) {
  GRect r = {{x, y}, {w, h}};
  return r;
}
#define GRect(x, y, w, h) GRect_make(x, y, w, h)

typedef const char *GFont;
typedef void *ClickRecognizerRef;
typedef void (*ClickHandler)(ClickRecognizerRef recognizer, void *context);
typedef void (*ClickConfigProvider)(void *context);

typedef struct Layer {
  GRect bounds;
} Layer;

typedef struct TextLayer {
  Layer layer;
  const char *text;
} TextLayer;

typedef struct Window {
  Layer root;
  ClickConfigProvider click_provider;
} Window;

typedef struct {
  void (*load)(Window *window);
  void (*unload)(Window *window);
} WindowHandlers;

typedef struct {
  const char *cstring;
  int32_t int32;
} TupleValue;

typedef struct {
  uint32_t key;
  TupleType type;
  TupleValue value[1];
} Tuple;

typedef struct {
  Tuple tuples[16];
  int count;
} DictionaryIterator;

typedef void (*AppMessageInboxReceived)(DictionaryIterator *iter, void *context);
typedef void (*AppMessageOutboxSent)(DictionaryIterator *iter, void *context);
typedef void (*AppMessageOutboxFailed)(DictionaryIterator *iter, AppMessageResult reason, void *context);

// Host test hooks implemented in pebble_sim_test.c
Window *window_create(void);
void window_destroy(Window *w);
void window_set_click_config_provider(Window *w, ClickConfigProvider provider);
void window_set_window_handlers(Window *w, WindowHandlers handlers);
void window_stack_push(Window *w, bool animated);
void window_set_background_color(Window *w, GColor color);
Layer *window_get_root_layer(Window *w);
GRect layer_get_bounds(Layer *l);
void layer_add_child(Layer *parent, Layer *child);

TextLayer *text_layer_create(GRect frame);
void text_layer_destroy(TextLayer *tl);
void text_layer_set_background_color(TextLayer *tl, GColor color);
void text_layer_set_text_color(TextLayer *tl, GColor color);
void text_layer_set_font(TextLayer *tl, GFont font);
void text_layer_set_text_alignment(TextLayer *tl, GTextAlignment align);
void text_layer_set_text(TextLayer *tl, const char *text);
void text_layer_enable_screen_text_flow_and_paging(TextLayer *tl, uint8_t inset);
Layer *text_layer_get_layer(TextLayer *tl);
GFont fonts_get_system_font(const char *key);

void window_raw_click_subscribe(ButtonId id, ClickHandler down, ClickHandler up, void *ctx);
void window_single_click_subscribe(ButtonId id, ClickHandler handler);
void window_long_click_subscribe(ButtonId id, uint16_t delay_ms, ClickHandler down, ClickHandler up);

void vibes_short_pulse(void);
void vibes_double_pulse(void);

AppMessageResult app_message_outbox_begin(DictionaryIterator **iter);
void dict_write_int32(DictionaryIterator *iter, uint32_t key, int32_t value);
AppMessageResult app_message_outbox_send(void);
Tuple *dict_find(const DictionaryIterator *iter, uint32_t key);
void app_message_register_inbox_received(AppMessageInboxReceived cb);
void app_message_register_outbox_sent(AppMessageOutboxSent cb);
void app_message_register_outbox_failed(AppMessageOutboxFailed cb);
AppMessageResult app_message_open(uint32_t size_inbound, uint32_t size_outbound);
void app_event_loop(void);

#endif
