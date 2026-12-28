cmake_minimum_required(VERSION 3.22.1)
project(yodel_audio LANGUAGES C CXX)

include(FetchContent)

# 1. libopus 1.5.2 (static into libyodel_opus.so)
set(OPUS_BUILD_SHARED_LIBRARY OFF CACHE BOOL "" FORCE)
set(OPUS_BUILD_TESTING OFF CACHE BOOL "" FORCE)
set(OPUS_BUILD_PROGRAMS OFF CACHE BOOL "" FORCE)
set(OPUS_INSTALL_PKG_CONFIG_MODULE OFF CACHE BOOL "" FORCE)
set(OPUS_INSTALL_CMAKE_CONFIG_MODULE OFF CACHE BOOL "" FORCE)
set(OPUS_BUILD_FRAMEWORK OFF CACHE BOOL "" FORCE)

FetchContent_Declare(
  opus
  URL https://github.com/xiph/opus/archive/refs/tags/v1.5.2.tar.gz
)
FetchContent_MakeAvailable(opus)

add_library(yodel_opus SHARED yodel_opus_jni.cpp)
target_include_directories(yodel_opus PRIVATE ${opus_SOURCE_DIR}/include)
target_link_libraries(yodel_opus PRIVATE opus log)
target_compile_options(yodel_opus PRIVATE -O3)
target_link_options(yodel_opus PRIVATE -Wl,-z,max-page-size=16384)

# 2. Xiph RNNoise 0.1.1 (separate libyodel_rnnoise.so to avoid celt/kiss_fft symbol clashes with opus)
FetchContent_Declare(
  rnnoise
  URL https://github.com/xiph/rnnoise/archive/refs/tags/v0.1.1.tar.gz
)
FetchContent_GetProperties(rnnoise)
if(NOT rnnoise_POPULATED)
  FetchContent_Populate(rnnoise)
endif()

add_library(rnnoise_core STATIC
  ${rnnoise_SOURCE_DIR}/src/denoise.c
  ${rnnoise_SOURCE_DIR}/src/rnn.c
  ${rnnoise_SOURCE_DIR}/src/rnn_data.c
  ${rnnoise_SOURCE_DIR}/src/rnn_reader.c
  ${rnnoise_SOURCE_DIR}/src/pitch.c
  ${rnnoise_SOURCE_DIR}/src/kiss_fft.c
  ${rnnoise_SOURCE_DIR}/src/celt_lpc.c
)
target_include_directories(rnnoise_core PUBLIC
  ${rnnoise_SOURCE_DIR}/include
  ${rnnoise_SOURCE_DIR}/src
)
target_compile_definitions(rnnoise_core PRIVATE RNNOISE_BUILD)
target_compile_options(rnnoise_core PRIVATE -O3 -fvisibility=hidden)

add_library(yodel_rnnoise SHARED yodel_rnnoise_jni.cpp)
target_link_libraries(yodel_rnnoise PRIVATE rnnoise_core m log)
target_compile_options(yodel_rnnoise PRIVATE -O3)
target_link_options(yodel_rnnoise PRIVATE -Wl,-z,max-page-size=16384)
