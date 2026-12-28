#define PEBBLE_HOST_TEST 1
#include "pebble.h"
#include <assert.h>

static Window g_win;
static WindowHandlers g_handlers;
static ClickHandler g_select_down, g_select_up;
static ClickHandler g_up_click, g_up_long;
static ClickHandler g_down_click, g_down_long;
static AppMessageInboxReceived g_inbox_cb;
static uint32_t g_inbox_size = 0, g_outbox_size = 0;
static int g_short_vibes = 0, g_double_vibes = 0;
static DictionaryIterator g_outbox;
static int32_t g_sent_cmds[32];
static int g_sent_count = 0;

Window *window_create(void) {
  memset(&g_win, 0, sizeof(g_win));
  g_win.root.bounds = GRect(0, 0, 144, 168);
  return &g_win;
}
void window_destroy(Window *w) {
  if (g_handlers.unload) g_handlers.unload(w);
}
void window_set_click_config_provider(Window *w, ClickConfigProvider provider) {
  w->click_provider = provider;
}
void window_set_window_handlers(Window *w, WindowHandlers handlers) {
  (void)w;
  g_handlers = handlers;
}
void window_stack_push(Window *w, bool animated) {
  (void)animated;
  if (g_handlers.load) g_handlers.load(w);
  if (w->click_provider) w->click_provider(NULL);
}
void window_set_background_color(Window *w, GColor color) { (void)w; (void)color; }
Layer *window_get_root_layer(Window *w) { return &w->root; }
GRect layer_get_bounds(Layer *l) { return l->bounds; }
void layer_add_child(Layer *parent, Layer *child) { (void)parent; (void)child; }

TextLayer *text_layer_create(GRect frame) {
  TextLayer *tl = calloc(1, sizeof(TextLayer));
  tl->layer.bounds = frame;
  return tl;
}
void text_layer_destroy(TextLayer *tl) { free(tl); }
void text_layer_set_background_color(TextLayer *tl, GColor color) { (void)tl; (void)color; }
void text_layer_set_text_color(TextLayer *tl, GColor color) { (void)tl; (void)color; }
void text_layer_set_font(TextLayer *tl, GFont font) { (void)tl; (void)font; }
void text_layer_set_text_alignment(TextLayer *tl, GTextAlignment align) { (void)tl; (void)align; }
void text_layer_set_text(TextLayer *tl, const char *text) { tl->text = text; }
Layer *text_layer_get_layer(TextLayer *tl) { return &tl->layer; }
GFont fonts_get_system_font(const char *key) { return key; }

void window_raw_click_subscribe(ButtonId id, ClickHandler down, ClickHandler up, void *ctx) {
  (void)ctx;
  if (id == BUTTON_ID_SELECT) {
    g_select_down = down;
    g_select_up = up;
  }
}
void window_single_click_subscribe(ButtonId id, ClickHandler handler) {
  if (id == BUTTON_ID_UP) g_up_click = handler;
  if (id == BUTTON_ID_DOWN) g_down_click = handler;
}
void window_long_click_subscribe(ButtonId id, uint16_t delay_ms, ClickHandler down, ClickHandler up) {
  (void)delay_ms;
  (void)up;
  if (id == BUTTON_ID_UP) g_up_long = down;
  if (id == BUTTON_ID_DOWN) g_down_long = down;
}

void vibes_short_pulse(void) { g_short_vibes++; }
void vibes_double_pulse(void) { g_double_vibes++; }

AppMessageResult app_message_outbox_begin(DictionaryIterator **iter) {
  memset(&g_outbox, 0, sizeof(g_outbox));
  *iter = &g_outbox;
  return APP_MSG_OK;
}
void dict_write_int32(DictionaryIterator *iter, uint32_t key, int32_t value) {
  Tuple *t = &iter->tuples[iter->count++];
  t->key = key;
  t->value[0].int32 = value;
}
AppMessageResult app_message_outbox_send(void) {
  Tuple *t = dict_find(&g_outbox, MESSAGE_KEY_KEY_COMMAND);
  if (t && g_sent_count < 32) {
    g_sent_cmds[g_sent_count++] = t->value[0].int32;
  }
  return APP_MSG_OK;
}
Tuple *dict_find(const DictionaryIterator *iter, uint32_t key) {
  for (int i = 0; i < iter->count; i++) {
    if (iter->tuples[i].key == key) return (Tuple *)&iter->tuples[i];
  }
  return NULL;
}
void app_message_register_inbox_received(AppMessageInboxReceived cb) { g_inbox_cb = cb; }
AppMessageResult app_message_open(uint32_t size_inbound, uint32_t size_outbound) {
  g_inbox_size = size_inbound;
  g_outbox_size = size_outbound;
  return APP_MSG_OK;
}
void app_event_loop(void) {}

