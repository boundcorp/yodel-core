#!/usr/bin/env bash
# Yodel Core — Local Zero-Regression Verification Gate
# Runs every deterministic CI check for boundcorp/yodel-core (Brand-Copy Lint,
# Frontend Vite builds for '/' & '/yodel/', Pebble C11 host sim, T1000-E C++17
# relay & serial-bridge tests, Python protocol crypto interop, plus optional
# PlatformIO ARM nRF52840 .uf2 builds).
#
# Usage:
#   ./scripts/verify_all.sh                  # Full deterministic suite (~10s)
#   ./scripts/verify_all.sh --firmware-uf2   # Also rebuild ARM nRF52840 .uf2 via PlatformIO
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BUILD_UF2=0
for arg in "$@"; do
  case "$arg" in
    --firmware-uf2) BUILD_UF2=1 ;;
    -h|--help)
      sed -n '2,9p' "$0"
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 2
      ;;
  esac
done

if [[ -d "/home/linked/.nvm/versions/node/v24.14.1/bin" ]]; then
  export PATH="/home/linked/.nvm/versions/node/v24.14.1/bin:$PATH"
fi

step() {
  echo ""
  echo "================================================================"
  echo "▶ $1"
  echo "================================================================"
}

step "1/6 Brand & Copy Positioning Lint (Zero Mountain/Snowboard Copy)"
if grep -rnEi "snowboard|skiing|chairlift|gondola|apres|backcountry|powder|alpine|slopestyle|mountain|resort|lift line" \
  "$ROOT_DIR/frontend/src" "$ROOT_DIR/pebble/src"; then
  echo "FAIL: Found banned legacy mountain/snowboard copy in frontend/pebble!" >&2
  exit 1
fi
echo "PASS: frontend/src and pebble/src copy clean."

step "2/6 Frontend Vite Portable Builds (Octo '/' & GitHub Pages '/yodel/')"
(
  cd "$ROOT_DIR/frontend"
  npm run build
  test -f dist/index.html && test -f dist/404.html
  VITE_BASE_PATH=/yodel/ npm run build
  test -f dist/index.html && test -f dist/404.html
  grep -q 'src="/yodel/assets/' dist/index.html
  npm run build
)
echo "PASS: Frontend builds verified for both '/' and '/yodel/'."

step "3/6 Pebble Watchapp Schema & Host C11 Sim (-Wall -Wextra -Werror)"
python3 - "$ROOT_DIR/pebble" <<'PY'
import json, pathlib, sys
pdir = pathlib.Path(sys.argv[1])
pkg = json.loads((pdir / "package.json").read_text())
mk = pkg["pebble"]["messageKeys"]
expected = ["KEY_COMMAND", "KEY_ROOM_NAME", "KEY_STATUS_TEXT", "KEY_UNREAD_COUNT", "KEY_RSSI_DBM", "KEY_CAPTION_TEXT"]
assert isinstance(mk, list) and mk == expected, f"Invalid Pebble messageKeys schema: {mk!r}"
wscript = (pdir / "wscript").read_text()
assert "src/pkjs/index.js" not in wscript or (pdir / "src/pkjs/index.js").exists(), "wscript references missing src/pkjs/index.js"
print(f"PEBBLE_SCHEMA_CHECK PASS (messageKeys={len(mk)} array @ 10000..{10000+len(mk)-1})")
PY
gcc -std=c11 -Wall -Wextra -Werror -O2 \
  -I"$ROOT_DIR/pebble/tests" \
  "$ROOT_DIR/pebble/tests/pebble_sim_test.c" \
  -o /tmp/yodel_pebble_sim_test
/tmp/yodel_pebble_sim_test
gcc -std=c11 -Wall -Wextra -Werror -O2 -DPBL_ROUND \
  -I"$ROOT_DIR/pebble/tests" \
  "$ROOT_DIR/pebble/tests/pebble_sim_test.c" \
  -o /tmp/yodel_pebble_sim_test_round
/tmp/yodel_pebble_sim_test_round
rm -f /tmp/yodel_pebble_sim_test /tmp/yodel_pebble_sim_test_round

