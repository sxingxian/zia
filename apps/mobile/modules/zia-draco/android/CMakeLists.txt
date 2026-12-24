cmake_minimum_required(VERSION 3.22)
project(zia_draco CXX)

file(GLOB_RECURSE DRACO ../cpp/draco/*.cc)
add_library(zia_draco SHARED jni.cpp ../cpp/unpack.cpp ${DRACO})
target_compile_features(zia_draco PRIVATE cxx_std_17)
# fast even in a debug build, and without what we do not call
target_compile_options(zia_draco PRIVATE -O2 -ffunction-sections -fdata-sections -fvisibility=hidden)
target_include_directories(zia_draco PRIVATE ../cpp)
target_link_options(zia_draco PRIVATE -Wl,--gc-sections -Wl,-z,max-page-size=16384)
