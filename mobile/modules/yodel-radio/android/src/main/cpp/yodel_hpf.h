#pragma once

#include <cmath>

namespace yodel {

constexpr double kPi = 3.14159265358979323846;

/**
 * 2nd-order Butterworth high-pass biquad filter (default 120 Hz @ 48 kHz)
 * that strips low-frequency wind rumble before Xiph RNNoise and libopus.
 */
struct BiquadHpf {
  double b0 = 1.0, b1 = 0.0, b2 = 0.0;
  double a1 = 0.0, a2 = 0.0;
  double x1 = 0.0, x2 = 0.0;
  double y1 = 0.0, y2 = 0.0;

  void configure(double sampleRateHz, double cutoffHz) {
    const double w0 = 2.0 * kPi * cutoffHz / sampleRateHz;
    const double cosW0 = std::cos(w0);
    const double sinW0 = std::sin(w0);
    const double q = 0.7071067811865476;  // 2nd-order Butterworth
    const double alpha = sinW0 / (2.0 * q);
    const double a0 = 1.0 + alpha;

    b0 = ((1.0 + cosW0) * 0.5) / a0;
    b1 = -(1.0 + cosW0) / a0;
    b2 = b0;
    a1 = (-2.0 * cosW0) / a0;
    a2 = (1.0 - alpha) / a0;
    x1 = x2 = y1 = y2 = 0.0;
  }

  inline float process(float x) {
    const double y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    return static_cast<float>(y);
  }
};

}  // namespace yodel
