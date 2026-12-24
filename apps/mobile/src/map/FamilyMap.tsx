import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { Canvas, type CanvasRef } from 'react-native-webgpu';
import { byCode, countryAt, type Listed } from '../maps/countries';
import { maps, useMaps } from '../maps/maps';
import { spot, type Manifest } from '../maps/pack';
import { useTheme } from '../theme';
import { TRIAL } from '../trial';
import { Row, TextButton } from '../ui';
import { Arriving, Below, Opening, Sheet } from './Sheets';
import { gestures } from './gestures';
import { startScene, type Scene, type Seen } from './scene';
import type { Spot } from './sky';
import { unpack } from './unpack';

const SETTLE = 700; // ms the view has to rest before anything downloads
const AWAY = 1_500; // metres to move on before asking again after "Stop"

export default function FamilyMap() {
  const s = useMaps();
  const { c, fonts, radius } = useTheme();
  const inset = useSafeAreaInsets();
  const canvas = useRef<CanvasRef>(null);
  const area = useRef<ComponentRef<typeof View>>(null);
  const size = useRef({ width: 1, height: 1 });
  const live = useRef<Scene | null>(null);
  const [scene, setScene] = useState<Scene | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [cc, setCc] = useState(s.home!);
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [view, setView] = useState<Seen | null>(null);
  const [stopped, setStopped] = useState<{ x: number; y: number } | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [fps, setFps] = useState(0);
  const [under, setUnder] = useState<Listed | null>(null); // the country in the middle of the globe
  const [space, setSpace] = useState(false);
  const [dark, setDark] = useState(false);
  const [veil] = useState(() => new Animated.Value(0)); // covers the change between map and globe
  const busy = useRef(false);
  const middle = useRef<Spot>({ lon: 0, lat: 0 });
  const landing = useRef<Spot | null>(null); // where to come down once the country's map is open
  const country = s.countries[cc];
  const many = Object.keys(s.countries).length;
  const shas = Object.entries(s.blocks).filter(([, b]) => b.cc === cc).map(([sha]) => sha);

  useEffect(() => {
    let gone = false;
    let wait: ReturnType<typeof setTimeout>;
    const context = canvas.current?.getContext('webgpu');
    if (!context) return setFailed('This phone can’t draw the 3D map. Everything else in Zia works.');
    const began = startScene(context, {
      read: (a) => maps.read(a.sha256),
      unpack,
      onView: (v) => { clearTimeout(wait); wait = setTimeout(() => setView(v), SETTLE); },
      onLeave: () => void leave(),
      onLand: () => landRef.current(),
      onDark: setDark,
      onGlobe: (at) => { middle.current = at; setUnder(countryAt(at)); },
      onSpeed: TRIAL ? setFps : undefined,
    });
    began.then(
      (m) => { if (gone) m.stop(); else { live.current = m; setScene(m); } },
      (e) => { console.warn('map:', e); if (!gone) setFailed('The 3D map couldn’t start on this phone. Everything else in Zia works.'); },
    );
    return () => { gone = true; clearTimeout(wait); live.current?.stop(); live.current = null; };
  }, []);

  useEffect(() => {
    let gone = false;
    maps.manifest(cc).then((m) => { if (!gone) setManifest(m); }, (e) => { console.warn('map:', e); if (!gone) setFailed('This map couldn’t be opened. Remove it and download it again.'); });
    return () => { gone = true; };
  }, [cc, country?.version]);

  // where each town of this country is on the map, to name what is in the middle
  const towns = useMemo(() => {
    if (!manifest) return [];
    return [...(country?.places ?? []), ...(byCode.get(manifest.country)?.towns ?? [])].map((t) => ({ name: t.name, at: spot(manifest, t) }));
  }, [manifest]);

  useEffect(() => {
    const home = country?.places[0];
    if (!scene || !manifest || manifest.country !== cc || !home) return;
    setView(null);
    setStopped(null);
    scene.open(manifest, ...spot(manifest, landing.current ?? home), shas, !!landing.current);
    if (landing.current) arrive();
  }, [scene, manifest]);

  useEffect(() => scene?.have(shas), [scene, shas.length, s.got]);

  // Rested somewhere new: fetch what is missing there, and note what was looked at
  useEffect(() => {
    if (!view || manifest?.country !== cc) return;
    void maps.seen(cc, view.seen);
    if (stopped && Math.hypot(stopped.x - view.x, stopped.y - view.y) < AWAY) return;
    setStopped(null);
    if (view.missing.length) void maps.look(cc, view.missing);
  }, [view]);

  // A mouse has no second finger: the wheel zooms, and the right button (or Shift) turns
  useEffect(() => {
    if (Platform.OS !== 'web' || !scene) return;
    const el = area.current as unknown as HTMLElement;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      scene.pinch(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), 0, e.clientX - size.current.width / 2, e.clientY - size.current.height / 2);
    };
    const turn = (e: PointerEvent) => { if (e.buttons === 2 || (e.buttons === 1 && e.shiftKey && e.pointerType === 'mouse')) scene.pinch(1, e.movementX / 200); };
    const menu = (e: Event) => e.preventDefault();
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('pointermove', turn);
    el.addEventListener('contextmenu', menu);
    return () => { el.removeEventListener('wheel', wheel); el.removeEventListener('pointermove', turn); el.removeEventListener('contextmenu', menu); };
  }, [scene]);

  useEffect(() => scene?.pins(Object.entries(s.countries).flatMap(([code, k]) => (k.places[0] ? [{ ...k.places[0], home: code === s.home }] : []))), [scene, many, s.home]);

  const fade = (toValue: number, duration: number) => new Promise<void>((done) => Animated.timing(veil, { toValue, duration, useNativeDriver: Platform.OS !== 'web' }).start(() => done()));
  async function leave() {
    if (busy.current) return;
    busy.current = true;
    try {
      await fade(1, 260);
      await live.current?.toSpace();
      setSpace(true);
    } catch (e) { console.warn('map: no globe', e); }
    await fade(0, 520);
    busy.current = false;
  }
  function arrive() {
    landing.current = null;
    setSpace(false);
    void fade(0, 520).then(() => { busy.current = false; });
  }
  // Come down in a country that is on this phone. Zooming in lands on the spot itself, the button at its first place.
  async function land(code: string | undefined, at: Spot) {
    const m = code && s.countries[code]?.version ? await maps.manifest(code) : null;
    if (!m || busy.current) return;
    busy.current = true;
    await fade(1, 220);
    landing.current = at;
    if (m === manifest) { live.current?.land(...spot(m, at)); arrive(); } else { setCc(m.country); setManifest(m); }
  }
  const landRef = useRef(() => {});
  landRef.current = () => void land(under?.code, middle.current);

  const [touch] = useState(() => gestures(() => live.current, () => size.current));
  const place = useMemo(() => {
    if (!view || view.distance > 25_000) return undefined;
    let best: { name: string; d: number } | undefined;
    for (const t of towns) {
      const d = Math.hypot(t.at[0] - view.x, t.at[1] - view.y);
      if (!best || d < best.d) best = { name: t.name, d };
    }
    return best && best.d < 30_000 ? best.name : undefined;
  }, [view, towns]);

  const card = { backgroundColor: c.card, borderColor: c.line, borderRadius: radius.md };
  const home = country?.places[0];

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }} onLayout={(e) => { size.current = e.nativeEvent.layout; requestAnimationFrame(() => live.current?.resize()); }}>
      <StatusBar style={failed || !manifest ? 'auto' : space || dark ? 'light' : 'dark'} />
      <Canvas ref={canvas} style={StyleSheet.absoluteFill} />
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: veil, backgroundColor: '#0B1220' }]} />
      <View ref={area} style={[StyleSheet.absoluteFill, Platform.OS === 'web' && ({ touchAction: 'none', cursor: 'grab' } as object)]} {...touch.panHandlers}
        accessible accessibilityLabel={`3D map of ${place ?? country?.name}. One finger moves, two fingers zoom and turn. There are buttons for the same.`} />

      <View pointerEvents="box-none" style={[s1.top, { paddingTop: inset.top + 12 }]}>
        <View style={[s1.bar, card]}>
          <Icon label="Back" path="M15 5l-7 7 7 7" onPress={() => router.replace('/home')} />
          <View style={{ flex: 1 }}>
            <Text accessibilityRole="header" numberOfLines={1} style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 16 }}>{space ? 'Earth' : place ?? country?.name}</Text>
            {(space || !!place || !!fps) && <Text numberOfLines={1} style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13 }}>{[space ? 'As it is right now' : place && country?.name, fps && `${Math.round(fps)} frames a second`].filter(Boolean).join(', ')}</Text>}
          </View>
          {many > 1 && <TextButton title={choosing ? 'Close' : 'Countries'} onPress={() => setChoosing(!choosing)} />}
        </View>
        {choosing && Object.entries(s.countries).map(([code, k]) => (
          <View key={code} style={s1.wide}>
            <Row title={k.name} note={code === s.home ? 'Home' : k.places[0]?.name} end={code === cc ? <Text style={{ color: c.accentText, fontFamily: fonts.bold, fontSize: 13 }}>Open</Text> : undefined}
              onPress={() => { setChoosing(false); if (space) void land(code, k.places[0]!); else if (code !== cc) { setManifest(null); setCc(code); } }} />
          </View>
        ))}
      </View>

      <View pointerEvents="box-none" style={[s1.bottom, { paddingBottom: inset.bottom + 12 }]}>
        {!failed && manifest && (
          <View style={[s1.tools, card]}>
            <Icon label="Zoom in" path="M12 5v14M5 12h14" onPress={() => scene?.zoom(1.8)} />
            <Icon label="Zoom out" path="M5 12h14" onPress={() => scene?.zoom(1 / 1.8)} />
            <Icon label="Face north" path="M12 4l5 15-5-3.5L7 19z" onPress={() => scene?.north()} />
            <Icon label={`Go to ${home?.name}`} path="M4 11.5L12 5l8 6.5M6.5 10v9h11v-9" onPress={() => { if (home && space) scene?.turnTo(home); else if (home) { const [x, y] = spot(manifest, home); scene?.fly({ x, y, distance: 900 }); } }} />
          </View>
        )}
        {failed ? <Sheet title="No 3D map" note={failed} />
          : !manifest ? <Opening name={country?.name} />
          : space ? <Below country={under} onOpen={(code) => void land(code, s.countries[code]!.places[0]!)} />
          : <Arriving place={place ?? country?.name ?? ''} onStop={() => { if (view) setStopped({ x: view.x, y: view.y }); void maps.stopLooking(); }} />}
        <Text style={[s1.credit, { fontFamily: fonts.medium }]}>{space ? 'Earth pictures: NASA' : '© OpenStreetMap contributors'}</Text>
      </View>
    </View>
  );
}

function Icon({ label, path, onPress }: { label: string; path: string; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => ({ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.5 : 1 })}>
      <Svg width={24} height={24} viewBox="0 0 24 24"><Path d={path} stroke={c.ink} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg>
    </Pressable>
  );
}

const s1 = StyleSheet.create({
  top: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 16, gap: 8 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 60, paddingLeft: 6, paddingRight: 18, borderWidth: 1, maxWidth: 480, width: '100%', alignSelf: 'center' },
  wide: { maxWidth: 480, width: '100%', alignSelf: 'center' },
  bottom: { position: 'absolute', bottom: 0, left: 0, right: 0, paddingHorizontal: 16, gap: 10 },
  tools: { borderWidth: 1, alignSelf: 'flex-end', padding: 2 },
  // on the map itself, so it needs its own ground to be read on
  credit: { alignSelf: 'flex-start', fontSize: 11, color: '#FFFFFF', backgroundColor: 'rgba(12,13,22,0.55)', borderRadius: 8, overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 3 },
});
