#include <pebble.h>

// Must match PebbleBridge.kt command constants (KEY_COMMAND = 10000 via package.json messageKeys array)
#define CMD_PTT_DOWN     1
#define CMD_PTT_UP       2
#define CMD_ASYNC_TOGGLE 3 // Reserved for protocol parity with PebbleBridge.kt
#define CMD_ROOM_NEXT    4
#define CMD_ROOM_PREV    5
#define CMD_REPLAY_LAST  6
#define CMD_MUTE_TOGGLE  7

// Must fit room (23B) + status (31B) + caption (73B) + unread (4B) + rssi (4B) + 5 tuple headers (35B) + 1B count = 171B <= 256B
#define YODEL_INBOX_SIZE         256
#define YODEL_OUTBOX_SIZE        64
#define YODEL_OUTBOX_MAX_RETRIES 3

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

// Outbox single-flight & retry queue prioritizing CMD_PTT_UP so rapid taps never stick phone TX.
static bool s_outbox_inflight = false;
static int32_t s_inflight_cmd = 0;
static bool s_ptt_up_pending = false;
static int32_t s_pending_cmd = 0;
static uint8_t s_pending_retries = 0;

static void copy_utf8_safe(char *dst, size_t dst_size, const char *src) {
  if (!dst || dst_size == 0) return;
  if (!src) {
    dst[0] = '\0';
    return;
  }
  size_t max_len = dst_size - 1;
  size_t si = 0, di = 0;
  while (src[si] != '\0') {
    unsigned char b = (unsigned char)src[si];
    size_t seq_len = 1;
    if ((b & 0x80u) == 0x00u) seq_len = 1;
    else if ((b & 0xE0u) == 0xC0u) seq_len = 2;
    else if ((b & 0xF0u) == 0xE0u) seq_len = 3;
    else if ((b & 0xF8u) == 0xF0u) seq_len = 4;
    else {
      si++;
      continue;
    }
    if (di + seq_len > max_len) break;
    bool valid = true;
    for (size_t k = 1; k < seq_len; k++) {
      if (src[si + k] == '\0' || (((unsigned char)src[si + k] & 0xC0u) != 0x80u)) {
        valid = false;
        break;
      }
    }
    if (!valid) {
      si++;
      continue;
    }
    for (size_t k = 0; k < seq_len; k++) {
      dst[di++] = src[si++];
    }
  }
  dst[di] = '\0';
}

static void queue_command(int32_t cmd) {
  if (cmd == CMD_PTT_UP) {
    s_ptt_up_pending = true;
    if (s_pending_cmd == CMD_PTT_DOWN) {
      s_pending_cmd = 0;
    }
  } else if (!s_ptt_up_pending) {
    s_pending_cmd = cmd;
  }
}

static bool try_dispatch_command(int32_t cmd) {
  DictionaryIterator *iter = NULL;
  AppMessageResult begin_res = app_message_outbox_begin(&iter);
  if (begin_res != APP_MSG_OK || !iter) {
    return false;
  }
  dict_write_int32(iter, MESSAGE_KEY_KEY_COMMAND, cmd);
  s_outbox_inflight = true;
  s_inflight_cmd = cmd;
  AppMessageResult send_res = app_message_outbox_send();
  if (send_res != APP_MSG_OK) {
    s_outbox_inflight = false;
    s_inflight_cmd = 0;
    return false;
  }
  return true;
}

static void flush_pending_command(void) {
  if (s_outbox_inflight) return;
  int32_t next_cmd = 0;
  bool from_ptt_up = false;
  if (s_ptt_up_pending) {
    next_cmd = CMD_PTT_UP;
    s_ptt_up_pending = false;
    from_ptt_up = true;
  } else if (s_pending_cmd != 0) {
    next_cmd = s_pending_cmd;
    s_pending_cmd = 0;
  } else {
    return;
  }
  if (!try_dispatch_command(next_cmd)) {
    if (from_ptt_up) {
      s_ptt_up_pending = true;
    } else {
      queue_command(next_cmd);
    }
  }
}

static void send_command(int32_t cmd) {
  if (s_outbox_inflight) {
    queue_command(cmd);
    return;
  }
  s_pending_retries = 0;
  if (!try_dispatch_command(cmd)) {
    queue_command(cmd);
  }
}

static void outbox_sent_cb(DictionaryIterator *iter, void *context) {
  (void)iter;
  (void)context;
  s_outbox_inflight = false;
  s_inflight_cmd = 0;
  s_pending_retries = 0;
  flush_pending_command();
}

