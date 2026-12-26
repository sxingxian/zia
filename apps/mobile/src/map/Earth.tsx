import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Image, PixelRatio, View } from 'react-native';
import { Canvas, type CanvasRef } from 'react-native-webgpu';
import Svg, { Circle } from 'react-native-svg';
import * as THREE from 'three/webgpu';
import { makeGlobe } from './globe';
import type { Spot } from './sky';

const AWAY = 1.95; // radii from the ground, so the whole Earth and its air fit
const ARRIVE = 2_600; // ms
const EVERY = 50; // ms between pictures once it is there: only the clouds still move

// The Earth in daylight: a still picture at once, and the live one over it when that is drawn. It turns to a place and stops there, with a mark on it.
export function Earth({ at, size, ground }: { at: Spot; size: number; ground: string }) {
  const canvas = useRef<CanvasRef>(null);
  const [failed, setFailed] = useState(false);
  const seen = useRef(new Animated.Value(0)).current;
  const mark = useRef(new Animated.Value(0)).current;
  const { lon, lat } = at;

  useEffect(() => {
    const context = canvas.current?.getContext('webgpu');
    if (!context) return setFailed(true);
    let gone = false;
    let stop = () => {};
    mark.setValue(0);
    seen.setValue(0);
    (async () => {
      const still = await AccessibilityInfo.isReduceMotionEnabled();
      const renderer = new THREE.WebGPURenderer({ canvas: context.canvas as unknown as HTMLCanvasElement, context, antialias: true });
      let globe: Awaited<ReturnType<typeof makeGlobe>> | undefined;
      stop = () => { stop = () => {}; void renderer.setAnimationLoop(null); globe?.dispose(); renderer.dispose(); };
      await renderer.init();
      renderer.setPixelRatio(PixelRatio.get());
      renderer.setSize(size, size, false);
      const made = await makeGlobe(ground);
      if (gone) { made.dispose(); return stop(); }
      globe = made;
      let began = 0, last = -EVERY, there = false, shown = false;
      const draw = (t: number) => {
        began ||= t;
        const p = still ? 1 : Math.min(1, (t - began) / ARRIVE);
        if (there && t - last < EVERY) return;
        last = t;
        const left = (1 - p) ** 3;
        made.place({ lon: lon - 70 * left, lat: lat * (1 - 0.6 * left), distance: AWAY, turn: 0 }, Date.now());
        renderer.render(made.scene, made.camera);
        context.present?.();
        if (!shown) { shown = true; Animated.timing(seen, { toValue: 1, duration: 320, useNativeDriver: true }).start(); }
        if (p === 1 && !there) {
          there = true;
          Animated.timing(mark, { toValue: 1, duration: 260, useNativeDriver: true }).start();
          if (still) void renderer.setAnimationLoop(null);
        }
      };
      void renderer.setAnimationLoop(draw);
    })().catch((e) => { console.warn('globe:', e); stop(); if (!gone) setFailed(true); });
    return () => { gone = true; stop(); };
  }, [lon, lat, size, ground, seen, mark]);

  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden' }}>
      <Image source={require('../../assets/map/globe.webp')} style={{ position: 'absolute', width: size, height: size }} />
      {!failed && <Animated.View style={{ flex: 1, opacity: seen }}><Canvas ref={canvas} style={{ flex: 1 }} /></Animated.View>}
      <Animated.View pointerEvents="none" style={{ position: 'absolute', left: size / 2 - 16, top: size / 2 - 16, opacity: mark, transform: [{ scale: mark.interpolate({ inputRange: [0, 1], outputRange: [1.6, 1] }) }] }}>
        <Svg width={32} height={32} viewBox="0 0 32 32">
          <Circle cx={16} cy={16} r={13} fill="rgba(8,20,30,0.28)" stroke="#FFFFFF" strokeWidth={2} />
          <Circle cx={16} cy={16} r={5} fill="#5EE6C8" stroke="#FFFFFF" strokeWidth={2} />
        </Svg>
      </Animated.View>
    </View>
  );
}
