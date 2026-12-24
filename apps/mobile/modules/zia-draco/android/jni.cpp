#include <jni.h>

#include <exception>

#include "unpack.h"

extern "C" JNIEXPORT jbyteArray JNICALL Java_studio_midnightpoetry_draco_ZiaDracoModule_unpack(
    JNIEnv *env, jobject, jbyteArray bin, jintArray numbers, jdouble cx, jdouble cz) {
  const jsize size = env->GetArrayLength(bin), n = env->GetArrayLength(numbers);
  std::vector<uint8_t> out;
  try {
    std::vector<uint8_t> in(size);
    std::vector<zia::Spec> specs(n / 5);
    env->GetByteArrayRegion(bin, 0, size, reinterpret_cast<jbyte *>(in.data()));
    env->GetIntArrayRegion(numbers, 0, jsize(specs.size() * 5), reinterpret_cast<jint *>(specs.data()));
    out = zia::unpack(in.data(), in.size(), specs, cx, cz);
  } catch (const std::exception &) {
    out.clear(); // out of memory: JavaScript sees an empty tile and says so
  }
  jbyteArray result = env->NewByteArray(jsize(out.size()));
  if (result) env->SetByteArrayRegion(result, 0, jsize(out.size()), reinterpret_cast<const jbyte *>(out.data()));
  return result;
}
