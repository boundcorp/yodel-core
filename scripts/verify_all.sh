#!/usr/bin/env bash
# Yodel — Local Zero-Regression Verification Gate
# Runs every deterministic CI check (Frontend, Mobile TS, Android JUnit,
# Pebble C11 host sim, T1000-E C++17 relay tests, Native RNNoise+libopus DSP
# wind benchmark, Python protocol interop, and brand-copy lint).
#
# Usage:
#   ./scripts/verify_all.sh                  # Full deterministic suite (~30-45s)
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

# Pick up local toolchains if installed in standard Rigel/Linux paths
if [[ -d "/home/linked/.nvm/versions/node/v24.14.1/bin" ]]; then
  export PATH="/home/linked/.nvm/versions/node/v24.14.1/bin:$PATH"
fi
if [[ -z "${JAVA_HOME:-}" && -d "/usr/lib/jvm/java-21-openjdk-amd64" ]]; then
  export JAVA_HOME="/usr/lib/jvm/java-21-openjdk-amd64"
fi
if [[ -z "${ANDROID_HOME:-}" && -d "/home/linked/Android/Sdk" ]]; then
  export ANDROID_HOME="/home/linked/Android/Sdk"
fi

step() {
  echo ""
  echo "================================================================"
  echo "▶ $1"
  echo "================================================================"
}

step "1/7 Brand & Copy Positioning Lint (Zero Mountain/Snowboard Copy)"
if grep -rnEi "snowboard|skiing|chairlift|gondola|apres|backcountry|powder|alpine|slopestyle|mountain|resort|lift line" \
  "$ROOT_DIR/frontend/src" "$ROOT_DIR/mobile/src" "$ROOT_DIR/pebble/src"; then
  echo "FAIL: Found banned legacy mountain/snowboard copy in app/frontend/pebble!" >&2
  exit 1
fi
echo "PASS: frontend/src, mobile/src, and pebble/src copy clean."

step "2/7 Frontend Vite Portable Builds (Octo '/' & GitHub Pages '/yodel/')"
(
  cd "$ROOT_DIR/frontend"
  npm run build
  test -f dist/index.html && test -f dist/404.html
  VITE_BASE_PATH=/yodel/ npm run build
  test -f dist/index.html && test -f dist/404.html
  grep -q 'src="/yodel/assets/' dist/index.html
  # Restore default '/' build for local preview hygiene
  npm run build
)
echo "PASS: Frontend builds verified for both '/' and '/yodel/'."

step "3/7 Mobile TypeScript Typecheck (npx tsc --noEmit)"
(cd "$ROOT_DIR/mobile" && npx tsc --noEmit)
echo "PASS: Mobile TypeScript clean."

step "4/7 Android Native Unit Tests (:yodel-radio:testDebugUnitTest)"
(cd "$ROOT_DIR/mobile/android" && ./gradlew :yodel-radio:testDebugUnitTest --no-daemon)
echo "PASS: Android JUnit suite clean."

step "5/7 Pebble Watchapp Host C11 Sim (-Wall -Wextra -Werror)"
gcc -std=c11 -Wall -Wextra -Werror -O2 \
  -I"$ROOT_DIR/pebble/tests" \
  "$ROOT_DIR/pebble/tests/pebble_sim_test.c" \
  -o /tmp/yodel_pebble_sim_test
/tmp/yodel_pebble_sim_test
rm -f /tmp/yodel_pebble_sim_test

step "6/7 T1000-E Firmware Host C++17 Relay Tests (-Wall -Wextra -Werror)"
g++ -std=c++17 -Wall -Wextra -Werror -O2 \
  -I"$ROOT_DIR/firmware/t1000e/include" \
  "$ROOT_DIR/firmware/t1000e/tests/test_relay_core.cpp" \
  -o /tmp/yodel_test_relay_core
/tmp/yodel_test_relay_core
rm -f /tmp/yodel_test_relay_core

step "7/7 Native RNNoise + libopus DSP Wind Benchmark & Python Protocol Check"
"$ROOT_DIR/scripts/run_dsp_bench.sh"
python3 -m py_compile "$ROOT_DIR/scripts/peer_sim.py" "$ROOT_DIR/scripts/ux_tour.py"
python3 - "$ROOT_DIR/scripts" <<'PY'
import sys
sys.path.insert(0, sys.argv[1])
import peer_sim as ps

# Verify AES-256-GCM round-trip + blind-relay hopCount mutation across BEACON (GPS) & LOCATION_PIN
b_pl = ps.encode_beacon("AUDREY", battery_pct=92, lat=39.3315, lon=-119.8810, alt_m=2558)
wire = bytearray(ps.seal_packet("open-mesh", ps.TYPE_BEACON, 101, 0xA001, 0, b_pl, salt=77, hop_count=0, max_hops=3))
# Simulate blind relay incrementing hop_count (upper nibble of byte 7) without knowing crew key
wire[7] = (1 << 4) | (wire[7] & 0x0F)
opened = ps.open_packet("open-mesh", bytes(wire))
assert opened is not None, "Blind-relayed GPS BEACON failed AES-GCM authentication!"
hdr, pt = opened
assert hdr["hop_count"] == 1 and pt == b_pl

pin_pl = ps.encode_location_pin(39.3298, -119.8832, 2540, "Meet Point")
pin_wire = ps.seal_packet("open-mesh", ps.TYPE_LOCATION_PIN, 101, 0xA001, 4101, pin_pl, salt=78, hop_count=1, max_hops=2)
assert ps.open_packet("wrong-key", pin_wire) is None, "Wrong crew key must fail decryption!"
opened_pin = ps.open_packet("open-mesh", pin_wire)
assert opened_pin is not None and opened_pin[1] == pin_pl
print("PYTHON_PROTOCOL_CRYPTO_TEST PASS (BEACON+GPS blind-relay + LOCATION_PIN + wrong-key reject)")
PY

if [[ "$BUILD_UF2" -eq 1 ]]; then
  step "Bonus: T1000-E ARM nRF52840 Firmware Builds (PlatformIO)"
  PIO_BIN="$(command -v pio || echo /home/linked/.config/python/bin/pio)"
  (cd "$ROOT_DIR/firmware/t1000e" && "$PIO_BIN" run -e t1000e -e t1000e_relay)
fi

echo ""
echo "✅ ALL YODEL ZERO-REGRESSION GATES PASSED!"
