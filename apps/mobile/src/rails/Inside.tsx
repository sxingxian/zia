// A station to look into: the model that turns, or on a phone without 3D only its background. What is on each level is said
// by the page around it, so nothing is lost there.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, ActivityIndicator, Animated, Platform, StyleSheet, View, type ViewInstance } from 'react-native';
import { Canvas, type CanvasRef } from 'react-native-webgpu';
import { gestures } from '../map/gestures';
import { useTheme } from '../theme';
import type { Due } from './arrive';
import type { Level, Side } from './levels';
import type { Stage } from './stage';

export function Inside({ name, levels, on, room, due, onPick, onFail, children }: { name: string; levels: Level[]; on: number; room: { top: number; bottom: number; right: number }; due: (s: Side) => Due; onPick: (level: number) => void; onFail: () => void; children?: ReactNode }) {
  const { c, scheme } = useTheme();
  const canvas = useRef<CanvasRef>(null), stage = useRef<Stage | null>(null), box = useRef<ViewInstance>(null);
  const [size, setSize] = useState({ width: 0, height: 0 }), sized = useRef(size), seen = useRef(new Animated.Value(0)).current;
  const now = useRef({ due, onPick, onFail, on, room }); // the latest, for a picture that goes on by itself
  now.current = { due, onPick, onFail, on, room };
  sized.current = size;
  const [touch] = useState(() => gestures(() => stage.current, () => sized.current, (x, y) => box.current?.measureInWindow((x0, y0) => stage.current?.tap(x - x0, y - y0)), () => undefined, () => false, () => undefined));
  const laid = size.width > 0, [ready, setReady] = useState(false);
  useEffect(() => {
    if (!laid) return;
    const screen = canvas.current?.getContext('webgpu');
    if (!screen) return onFail();
    let gone = false, mine: Stage | null = null;
    seen.setValue(0); setReady(false);
    (async () => {
      const [{ startStage }, still] = await Promise.all([import('./stage'), AccessibilityInfo.isReduceMotionEnabled()]);
      if (gone) return;
      const made = await startStage(screen, { name, levels, ground: c.bg, dark: scheme === 'dark', still, due: (s) => now.current.due(s), onTap: (i) => now.current.onPick(i),
        onDrawn: () => { if (!gone) setReady(true); } });
      if (gone) return made.dispose();
      stage.current = mine = made;
      if (now.current.on >= 0) made.go(now.current.on);
      made.resize(sized.current, now.current.room);
    })().catch((e) => { console.warn('station:', e); if (!gone) now.current.onFail(); });
    return () => { gone = true; mine?.dispose(); if (stage.current === mine) stage.current = null; };
  }, [laid, name, levels, scheme]);
  useEffect(() => { if (ready) Animated.timing(seen, { toValue: 1, duration: 320, useNativeDriver: Platform.OS !== 'web' }).start(); }, [ready]); // only now: drawing the screen anew stops it
  useEffect(() => { if (laid) stage.current?.resize(size, room); }, [size, room.top, room.bottom, room.right]);
  useEffect(() => stage.current?.go(on), [on]);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = box.current as unknown as HTMLElement, wheel = (e: WheelEvent) => { e.preventDefault(); stage.current?.pinch(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))); };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);
  return (
    <View style={{ flex: 1 }} onLayout={(e) => { const { width, height } = e.nativeEvent.layout; if (width) setSize({ width, height }); }}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: seen }]}><Canvas ref={canvas} style={StyleSheet.absoluteFill} /></Animated.View>
      {!ready && <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', paddingBottom: room.bottom, paddingTop: room.top }]}><ActivityIndicator accessibilityLabel="Building the station" color={c.accent} size="large" /></View>}
      <View ref={box} style={[StyleSheet.absoluteFill, Platform.OS === 'web' && ({ touchAction: 'none', cursor: 'grab' } as object)]} accessible={false} {...touch.panHandlers} />
      {children}
    </View>
  );
}
