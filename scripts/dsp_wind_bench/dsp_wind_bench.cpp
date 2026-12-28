/**
 * Yodel Native Audio DSP Wind Stress Benchmark
 *
 * Exercises the exact production audio pipeline on host CPU:
 *   120 Hz Butterworth HPF (`yodel_hpf.h`) -> Xiph RNNoise 0.1.1 -> libopus 1.5.2 (6k / 8k / 12k)
 *   + In-Band FEC & PLC loss-recovery verification.
 *
 * Enforces hard engineering budgets:
 *   - Pure 25-35 mph wind gust attenuation >= 18.0 dB & low false-VAD
 *   - Speech + wind denoise >= 4.0 dB while preserving voiced energy
 *   - libopus 60 ms frame budgets: <= 50 B @ 6 kbps, <= 68 B @ 8 kbps, <= 100 B @ 12 kbps
 *   - Per-frame pipeline latency < 15 ms (real-time budget: 60 ms)
 */

#include <opus.h>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <vector>

extern "C" {
void* yodel_host_denoiser_create(double hpfCutoffHz);
void yodel_host_denoiser_process(void* handle, int16_t* pcm, int len, float* outMaxVad, float* outReductionDb);
void yodel_host_denoiser_destroy(void* handle);
}

namespace {

constexpr int kSampleRate = 48000;
constexpr int kFrameSamples = 2880;  // 60 ms @ 48 kHz (6 x 480-sample RNNoise subframes)
constexpr double kPi = 3.14159265358979323846;

double computeRms(const std::vector<int16_t>& pcm) {
  double sumSq = 0.0;
  for (int16_t s : pcm) sumSq += static_cast<double>(s) * s;
  return std::sqrt(sumSq / std::max<size_t>(1, pcm.size()));
}

void generateWindFrame(std::vector<int16_t>& pcm, int frameIdx, uint32_t& rng, double& lpState) {
  // Realistic turbulent 25-35 mph wind: low-pass filtered aerodynamic buffeting (~90 Hz) + broadband hiss
  constexpr double alpha = 0.012;  // ~92 Hz 1-pole LPF @ 48 kHz
  for (int i = 0; i < kFrameSamples; ++i) {
    const double t = static_cast<double>(frameIdx * kFrameSamples + i) / kSampleRate;
    const double gustEnv = 0.72 + 0.28 * std::sin(2.0 * kPi * 1.1 * t);
    rng = rng * 1664525u + 1013904223u;
    const double white = (static_cast<double>((rng >> 16) & 0x7FFF) / 16384.0) - 1.0;
    lpState += alpha * (white - lpState);
    const double rumble = lpState * 58000.0;
    const double hiss = white * 2600.0;
    const double s = gustEnv * (rumble + hiss);
    pcm[i] = static_cast<int16_t>(std::max(-32768.0, std::min(32767.0, s)));
  }
}

void generateSpeechPlusWindFrame(
    std::vector<int16_t>& pcm,
    int frameIdx,
    uint32_t& rng,
    double& lpState) {
  generateWindFrame(pcm, frameIdx, rng, lpState);
  // Add realistic harmonic speech formants (F0 ~165 Hz, F1 ~500 Hz, F2 ~1350 Hz, F3 ~2400 Hz)
  for (int i = 0; i < kFrameSamples; ++i) {
    const double t = static_cast<double>(frameIdx * kFrameSamples + i) / kSampleRate;
    const double pitchMod = 165.0 + 25.0 * std::sin(2.0 * kPi * 3.2 * t);
    const double voice = std::sin(2.0 * kPi * pitchMod * t) * 3200.0 +
                         std::sin(2.0 * kPi * 510.0 * t) * 5800.0 +
                         std::sin(2.0 * kPi * 1350.0 * t) * 3600.0 +
                         std::sin(2.0 * kPi * 2400.0 * t) * 1800.0;
    const double mixed = static_cast<double>(pcm[i]) + voice;
    pcm[i] = static_cast<int16_t>(std::max(-32768.0, std::min(32767.0, mixed)));
  }
}

OpusEncoder* createYodelEncoder(int bitrateBps) {
  int err = 0;
  OpusEncoder* enc = opus_encoder_create(kSampleRate, 1, OPUS_APPLICATION_VOIP, &err);
  if (err != OPUS_OK || !enc) return nullptr;
  opus_encoder_ctl(enc, OPUS_SET_BITRATE(bitrateBps));
  opus_encoder_ctl(enc, OPUS_SET_SIGNAL(OPUS_SIGNAL_VOICE));
  opus_encoder_ctl(enc, OPUS_SET_VBR(1));
  opus_encoder_ctl(enc, OPUS_SET_VBR_CONSTRAINT(1));
  opus_encoder_ctl(enc, OPUS_SET_COMPLEXITY(5));
  opus_encoder_ctl(enc, OPUS_SET_INBAND_FEC(1));
  opus_encoder_ctl(enc, OPUS_SET_PACKET_LOSS_PERC(15));
  opus_encoder_ctl(enc, OPUS_SET_DTX(1));
  return enc;
}

}  // namespace

