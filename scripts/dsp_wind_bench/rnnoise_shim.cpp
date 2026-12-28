#include <rnnoise.h>
#include <algorithm>
#include <cmath>
#include <cstdint>
#include "yodel_hpf.h"

namespace {

constexpr int kRnnoiseFrameSize = 480;

struct HostDenoiser {
  DenoiseState* rnn = nullptr;
  yodel::BiquadHpf hpf;
};

}  // namespace

extern "C" {

__attribute__((visibility("default")))
void* yodel_host_denoiser_create(double hpfCutoffHz) {
  auto* ctx = new HostDenoiser();
  ctx->rnn = rnnoise_create(nullptr);
  ctx->hpf.configure(48000.0, hpfCutoffHz > 20.0 ? hpfCutoffHz : 120.0);
  return ctx;
}

__attribute__((visibility("default")))
void yodel_host_denoiser_process(
    void* handle,
    int16_t* pcm,
    int len,
    float* outMaxVad,
    float* outReductionDb) {
  auto* ctx = static_cast<HostDenoiser*>(handle);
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
      frame[i] = ctx->hpf.process(raw);
    }
    float vad = rnnoise_process_frame(ctx->rnn, frame, frame);
    if (vad > maxVad) maxVad = vad;
    for (int i = 0; i < kRnnoiseFrameSize; ++i) {
      float clamped = std::max(-32768.0f, std::min(32767.0f, frame[i]));
      pcm[base + i] = static_cast<int16_t>(std::lrintf(clamped));
      sumSqOut += static_cast<double>(clamped) * clamped;
    }
  }

  double rmsIn = std::sqrt(sumSqIn / std::max(1, len));
  double rmsOut = std::sqrt(sumSqOut / std::max(1, len));
  float reductionDb = 0.0f;
  if (rmsIn > 1.0 && rmsOut > 0.1 && rmsIn > rmsOut) {
    reductionDb = static_cast<float>(20.0 * std::log10(rmsIn / rmsOut));
  }
  *outMaxVad = maxVad;
  *outReductionDb = std::min(45.0f, std::max(0.0f, reductionDb));
}

__attribute__((visibility("default")))
void yodel_host_denoiser_destroy(void* handle) {
  auto* ctx = static_cast<HostDenoiser*>(handle);
  if (ctx->rnn) rnnoise_destroy(ctx->rnn);
  delete ctx;
}

}  // extern "C"
