import { useEffect, useRef, useState } from 'react';
import { PanResponder, Platform, Pressable, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Canvas, type CanvasRef } from 'react-native-webgpu';
import { useTheme } from '../theme';
import { Body, Button, Label, Title } from '../ui';
import { startMap, type MapScene, type Reading, type Result } from './scene';

const CITIES = [
  { name: 'Tokyo', asset: require('../../assets/map-trial/tokyo.bin') as number },
  { name: 'Singapore', asset: require('../../assets/map-trial/sg.bin') as number },
];
const PASS = 50; // frames a second, from the plan

export default function Trial() {
  const { c, fonts, radius } = useTheme();
  const inset = useSafeAreaInsets();
  const canvas = useRef<CanvasRef>(null);
  const map = useRef<MapScene | null>(null);
  const [city, setCity] = useState(0);
  const [shadows, setShadows] = useState(true);
  const [status, setStatus] = useState<string | null>('Starting the 3D map…');
  const [reading, setReading] = useState<Reading | null>(null);
  const [size, setSize] = useState('');
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  async function show(i: number) {
    setCity(i);
    setResult(null);
    setStatus(`Loading ${CITIES[i]!.name}…`);
    try {
      const began = performance.now();
      const loaded = await map.current?.show(CITIES[i]!.asset);
      if (!loaded) return;
      setSize(`${Math.round(loaded.triangles / 1000)}k triangles, ${loaded.trees.toLocaleString()} trees, opened in ${Math.round(performance.now() - began)} ms`);
      setStatus(null);
    } catch (e) {
      setStatus(`The map could not open: ${e instanceof Error ? e.message : e}`);
    }
  }

  useEffect(() => {
    let gone = false;
    const context = canvas.current?.getContext('webgpu');
    if (!context) { setStatus('This phone has no WebGPU, so the map cannot draw.'); return; }
    startMap(context, setReading).then(
      (m) => {
        if (gone) return m.stop();
        map.current = m;
        m.shadows(true);
        void show(0);
      },
      (e: unknown) => setStatus(`The 3D map could not start: ${e instanceof Error ? e.message : e}`),
    );
    return () => { gone = true; map.current?.stop(); map.current = null; };
  }, []);

  async function test(seconds: number) {
    setResult(null);
    setTesting(true);
    const r = await map.current?.test(seconds);
    setTesting(false);
    if (r) setResult(r);
  }

  const [touch] = useState(() => gestures(() => map.current));
  const card = { backgroundColor: c.card, borderColor: c.line, borderRadius: radius.md };
  const model = Platform.OS === 'android' ? `${Platform.constants.Manufacturer} ${Platform.constants.Model}, Android ${Platform.constants.Release}` : Platform.OS;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Canvas ref={canvas} style={StyleSheet.absoluteFill} />
      <View style={StyleSheet.absoluteFill} {...touch.panHandlers} accessibilityLabel="3D map. One finger moves, two fingers zoom and turn." />
      <View pointerEvents="box-none" style={[s.top, { paddingTop: inset.top + 12 }]}>
        <View style={[s.card, card]}>
          <View style={s.row}>
            <Text accessibilityLabel="Frames a second" style={{ color: c.ink, fontFamily: fonts.heavy, fontSize: 28, fontVariant: ['tabular-nums'] }}>
              {reading ? Math.round(reading.fps) : '–'}<Text style={{ fontSize: 14, fontFamily: fonts.semibold, color: c.mute }}> fps</Text>
            </Text>
            <Chip title="Close" onPress={() => router.replace('/')} />
          </View>
          <Text style={{ color: c.mute, fontFamily: fonts.medium, fontSize: 13 }}>
            {status ?? `${size}${reading ? `, ${reading.draws} draws` : ''}`}
          </Text>
        </View>
      </View>
      <View pointerEvents="box-none" style={[s.bottom, { paddingBottom: inset.bottom + 16 }]}>
        {result && (
          <View style={[s.card, card]}>
            <Label>{CITIES[city]!.name}, {result.seconds} second test</Label>
            <Title>{Math.round(result.fps)} fps, {result.fps >= PASS ? 'pass' : 'too slow'}</Title>
            <Body mute>Slowest 1% of frames took {Math.round(result.slow)} ms. Shadows {shadows ? 'on' : 'off'}. {model}.</Body>
          </View>
        )}
        <View style={[s.card, card]}>
          <View style={s.row}>
            {CITIES.map((x, i) => <Chip key={x.name} title={x.name} on={i === city} disabled={testing} onPress={() => void show(i)} />)}
            <Chip title="Shadows" on={shadows} disabled={testing} onPress={() => { map.current?.shadows(!shadows); setShadows(!shadows); }} />
          </View>
          <Button title={testing ? 'Testing, hands off…' : 'Run the 30 second test'} disabled={testing || !!status} onPress={() => void test(30)} />
          <Button ghost title="Run it for 10 minutes" disabled={testing || !!status} onPress={() => void test(600)} />
        </View>
      </View>
    </View>
  );
}

function Chip({ title, on, disabled, onPress }: { title: string; on?: boolean; disabled?: boolean; onPress: () => void }) {
  const { c, fonts, radius } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: !!on, disabled: !!disabled }} disabled={disabled} onPress={onPress}
      style={{ minHeight: 44, paddingHorizontal: 16, justifyContent: 'center', borderRadius: radius.pill, borderWidth: 1, borderColor: on ? c.accent : c.line, backgroundColor: on ? c.accent : 'transparent', opacity: disabled ? 0.55 : 1 }}>
      <Text style={{ color: on ? c.accentInk : c.ink, fontFamily: fonts.semibold, fontSize: 14 }}>{title}</Text>
    </Pressable>
  );
}

// One finger pans, two fingers zoom and turn, as in the approved web demo.
function gestures(map: () => MapScene | null) {
  let count = 0, x = 0, y = 0, span = 0, angle = 0;
  const read = (e: GestureResponderEvent) => {
    const [a, b] = e.nativeEvent.touches;
    if (!a) return { n: 0, x: 0, y: 0, span: 0, angle: 0 };
    if (!b) return { n: 1, x: a.pageX, y: a.pageY, span: 0, angle: 0 };
    const [dx, dy] = [b.pageX - a.pageX, b.pageY - a.pageY];
    return { n: 2, x: (a.pageX + b.pageX) / 2, y: (a.pageY + b.pageY) / 2, span: Math.hypot(dx, dy), angle: Math.atan2(dy, dx) };
  };
  const move = (e: GestureResponderEvent) => {
    const t = read(e);
    // a finger was added or lifted: start again from here, so the map never jumps
    if (t.n && t.n === count) {
      map()?.pan(t.x - x, t.y - y);
      if (t.n === 2) {
        map()?.zoom(t.span / span);
        map()?.twist(Math.atan2(Math.sin(t.angle - angle), Math.cos(t.angle - angle)));
      }
    }
    count = t.n; x = t.x; y = t.y; span = t.span || 1; angle = t.angle;
  };
  return PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: (e) => { count = 0; move(e); },
    onPanResponderMove: move,
    onPanResponderTerminationRequest: () => false,
  });
}

const s = StyleSheet.create({
  top: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 16 },
  bottom: { position: 'absolute', bottom: 0, left: 0, right: 0, paddingHorizontal: 16, gap: 12 },
  card: { borderWidth: 1, padding: 16, gap: 12, maxWidth: 480, width: '100%', alignSelf: 'center' },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
});
