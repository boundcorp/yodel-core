cmake_minimum_required(VERSION 3.22)
project(yodel_dsp_wind_bench LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)
include(FetchContent)

set(YODEL_CPP_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../../mobile/modules/yodel-radio/android/src/main/cpp")

# 1. libopus 1.5.2 (static)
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

# 2. Xiph RNNoise 0.1.1 (isolated shared shim with -fvisibility=hidden to avoid kiss_fft clash with opus)
FetchContent_Declare(
  rnnoise
  URL https://github.com/xiph/rnnoise/archive/refs/tags/v0.1.1.tar.gz
)
FetchContent_GetProperties(rnnoise)
if(NOT rnnoise_POPULATED)
  FetchContent_Populate(rnnoise)
endif()

add_library(rnnoise_core_host STATIC
  ${rnnoise_SOURCE_DIR}/src/denoise.c
  ${rnnoise_SOURCE_DIR}/src/rnn.c
  ${rnnoise_SOURCE_DIR}/src/rnn_data.c
  ${rnnoise_SOURCE_DIR}/src/rnn_reader.c
  ${rnnoise_SOURCE_DIR}/src/pitch.c
  ${rnnoise_SOURCE_DIR}/src/kiss_fft.c
  ${rnnoise_SOURCE_DIR}/src/celt_lpc.c
)
target_include_directories(rnnoise_core_host PUBLIC
  ${rnnoise_SOURCE_DIR}/include
  ${rnnoise_SOURCE_DIR}/src
)
target_compile_definitions(rnnoise_core_host PRIVATE RNNOISE_BUILD)
target_compile_options(rnnoise_core_host PRIVATE -O3 -fPIC -fvisibility=hidden)

add_library(yodel_rnnoise_host SHARED rnnoise_shim.cpp)
target_include_directories(yodel_rnnoise_host PRIVATE ${YODEL_CPP_DIR})
target_link_libraries(yodel_rnnoise_host PRIVATE rnnoise_core_host m)
target_compile_options(yodel_rnnoise_host PRIVATE -O3 -fvisibility=hidden)

add_executable(dsp_wind_bench dsp_wind_bench.cpp)
target_include_directories(dsp_wind_bench PRIVATE ${opus_SOURCE_DIR}/include)
target_link_libraries(dsp_wind_bench PRIVATE opus yodel_rnnoise_host m)
target_compile_options(dsp_wind_bench PRIVATE -O3 -Wall -Wextra)
set_target_properties(dsp_wind_bench PROPERTIES BUILD_RPATH "$ORIGIN")