int main() {
  std::printf("=== Yodel Native DSP Wind Stress Benchmark ===\n");
  std::printf("Codec: %s | 48 kHz mono | 60 ms frames (%d samples)\n", opus_get_version_string(), kFrameSamples);

  bool allPass = true;

  // -------------------------------------------------------------------------
  // 1. Pure 25-35 mph Wind Gusts (20 frames = 1.2s)
  // -------------------------------------------------------------------------
  void* windDn = yodel_host_denoiser_create(120.0);
  uint32_t rng = 0x594F444Cu;
  double windLp = 0.0;
  double sumWindCutDb = 0.0;
  double sumWindVad = 0.0;
  int settledCount = 0;
  std::vector<int16_t> pcm(kFrameSamples);

  for (int f = 0; f < 20; ++f) {
    generateWindFrame(pcm, f, rng, windLp);
    float vad = 0.0f, cutDb = 0.0f;
    yodel_host_denoiser_process(windDn, pcm.data(), kFrameSamples, &vad, &cutDb);
    if (f >= 4) {  // skip initial 240 ms RNN warmup
      sumWindCutDb += cutDb;
      sumWindVad += vad;
      settledCount++;
    }
  }
  yodel_host_denoiser_destroy(windDn);

  const double meanWindCutDb = sumWindCutDb / settledCount;
  const double meanWindVad = sumWindVad / settledCount;
  const bool windPass = (meanWindCutDb >= 18.0) && (meanWindVad <= 0.35);
  std::printf("[%s] Pure Wind (25-35 mph): mean_cut=%.2f dB (>= 18.0), mean_vad=%.2f (<= 0.35)\n",
              windPass ? "PASS" : "FAIL", meanWindCutDb, meanWindVad);
  if (!windPass) allPass = false;

  // -------------------------------------------------------------------------
  // 2. Speech + Wind Mix across 6k / 8k / 12k libopus + FEC/PLC recovery
  // -------------------------------------------------------------------------
  struct BitrateBudget {
    int bps;
    const char* label;
    double maxMeanBytes;
    int maxPeakBytes;
  };
  const BitrateBudget budgets[] = {
      {6000, "6k (SF10/250k)", 50.0, 72},
      {8000, "8k (SF7/500k)", 68.0, 96},
      {12000, "12k (Hi-Fi)", 100.0, 132},
  };

  for (const auto& b : budgets) {
    void* dn = yodel_host_denoiser_create(120.0);
    OpusEncoder* enc = createYodelEncoder(b.bps);
    int decErr = 0;
    OpusDecoder* dec = opus_decoder_create(kSampleRate, 1, &decErr);
    if (!enc || !dec || decErr != OPUS_OK) {
      std::fprintf(stderr, "Failed to initialize libopus for %s\n", b.label);
      return 2;
    }

    uint32_t sRng = 0x12345678u;
    double speechLp = 0.0;
    std::vector<unsigned char> encoded(200);
    std::vector<int16_t> decoded(kFrameSamples);
    int totalBytes = 0;
    int peakBytes = 0;
    double sumSpeechCutDb = 0.0;
    double sumOutRms = 0.0;
    int fecRecoveredCount = 0;
    int plcRecoveredCount = 0;
    const int totalFrames = 20;

    auto t0 = std::chrono::steady_clock::now();
    for (int f = 0; f < totalFrames; ++f) {
      generateSpeechPlusWindFrame(pcm, f, sRng, speechLp);
      float vad = 0.0f, cutDb = 0.0f;
      yodel_host_denoiser_process(dn, pcm.data(), kFrameSamples, &vad, &cutDb);
      if (f >= 2) {
        sumSpeechCutDb += cutDb;
        sumOutRms += computeRms(pcm);
      }

      int nBytes = opus_encode(enc, pcm.data(), kFrameSamples, encoded.data(), static_cast<opus_int32>(encoded.size()));
      if (nBytes <= 0) {
        std::fprintf(stderr, "opus_encode failed (%d) at frame %d\n", nBytes, f);
        allPass = false;
        break;
      }
      totalBytes += nBytes;
      if (nBytes > peakBytes) peakBytes = nBytes;

      // Simulate 15% packet drops (frames 5, 11, 17): recover via FEC or PLC
      int decSamples = 0;
      if (f == 5 || f == 11) {
        decSamples = opus_decode(dec, encoded.data(), nBytes, decoded.data(), kFrameSamples, 1);
        if (decSamples == kFrameSamples) fecRecoveredCount++;
      } else if (f == 17) {
        decSamples = opus_decode(dec, nullptr, 0, decoded.data(), kFrameSamples, 0);
        if (decSamples == kFrameSamples) plcRecoveredCount++;
      } else {
        decSamples = opus_decode(dec, encoded.data(), nBytes, decoded.data(), kFrameSamples, 0);
      }
      if (decSamples != kFrameSamples) {
        std::fprintf(stderr, "opus_decode returned %d != %d\n", decSamples, kFrameSamples);
        allPass = false;
      }
    }
    auto t1 = std::chrono::steady_clock::now();
    const double msPerFrame =
        std::chrono::duration<double, std::milli>(t1 - t0).count() / totalFrames;
    const double meanBytes = static_cast<double>(totalBytes) / totalFrames;
    const double meanCut = sumSpeechCutDb / (totalFrames - 2);
    const double meanOutRms = sumOutRms / (totalFrames - 2);

    const bool ok = (meanBytes <= b.maxMeanBytes) &&
                    (peakBytes <= b.maxPeakBytes) &&
                    (meanCut >= 4.0) &&
                    (meanOutRms >= 500.0) &&
                    (fecRecoveredCount == 2) &&
                    (plcRecoveredCount == 1) &&
                    (msPerFrame < 15.0);
    std::printf(
        "[%s] %s: mean=%.1f B (<= %.0f), peak=%d B (<= %d), cut=%.1f dB, rms=%.0f, FEC=%d/2, PLC=%d/1, %.2f ms/60ms-fr\n",
        ok ? "PASS" : "FAIL", b.label, meanBytes, b.maxMeanBytes, peakBytes, b.maxPeakBytes,
        meanCut, meanOutRms, fecRecoveredCount, plcRecoveredCount, msPerFrame);
    if (!ok) allPass = false;

    opus_encoder_destroy(enc);
    opus_decoder_destroy(dec);
    yodel_host_denoiser_destroy(dn);
  }

  std::printf("=== DSP Wind Stress Benchmark: %s ===\n", allPass ? "ALL PASS" : "FAILED");
  return allPass ? 0 : 1;
}
