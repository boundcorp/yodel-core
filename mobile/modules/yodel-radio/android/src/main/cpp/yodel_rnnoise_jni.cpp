#include <jni.h>
#include <rnnoise.h>
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <vector>
#include "yodel_hpf.h"

namespace {

constexpr int kRnnoiseFrameSize = 480;  // 10 ms @ 48 kHz

struct WindDenoiserHandle {
  DenoiseState* rnn = nullptr;
  yodel::BiquadHpf hpf;
  bool hpfEnabled = true;
  bool rnnoiseEnabled = true;
};

}  // namespace

extern "C" {

JNIEXPORT jlong JNICALL
Java_net_boundcorp_yodel_radio_audio_NativeRnnoise_nativeCreate(
    JNIEnv* /* env */,
    jobject /* thiz */,
    jdouble hpfCutoffHz) {
  auto* ctx = new WindDenoiserHandle();
  ctx->rnn = rnnoise_create(nullptr);
  ctx->hpf.configure(48000.0, hpfCutoffHz > 20.0 ? hpfCutoffHz : 120.0);
  return reinterpret_cast<jlong>(ctx);
}

JNIEXPORT void JNICALL
Java_net_boundcorp_yodel_radio_audio_NativeRnnoise_nativeSetModes(
    JNIEnv* /* env */,
    jobject /* thiz */,
    jlong handle,
    jboolean enableHpf,
    jboolean enableRnnoise) {
  if (handle == 0) return;
  auto* ctx = reinterpret_cast<WindDenoiserHandle*>(handle);
  ctx->hpfEnabled = enableHpf;
  ctx->rnnoiseEnabled = enableRnnoise;
}

/**
 * Processes a 48 kHz mono PCM16 buffer in-place (length must be a multiple of 480 samples).
 * Applies 120 Hz Butterworth HPF + Xiph RNNoise and returns float[2]:
 *   [0] = peak neural VAD probability (0.0..1.0)
 *   [1] = estimated noise/wind attenuation in dB (>= 0.0)
 */
JNIEXPORT jfloatArray JNICALL
Java_net_boundcorp_yodel_radio_audio_NativeRnnoise_nativeProcessInPlace(
    JNIEnv* env,
    jobject /* thiz */,
    jlong handle,
    jshortArray pcmArray) {
  jfloatArray metrics = env->NewFloatArray(2);
  float stats[2] = {0.0f, 0.0f};

  if (handle == 0 || pcmArray == nullptr) {
    env->SetFloatArrayRegion(metrics, 0, 2, stats);
    return metrics;
  }

  auto* ctx = reinterpret_cast<WindDenoiserHandle*>(handle);
  jsize len = env->GetArrayLength(pcmArray);
  jshort* pcm = env->GetShortArrayElements(pcmArray, nullptr);
  if (pcm == nullptr) {
    env->SetFloatArrayRegion(metrics, 0, 2, stats);
    return metrics;
  }

  double sumSqIn = 0.0;
  double sumSqOut = 0.0;
  float maxVad = 0.0f;
  float frame[kRnnoiseFrameSize];

  int frames = len / kRnnoiseFrameSize;
  for (int f = 0; f < frames; ++f) {
    int base = f * kRnnoiseFrameSize;
    for (int i = 0; i < kRnnoiseFrameSize; ++i) {
      float raw = static_cast<float>(pcm[base + i]);
      sumSqIn += static_cast<double>(raw) * raw;
      frame[i] = ctx->hpfEnabled ? ctx->hpf.process(raw) : raw;
    }

    if (ctx->rnnoiseEnabled && ctx->rnn != nullptr) {
      float vad = rnnoise_process_frame(ctx->rnn, frame, frame);
      if (vad > maxVad) maxVad = vad;
    } else {
      maxVad = 1.0f;
    }

    for (int i = 0; i < kRnnoiseFrameSize; ++i) {
      float clamped = std::max(-32768.0f, std::min(32767.0f, frame[i]));
      pcm[base + i] = static_cast<jshort>(std::lrintf(clamped));
      sumSqOut += static_cast<double>(clamped) * clamped;
    }
  }

  env->ReleaseShortArrayElements(pcmArray, pcm, 0);

  double rmsIn = std::sqrt(sumSqIn / std::max(1, static_cast<int>(len)));
  double rmsOut = std::sqrt(sumSqOut / std::max(1, static_cast<int>(len)));
  float reductionDb = 0.0f;
  if (rmsIn > 1.0 && rmsOut > 0.1 && rmsIn > rmsOut) {
    reductionDb = static_cast<float>(20.0 * std::log10(rmsIn / rmsOut));
  }

  stats[0] = maxVad;
  stats[1] = std::min(45.0f, std::max(0.0f, reductionDb));
  env->SetFloatArrayRegion(metrics, 0, 2, stats);
  return metrics;
}

JNIEXPORT void JNICALL
Java_net_boundcorp_yodel_radio_audio_NativeRnnoise_nativeDestroy(
    JNIEnv* /* env */,
    jobject /* thiz */,
    jlong handle) {
  if (handle == 0) return;
  auto* ctx = reinterpret_cast<WindDenoiserHandle*>(handle);
  if (ctx->rnn != nullptr) {
    rnnoise_destroy(ctx->rnn);
    ctx->rnn = nullptr;
  }
  delete ctx;
}

}  // extern "C"