static void outbox_failed_cb(DictionaryIterator *iter, AppMessageResult reason, void *context) {
  (void)iter;
  (void)reason;
  (void)context;
  int32_t failed_cmd = s_inflight_cmd;
  s_outbox_inflight = false;
  s_inflight_cmd = 0;

  // Prioritize any queued CMD_PTT_UP; otherwise retry the failed command up to YODEL_OUTBOX_MAX_RETRIES.
  if (s_ptt_up_pending) {
    s_pending_retries = 0;
    flush_pending_command();
    return;
  }
  if (failed_cmd != 0 && s_pending_retries < YODEL_OUTBOX_MAX_RETRIES) {
    s_pending_retries++;
    queue_command(failed_cmd);
    flush_pending_command();
  } else {
    s_pending_retries = 0;
    flush_pending_command();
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

static bool tuple_is_int(const Tuple *t) {
  return t && (t->type == TUPLE_INT || t->type == TUPLE_UINT);
}

static void inbox_received_cb(DictionaryIterator *iter, void *context) {
  (void)context;
  Tuple *room_t = dict_find(iter, MESSAGE_KEY_KEY_ROOM_NAME);
  if (room_t && room_t->type == TUPLE_CSTRING && room_t->value->cstring) {
    copy_utf8_safe(s_room_buf, sizeof(s_room_buf), room_t->value->cstring);
    text_layer_set_text(s_room_layer, s_room_buf);
  }

  Tuple *status_t = dict_find(iter, MESSAGE_KEY_KEY_STATUS_TEXT);
  if (status_t && status_t->type == TUPLE_CSTRING && status_t->value->cstring && !s_ptt_held) {
    bool is_new_rx = strncmp(status_t->value->cstring, "RX:", 3) == 0 &&
                     strcmp(s_status_buf, status_t->value->cstring) != 0;
    copy_utf8_safe(s_status_buf, sizeof(s_status_buf), status_t->value->cstring);
    text_layer_set_text(s_status_layer, s_status_buf);
    if (is_new_rx) vibes_double_pulse();
  }

  Tuple *caption_t = dict_find(iter, MESSAGE_KEY_KEY_CAPTION_TEXT);
  if (caption_t && caption_t->type == TUPLE_CSTRING && caption_t->value->cstring) {
    bool is_new_pin = strncmp(caption_t->value->cstring, "PIN:", 4) == 0 &&
                      strcmp(s_caption_buf, caption_t->value->cstring) != 0;
    copy_utf8_safe(s_caption_buf, sizeof(s_caption_buf), caption_t->value->cstring);
    text_layer_set_text(s_caption_layer, s_caption_buf);
    if (is_new_pin) vibes_double_pulse();
  }

  Tuple *unread_t = dict_find(iter, MESSAGE_KEY_KEY_UNREAD_COUNT);
  Tuple *rssi_t = dict_find(iter, MESSAGE_KEY_KEY_RSSI_DBM);
  bool has_unread = tuple_is_int(unread_t);
  bool has_rssi = tuple_is_int(rssi_t);
  if (has_unread || has_rssi) {
    if (has_unread) s_last_unread = (int)unread_t->value->int32;
    if (has_rssi) s_last_rssi = (int)rssi_t->value->int32;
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

  const int h_inset = PBL_IF_ROUND_ELSE(18, 4);
  const int top_y = PBL_IF_ROUND_ELSE(18, 8);
  const int bottom_margin = PBL_IF_ROUND_ELSE(34, 24);

  s_room_layer = text_layer_create(GRect(h_inset, top_y, bounds.size.w - (h_inset * 2), 30));
  text_layer_set_background_color(s_room_layer, GColorClear);
  text_layer_set_text_color(s_room_layer, GColorWhite);
  text_layer_set_font(s_room_layer, fonts_get_system_font(FONT_KEY_GOTHIC_24_BOLD));
  text_layer_set_text_alignment(s_room_layer, GTextAlignmentCenter);
  text_layer_set_text(s_room_layer, s_room_buf);
  layer_add_child(root, text_layer_get_layer(s_room_layer));

  s_status_layer = text_layer_create(GRect(h_inset, top_y + 30, bounds.size.w - (h_inset * 2), 26));
  text_layer_set_background_color(s_status_layer, GColorClear);
  text_layer_set_text_color(s_status_layer, GColorWhite);
  text_layer_set_font(s_status_layer, fonts_get_system_font(FONT_KEY_GOTHIC_24_BOLD));
  text_layer_set_text_alignment(s_status_layer, GTextAlignmentCenter);
  text_layer_set_text(s_status_layer, s_status_buf);
  layer_add_child(root, text_layer_get_layer(s_status_layer));

  const int cap_y = top_y + 58;
  const int cap_h = bounds.size.h - cap_y - bottom_margin;
  s_caption_layer = text_layer_create(GRect(h_inset + 2, cap_y, bounds.size.w - ((h_inset + 2) * 2), cap_h));
  text_layer_set_background_color(s_caption_layer, GColorClear);
  text_layer_set_text_color(s_caption_layer, GColorWhite);
  text_layer_set_font(s_caption_layer, fonts_get_system_font(FONT_KEY_GOTHIC_14_BOLD));
  text_layer_set_text_alignment(s_caption_layer, GTextAlignmentCenter);
  text_layer_set_text(s_caption_layer, s_caption_buf);
  layer_add_child(root, text_layer_get_layer(s_caption_layer));
#ifdef PBL_ROUND
  text_layer_enable_screen_text_flow_and_paging(s_caption_layer, 6);
#endif

  s_meta_layer = text_layer_create(GRect(h_inset, bounds.size.h - bottom_margin, bounds.size.w - (h_inset * 2), 20));
  text_layer_set_background_color(s_meta_layer, GColorClear);
  text_layer_set_text_color(s_meta_layer, GColorWhite);
  text_layer_set_font(s_meta_layer, fonts_get_system_font(FONT_KEY_GOTHIC_14));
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
  app_message_register_outbox_sent(outbox_sent_cb);
  app_message_register_outbox_failed(outbox_failed_cb);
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
