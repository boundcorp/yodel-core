#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BENCH_SRC="$ROOT_DIR/scripts/dsp_wind_bench"
BUILD_DIR="/tmp/yodel-dsp-wind-bench-build"

# Reuse cached libopus / rnnoise sources from Gradle's .cxx cache when present (instant offline build)
OPUS_CACHE="$(find "$ROOT_DIR/mobile/modules/yodel-radio/android/.cxx" -maxdepth 5 -type d -name "opus-src" 2>/dev/null | head -n 1 || true)"
RNN_CACHE="$(find "$ROOT_DIR/mobile/modules/yodel-radio/android/.cxx" -maxdepth 5 -type d -name "rnnoise-src" 2>/dev/null | head -n 1 || true)"

CMAKE_ARGS=(-S "$BENCH_SRC" -B "$BUILD_DIR" -DCMAKE_BUILD_TYPE=Release)
if [[ -n "$OPUS_CACHE" ]]; then
  CMAKE_ARGS+=("-DFETCHCONTENT_SOURCE_DIR_OPUS=$OPUS_CACHE")
fi
if [[ -n "$RNN_CACHE" ]]; then
  CMAKE_ARGS+=("-DFETCHCONTENT_SOURCE_DIR_RNNOISE=$RNN_CACHE")
fi

cmake "${CMAKE_ARGS[@]}" >/dev/null
cmake --build "$BUILD_DIR" -j"$(nproc)" >/dev/null
"$BUILD_DIR/dsp_wind_bench"
