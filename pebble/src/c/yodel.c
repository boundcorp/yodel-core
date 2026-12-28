#include <pebble.h>

// Must match PebbleBridge.kt command constants
#define CMD_PTT_DOWN     1
#define CMD_PTT_UP       2
#define CMD_ASYNC_TOGGLE 3
#define CMD_ROOM_NEXT    4
#define CMD_ROOM_PREV    5
#define CMD_REPLAY_LAST  6
#define CMD_MUTE_TOGGLE  7

// Must fit room (24B) + status (32B) + caption (73B) + unread (4B) + rssi (4B) + 5 tuple headers (35B)
#define YODEL_INBOX_SIZE  256
#define YODEL_OUTBOX_SIZE 64

static Window *s_window;
static TextLayer *s_room_layer;
static TextLayer *s_status_layer;
static TextLayer *s_caption_layer;
static TextLayer *s_meta_layer;

static char s_room_buf[24] = "#MAIN";
static char s_status_buf[32] = "READY";
static char s_caption_buf[76] = "";
static char s_meta_buf[32] = "0 clips";
static int s_last_unread = 0;
static int s_last_rssi = 0;
static bool s_ptt_held = false;

static void send_command(int32_t cmd) {
  DictionaryIterator *iter;
  if (app_message_outbox_begin(&iter) == APP_MSG_OK) {
    dict_write_int32(iter, MESSAGE_KEY_KEY_COMMAND, cmd);
    app_message_outbox_send();
  }
}

static void on_select_down(ClickRecognizerRef recognizer, void *context) {
  (void)recognizer;
  (void)context;
  s_ptt_held = true;
  text_layer_set_text(s_status_layer, "YODELING...");
  vibes_short_pulse();
  send_command(CMD_PTT_DOWN);
}

static void on_select_up(ClickRecognizerRef recognizer, void *context) {
  (void)recognizer;
  (void)context;
  if (!s_ptt_held) return;
  s_ptt_held = false;
  text_layer_set_text(s_status_layer, "READY");
  send_command(CMD_PTT_UP);
}

static void on_up_click(ClickRecognizerRef recognizer, void *context) {
  (void)recognizer;
  (void)context;
  send_command(CMD_ROOM_PREV);
}

static void on_up_long_click(ClickRecognizerRef recognizer, void *context) {
  (void)recognizer;
  (void)context;
  vibes_short_pulse();
  send_command(CMD_REPLAY_LAST);
}

static void on_down_click(ClickRecognizerRef recognizer, void *context) {
  (void)recognizer;
  (void)context;
  send_command(CMD_ROOM_NEXT);
}

static void on_down_long_click(ClickRecognizerRef recognizer, void *context) {
  (void)recognizer;
  (void)context;
  vibes_double_pulse();
  send_command(CMD_MUTE_TOGGLE);
}

static void click_config_provider(void *context) {
  (void)context;
  window_raw_click_subscribe(BUTTON_ID_SELECT, on_select_down, on_select_up, NULL);
  window_single_click_subscribe(BUTTON_ID_UP, on_up_click);
  window_long_click_subscribe(BUTTON_ID_UP, 500, on_up_long_click, NULL);
  window_single_click_subscribe(BUTTON_ID_DOWN, on_down_click);
  window_long_click_subscribe(BUTTON_ID_DOWN, 500, on_down_long_click, NULL);
}

static void inbox_received_cb(DictionaryIterator *iter, void *context) {
  (void)context;
  Tuple *room_t = dict_find(iter, MESSAGE_KEY_KEY_ROOM_NAME);
  if (room_t) {
    snprintf(s_room_buf, sizeof(s_room_buf), "%s", room_t->value->cstring);
    text_layer_set_text(s_room_layer, s_room_buf);
  }

  Tuple *status_t = dict_find(iter, MESSAGE_KEY_KEY_STATUS_TEXT);
  if (status_t && !s_ptt_held) {
    bool is_rx = strncmp(status_t->value->cstring, "RX:", 3) == 0;
    if (is_rx) vibes_double_pulse();
    snprintf(s_status_buf, sizeof(s_status_buf), "%s", status_t->value->cstring);
    text_layer_set_text(s_status_layer, s_status_buf);
  }

  Tuple *caption_t = dict_find(iter, MESSAGE_KEY_KEY_CAPTION_TEXT);
  if (caption_t) {
    bool is_new_pin = strncmp(caption_t->value->cstring, "PIN:", 4) == 0 &&
                      strcmp(s_caption_buf, caption_t->value->cstring) != 0;
    snprintf(s_caption_buf, sizeof(s_caption_buf), "%s", caption_t->value->cstring);
    text_layer_set_text(s_caption_layer, s_caption_buf);
    if (is_new_pin) vibes_double_pulse();
  }

  Tuple *unread_t = dict_find(iter, MESSAGE_KEY_KEY_UNREAD_COUNT);
  Tuple *rssi_t = dict_find(iter, MESSAGE_KEY_KEY_RSSI_DBM);
  if (unread_t || rssi_t) {
    if (unread_t) s_last_unread = (int)unread_t->value->int32;
    if (rssi_t) s_last_rssi = (int)rssi_t->value->int32;
    if (s_last_rssi != 0) {
      snprintf(s_meta_buf, sizeof(s_meta_buf), "%d clips | %d dBm", s_last_unread, s_last_rssi);
    } else {
      snprintf(s_meta_buf, sizeof(s_meta_buf), "%d clips", s_last_unread);
    }
    text_layer_set_text(s_meta_layer, s_meta_buf);
  }
}

