const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const three = path.dirname(require.resolve('three')); // the build folder
const webgpuBuild = { three: 'three.webgpu.js', 'three/webgpu': 'three.webgpu.js', 'three/tsl': 'three.tsl.js' };

config.resolver.assetExts.push('bin');
// One copy of three.js, always its WebGPU build: the WebGL build cannot run on react-native-webgpu.
const next = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, name, platform) =>
  webgpuBuild[name]
    ? { type: 'sourceFile', filePath: path.join(three, webgpuBuild[name]) }
    : (next ?? context.resolveRequest)(context, name, platform);

module.exports = config;
