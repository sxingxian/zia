Pod::Spec.new do |s|
  s.name = 'ZiaDraco'
  s.version = '1.0.0'
  s.summary = 'Unpacks Zia map tiles'
  s.author = 'Zia'
  s.homepage = 'https://zia.midnightpoetry.studio'
  s.license = 'Apache-2.0'
  s.platforms = { :ios => '16.4' }
  s.swift_version = '5.9'
  s.source = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  # here and not in ios/, because CocoaPods only looks below the podspec
  s.source_files = 'ios/*.{h,mm,swift}', 'cpp/**/*.{h,cc,cpp}'
  s.public_header_files = 'ios/ZiaUnpack.h'
  s.private_header_files = 'cpp/**/*.h'
  s.header_mappings_dir = '.'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'CLANG_CXX_LANGUAGE_STANDARD' => 'c++17',
    'HEADER_SEARCH_PATHS' => '"$(PODS_TARGET_SRCROOT)/cpp"',
    'GCC_OPTIMIZATION_LEVEL' => '2'
  }
end