step "4/6 T1000-E Firmware Host C++17 Relay & Serial Bridge Tests (-Wall -Wextra -Werror)"
g++ -std=c++17 -Wall -Wextra -Werror -O2 \
  -I"$ROOT_DIR/firmware/t1000e/include" \
  "$ROOT_DIR/firmware/t1000e/tests/test_relay_core.cpp" \
  -o /tmp/yodel_test_relay_core
/tmp/yodel_test_relay_core
rm -f /tmp/yodel_test_relay_core

step "5/6 Python Protocol Crypto & T1000-E Bench Rig Check"
python3 -m py_compile "$ROOT_DIR/scripts/peer_sim.py" "$ROOT_DIR/scripts/t1000e_bench.py"
python3 "$ROOT_DIR/scripts/t1000e_bench.py" self-test
python3 - "$ROOT_DIR/scripts" <<'PY'
import sys
sys.path.insert(0, sys.argv[1])
import peer_sim as ps

b_pl = ps.encode_beacon("AUDREY", battery_pct=92, lat=39.3315, lon=-119.8810, alt_m=2558)
wire = bytearray(ps.seal_packet("open-mesh", ps.TYPE_BEACON, 101, 0xA001, 0, b_pl, salt=77, hop_count=0, max_hops=3))
wire[7] = (1 << 4) | (wire[7] & 0x0F)
opened = ps.open_packet("open-mesh", bytes(wire))
assert opened is not None and opened[0]["hop_count"] == 1 and opened[1] == b_pl

pin_pl = ps.encode_location_pin(39.3298, -119.8832, 2540, "Meet Point")
pin_wire = ps.seal_packet("open-mesh", ps.TYPE_LOCATION_PIN, 101, 0xA001, 4101, pin_pl, salt=78, hop_count=1, max_hops=2)
assert ps.open_packet("wrong-key", pin_wire) is None
opened_pin = ps.open_packet("open-mesh", pin_wire)
assert opened_pin is not None and opened_pin[1] == pin_pl

import zlib
img_bytes = b"RIFF\x18\x00\x00\x00WEBPVP8 " + b"\xAB" * 160
mc_pl = ps.encode_media_chunk(ps.MEDIA_FMT_WEBP, 0, img_bytes[:180], is_repair=False, is_full_res=False)
mc_wire = bytearray(ps.seal_packet("open-mesh", ps.TYPE_MEDIA_CHUNK, 101, 0xA001, 5001, mc_pl, salt=79, hop_count=0, max_hops=2))
assert len(mc_wire) <= 220
mc_wire[7] = (1 << 4) | (mc_wire[7] & 0x0F)
opened_mc = ps.open_packet("open-mesh", bytes(mc_wire))
assert opened_mc is not None and opened_mc[0]["hop_count"] == 1 and opened_mc[1] == mc_pl

me_pl = ps.encode_media_end(ps.MEDIA_FMT_WEBP, 1, len(img_bytes), 360, 270, zlib.crc32(img_bytes) & 0xFFFFFFFF, "Trail fork")
me_wire = ps.seal_packet("open-mesh", ps.TYPE_MEDIA_END, 101, 0xA001, 5001, me_pl, salt=80, hop_count=0, max_hops=2)
opened_me = ps.open_packet("open-mesh", me_wire)
assert opened_me is not None and opened_me[1] == me_pl
print("PYTHON_PROTOCOL_CRYPTO_TEST PASS (BEACON+GPS + LOCATION_PIN + MEDIA_CHUNK/END blind-relay + wrong-key reject)")
PY

step "6/6 Yodel Base Server Auth & Identity v3 Tests (Django + Ed25519/X25519)"
(
  TMP_DATA="$(mktemp -d)"
  trap 'rm -rf "$TMP_DATA"' EXIT
  cd "$ROOT_DIR/server"
  YODEL_DATA_DIR="$TMP_DATA" python3 manage.py test yodel_django --verbosity=2
)

if [[ "$BUILD_UF2" -eq 1 ]]; then
  step "Bonus: T1000-E ARM nRF52840 Firmware Builds (PlatformIO)"
  PIO_BIN="$(command -v pio || echo /home/linked/.config/python/bin/pio)"
  (cd "$ROOT_DIR/firmware/t1000e" && "$PIO_BIN" run -e t1000e -e t1000e_relay)
fi

echo ""
echo "✅ ALL YODEL-CORE ZERO-REGRESSION GATES PASSED!"