// Include the real Pebble watchapp source directly so gcc checks every symbol with -Werror
#include "../src/c/yodel.c"

int main(void) {
  init();

  // 1. Assert inbox buffer fits 5-key HUD payload with 72-char caption (fixes 128B overflow bug)
  assert(g_inbox_size >= 256);
  assert(g_outbox_size >= 64);
  assert(strcmp(s_room_layer->text, "#MAIN") == 0);
  assert(strcmp(s_status_layer->text, "READY") == 0);

  // 2. Test hardware button commands
  g_select_down(NULL, NULL);
  assert(strcmp(s_status_layer->text, "YODELING...") == 0);
  assert(g_short_vibes == 1);
  g_select_up(NULL, NULL);
  assert(strcmp(s_status_layer->text, "READY") == 0);

  g_up_click(NULL, NULL);
  g_up_long(NULL, NULL);
  g_down_click(NULL, NULL);
  g_down_long(NULL, NULL);

  assert(g_sent_count == 6);
  assert(g_sent_cmds[0] == CMD_PTT_DOWN);
  assert(g_sent_cmds[1] == CMD_PTT_UP);
  assert(g_sent_cmds[2] == CMD_ROOM_PREV);
  assert(g_sent_cmds[3] == CMD_REPLAY_LAST);
  assert(g_sent_cmds[4] == CMD_ROOM_NEXT);
  assert(g_sent_cmds[5] == CMD_MUTE_TOGGLE);
  assert(g_double_vibes == 1);

  // 3. Test full 5-key inbox update including 72-char caption + RX double-vibe
  DictionaryIterator inbox = {0};
  inbox.tuples[inbox.count++] = (Tuple){MESSAGE_KEY_KEY_ROOM_NAME, {{.cstring = "#LONG-RANGE"}}};
  inbox.tuples[inbox.count++] = (Tuple){MESSAGE_KEY_KEY_STATUS_TEXT, {{.cstring = "RX: AUDREY"}}};
  inbox.tuples[inbox.count++] = (Tuple){MESSAGE_KEY_KEY_UNREAD_COUNT, {{.int32 = 4}}};
  inbox.tuples[inbox.count++] = (Tuple){MESSAGE_KEY_KEY_RSSI_DBM, {{.int32 = -88}}};
  inbox.tuples[inbox.count++] = (Tuple){
    MESSAGE_KEY_KEY_CAPTION_TEXT,
    {{.cstring = "AUDREY: Copy that on #LONG-RANGE, signal loud and clear at waypoint two!"}},
  };
  g_inbox_cb(&inbox, NULL);

  assert(strcmp(s_room_layer->text, "#LONG-RANGE") == 0);
  assert(strcmp(s_status_layer->text, "RX: AUDREY") == 0);
  assert(strcmp(s_meta_layer->text, "4 clips | -88 dBm") == 0);
  assert(strstr(s_caption_layer->text, "waypoint two!") != NULL);
  assert(g_double_vibes == 2);

  // 4. Test partial update preserves last RSSI when only unread changes
  DictionaryIterator partial = {0};
  partial.tuples[partial.count++] = (Tuple){MESSAGE_KEY_KEY_UNREAD_COUNT, {{.int32 = 5}}};
  g_inbox_cb(&partial, NULL);
  assert(strcmp(s_meta_layer->text, "5 clips | -88 dBm") == 0);

  // 5. Test encrypted Rally Pin alert ("PIN: ...") triggers double-vibe once and dedups repeats
  DictionaryIterator pinMsg = {0};
  pinMsg.tuples[pinMsg.count++] = (Tuple){
    MESSAGE_KEY_KEY_CAPTION_TEXT,
    {{.cstring = "PIN: Meet Point (252m NE - AUDREY)"}},
  };
  g_inbox_cb(&pinMsg, NULL);
  assert(strcmp(s_caption_layer->text, "PIN: Meet Point (252m NE - AUDREY)") == 0);
  assert(g_double_vibes == 3);
  // Identical repeat HUD refresh must NOT re-vibrate
  g_inbox_cb(&pinMsg, NULL);
  assert(g_double_vibes == 3);

  deinit();
  printf("PEBBLE_SIM_TEST PASS (inbox=%uB, cmds=%d, vibes=%d/%d)\n",
         g_inbox_size, g_sent_count, g_short_vibes, g_double_vibes);
  return 0;
}