static void window_load(Window *window) {
  Layer *root = window_get_root_layer(window);
  GRect bounds = layer_get_bounds(root);

  window_set_background_color(window, GColorBlack);

  s_room_layer = text_layer_create(GRect(4, 10, bounds.size.w - 8, 34));
  text_layer_set_background_color(s_room_layer, GColorClear);
  text_layer_set_text_color(s_room_layer, GColorWhite);
  text_layer_set_font(s_room_layer, fonts_get_system_font(FONT_KEY_GOTHIC_28_BOLD));
  text_layer_set_text_alignment(s_room_layer, GTextAlignmentCenter);
  text_layer_set_text(s_room_layer, s_room_buf);
  layer_add_child(root, text_layer_get_layer(s_room_layer));

  s_status_layer = text_layer_create(GRect(4, 46, bounds.size.w - 8, 28));
  text_layer_set_background_color(s_status_layer, GColorClear);
  text_layer_set_text_color(s_status_layer, GColorWhite);
  text_layer_set_font(s_status_layer, fonts_get_system_font(FONT_KEY_GOTHIC_24_BOLD));
  text_layer_set_text_alignment(s_status_layer, GTextAlignmentCenter);
  text_layer_set_text(s_status_layer, s_status_buf);
  layer_add_child(root, text_layer_get_layer(s_status_layer));

  s_caption_layer = text_layer_create(GRect(6, 78, bounds.size.w - 12, bounds.size.h - 112));
  text_layer_set_background_color(s_caption_layer, GColorClear);
  text_layer_set_text_color(s_caption_layer, GColorWhite);
  text_layer_set_font(s_caption_layer, fonts_get_system_font(FONT_KEY_GOTHIC_18_BOLD));
  text_layer_set_text_alignment(s_caption_layer, GTextAlignmentCenter);
  text_layer_set_text(s_caption_layer, s_caption_buf);
  layer_add_child(root, text_layer_get_layer(s_caption_layer));

  s_meta_layer = text_layer_create(GRect(4, bounds.size.h - 28, bounds.size.w - 8, 22));
  text_layer_set_background_color(s_meta_layer, GColorClear);
  text_layer_set_text_color(s_meta_layer, GColorWhite);
  text_layer_set_font(s_meta_layer, fonts_get_system_font(FONT_KEY_GOTHIC_18));
  text_layer_set_text_alignment(s_meta_layer, GTextAlignmentCenter);
  text_layer_set_text(s_meta_layer, s_meta_buf);
  layer_add_child(root, text_layer_get_layer(s_meta_layer));
}

static void window_unload(Window *window) {
  (void)window;
  text_layer_destroy(s_room_layer);
  text_layer_destroy(s_status_layer);
  text_layer_destroy(s_caption_layer);
  text_layer_destroy(s_meta_layer);
}

static void init(void) {
  s_window = window_create();
  window_set_click_config_provider(s_window, click_config_provider);
  window_set_window_handlers(s_window, (WindowHandlers){
    .load = window_load,
    .unload = window_unload,
  });
  window_stack_push(s_window, true);

  app_message_register_inbox_received(inbox_received_cb);
  app_message_open(YODEL_INBOX_SIZE, YODEL_OUTBOX_SIZE);
}

static void deinit(void) {
  window_destroy(s_window);
}

#ifndef PEBBLE_HOST_TEST
int main(void) {
  init();
  app_event_loop();
  deinit();
}
#endif
