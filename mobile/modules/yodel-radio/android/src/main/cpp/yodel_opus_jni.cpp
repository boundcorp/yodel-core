#include <jni.h>
#include <opus.h>
#include <cstdint>
#include <vector>

extern "C" {

JNIEXPORT jstring JNICALL
Java_net_boundcorp_yodel_radio_audio_NativeOpus_nativeGetVersion(
    JNIEnv* env,
    jobject /* thiz */) {
  return env->NewStringUTF(opus_get_version_string());
}

JNIEXPORT jlong JNICALL
Java_net_boundcorp_yodel_radio_audio_NativeOpus_nativeCreateEncoder(
    JNIEnv* env,
    jobject /* thiz */,
    jint sampleRate,
    jint channels,
    jint bitrateBps,
    jint packetLossPerc,
    jboolean enableFec,
    jboolean enableDtx) {
  int error = 0;
  OpusEncoder* enc = opus_encoder_create(sampleRate, channels, OPUS_APPLICATION_VOIP, &error);
  if (error != OPUS_OK || enc == nullptr) {
    return 0;
  }
  opus_encoder_ctl(enc, OPUS_SET_BITRATE(bitrateBps));
  opus_encoder_ctl(enc, OPUS_SET_SIGNAL(OPUS_SIGNAL_VOICE));
  opus_encoder_ctl(enc, OPUS_SET_VBR(1));
  opus_encoder_ctl(enc, OPUS_SET_VBR_CONSTRAINT(1));
  opus_encoder_ctl(enc, OPUS_SET_COMPLEXITY(5));
  opus_encoder_ctl(enc, OPUS_SET_INBAND_FEC(enableFec ? 1 : 0));
  opus_encoder_ctl(enc, OPUS_SET_PACKET_LOSS_PERC(packetLossPerc));
  opus_encoder_ctl(enc, OPUS_SET_DTX(enableDtx ? 1 : 0));
  return reinterpret_cast<jlong>(enc);
}

JNIEXPORT jint JNICALL
Java_net_boundcorp_yodel_radio_audio_NativeOpus_nativeSetBitrate(
    JNIEnv* /* env */,
    jobject /* thiz */,
    jlong handle,
    jint bitrateBps) {
  if (handle == 0) return OPUS_BAD_ARG;
  auto* enc = reinterpret_cast<OpusEncoder*>(handle);
  return opus_encoder_ctl(enc, OPUS_SET_BITRATE(bitrateBps));
}

JNIEXPORT jbyteArray JNICALL
Java_net_boundcorp_yodel_radio_audio_NativeOpus_nativeEncode(
    JNIEnv* env,
    jobject /* thiz */,
    jlong handle,
    jshortArray pcmArray,
    jint frameSize,
    jint maxOutBytes) {
  if (handle == 0 || pcmArray == nullptr || maxOutBytes <= 0) {
    return env->NewByteArray(0);
  }
  auto* enc = reinterpret_cast<OpusEncoder*>(handle);
  jshort* pcm = env->GetShortArrayElements(pcmArray, nullptr);
  if (pcm == nullptr) return env->NewByteArray(0);

  std::vector<unsigned char> out(static_cast<size_t>(maxOutBytes));
  int encodedLen = opus_encode(enc, pcm, frameSize, out.data(), maxOutBytes);
  env->ReleaseShortArrayElements(pcmArray, pcm, JNI_ABORT);

  if (encodedLen <= 0) {
    return env->NewByteArray(0);
  }
  jbyteArray result = env->NewByteArray(encodedLen);
  env->SetByteArrayRegion(result, 0, encodedLen, reinterpret_cast<const jbyte*>(out.data()));
  return result;
}

JNIEXPORT void JNICALL
Java_net_boundcorp_yodel_radio_audio_NativeOpus_nativeDestroyEncoder(
    JNIEnv* /* env */,
    jobject /* thiz */,
    jlong handle) {
  if (handle != 0) {
    opus_encoder_destroy(reinterpret_cast<OpusEncoder*>(handle));
  }
}

JNIEXPORT jlong JNICALL
Java_net_boundcorp_yodel_radio_audio_NativeOpus_nativeCreateDecoder(
    JNIEnv* /* env */,
    jobject /* thiz */,
    jint sampleRate,
    jint channels) {
  int error = 0;
  OpusDecoder* dec = opus_decoder_create(sampleRate, channels, &error);
  if (error != OPUS_OK || dec == nullptr) {
    return 0;
  }
  return reinterpret_cast<jlong>(dec);
}

JNIEXPORT jshortArray JNICALL
Java_net_boundcorp_yodel_radio_audio_NativeOpus_nativeDecode(
    JNIEnv* env,
    jobject /* thiz */,
    jlong handle,
    jbyteArray packetArray,
    jint frameSize,
    jboolean decodeFec) {
  if (handle == 0 || frameSize <= 0) {
    return env->NewShortArray(0);
  }
  auto* dec = reinterpret_cast<OpusDecoder*>(handle);

  std::vector<opus_int16> pcmOut(static_cast<size_t>(frameSize));
  int decodedSamples = 0;

  if (packetArray == nullptr) {
    // Packet Loss Concealment (PLC)
    decodedSamples = opus_decode(dec, nullptr, 0, pcmOut.data(), frameSize, 0);
  } else {
    jsize len = env->GetArrayLength(packetArray);
    jbyte* bytes = env->GetByteArrayElements(packetArray, nullptr);
    if (bytes == nullptr) return env->NewShortArray(0);
    decodedSamples = opus_decode(
        dec,
        reinterpret_cast<const unsigned char*>(bytes),
        len,
        pcmOut.data(),
        frameSize,
        decodeFec ? 1 : 0);
    env->ReleaseByteArrayElements(packetArray, bytes, JNI_ABORT);
  }

  if (decodedSamples <= 0) {
    return env->NewShortArray(0);
  }
  jshortArray result = env->NewShortArray(decodedSamples);
  env->SetShortArrayRegion(result, 0, decodedSamples, pcmOut.data());
  return result;
}

JNIEXPORT void JNICALL
Java_net_boundcorp_yodel_radio_audio_NativeOpus_nativeDestroyDecoder(
    JNIEnv* /* env */,
    jobject /* thiz */,
    jlong handle) {
  if (handle != 0) {
    opus_decoder_destroy(reinterpret_cast<OpusDecoder*>(handle));
  }
}

}  // extern "C"
