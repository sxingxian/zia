import { useEffect, useRef, useState } from 'react';
import { AppState, Image, Linking, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { VIDEO } from '@zia/shared';
import { useFamily } from '../../../src/family/store';
import { Glass, NIGHT } from '../../../src/moments/Glass';
import { P } from '../../../src/paths';
import { Ic } from '../../../src/sos/parts';
import { SosButton } from '../../../src/sos/SosButton';
import { useAlarms } from '../../../src/sos/store';
import { mayChat } from '../../../src/things/chat';
import { useChat } from '../../../src/things/store';
import { useTheme } from '../../../src/theme';
import { Button } from '../../../src/ui';
import { length } from '../../../src/videos/cut';
import { Ring } from '../../../src/videos/Film';
import { LensView, useMayFilm, type Lens } from '../../../src/videos/Lens';
import { film } from '../../../src/videos/native';
import { Player } from '../../../src/videos/Player';
import { send, take, type Reel } from '../../../src/videos/store';

const LEAST = 1_000; // shorter than that was a slip of the finger
const hole = (s: number) => `M0 0H${s}V${s}H0ZM${s / 2} 0A${s / 2} ${s / 2} 0 1 0 ${s / 2} ${s}A${s / 2} ${s / 2} 0 1 0 ${s / 2} 0Z`;

// A round note: up to a minute, looked at before it goes
export default function RoundNote() {
  const { c, fonts } = useTheme();
  const { space: id, re } = useLocalSearchParams<{ space: string; re?: string }>();
  const f = useFamily(), all = useChat(id), space = f.spaces.find((s) => s.id === id), inset = useSafeAreaInsets(), { width, height } = useWindowDimensions();
  const { may, ask } = useMayFilm(), lens = useRef<Lens>(null), begun = useRef(0), drop = useRef(false);
  const [front, setFront] = useState(true), [ready, setReady] = useState(false), [is, setIs] = useState<'idle' | 'on' | 'reading' | 'made'>('idle'), [ms, setMs] = useState(0), [made, setMade] = useState<Reel | null>(null), [playing, setPlaying] = useState(false), [error, setError] = useState<string | null>(null), [no, setNo] = useState(false);
  const alarm = useAlarms().some((a) => a.sos.ended === null);
  useEffect(() => { if (may === false) void ask().then((ok) => setNo(!ok), () => setNo(true)); }, [may === false]);
  useEffect(() => { if (is !== 'on') return; const t = setInterval(() => setMs(Math.min(VIDEO.note.ms, Date.now() - begun.current)), 100); return () => clearInterval(t); }, [is]);
  useEffect(() => { if (alarm) lens.current?.stop(); }, [alarm]);
  useEffect(() => { const s = AppState.addEventListener('change', (a) => { if (a === 'background') lens.current?.stop(); }); return () => s.remove(); }, []);
  useEffect(() => () => { drop.current = true; }, []);
  if (!f.ready) return null;
  if (!space || !mayChat(space.role, all, f.me)) return <Redirect href="/chat" />;
  const leave = () => { if (made) film.drop(made.uri); if (router.canGoBack()) router.back(); else router.dismissTo('/chat'); };
  const size = Math.floor(Math.min(width - 56, 340, height - inset.top - inset.bottom - 330)), circle = Math.max(160, size), inner = circle - 20;
  async function record() {
    setError(null); setMs(0); begun.current = Date.now(); setIs('on');
    try {
      const uri = await lens.current!.record(), took = Date.now() - begun.current;
      if (uri && (drop.current || took < LEAST)) { film.drop(uri); if (!drop.current) { setIs('idle'); setMs(0); } return; }
      if (!uri || drop.current) return setIs('idle');
      setIs('reading');
      const r = await take(space!.id, uri);
      setMade(r); setMs(Math.min(VIDEO.note.ms, r.seen.ms)); setIs('made');
    } catch { setIs('idle'); setMs(0); setError('That did not work. Please try again.'); }
  }
  const again = () => { if (made) film.drop(made.uri); setMade(null); setPlaying(false); setReady(false); setMs(0); setIs('idle'); };
  async function go() {
    if (!made) return;
    setPlaying(false); setIs('reading');
    try { await send(made, { from: 0, until: Math.min(VIDEO.note.ms, made.seen.ms) }, true, '', re || undefined); if (router.canGoBack()) router.back(); else router.dismissTo('/chat'); } catch { setIs('made'); setError('That did not work. Please try again.'); }
  }
  const words = { color: '#FFFFFF', fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, textAlign: 'center' } as const, big = { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center' } as const;
  return (
    <View style={{ flex: 1, backgroundColor: NIGHT }}>
      <StatusBar style="light" />
      <View style={{ paddingTop: inset.top + 12, paddingHorizontal: 20, paddingBottom: 10, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Glass path={P.close} label="Do not send it" onPress={leave} />
        <Text accessibilityRole="header" numberOfLines={1} style={{ flex: 1, color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 18, lineHeight: 24 }}>To {space.name}</Text>
        <SosButton head={48} />
      </View>
      {no && !may ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 18 }}>
          <Text style={words}>Zia needs the camera and the microphone for this, only while you record.</Text>
          <Button title="Open settings" onPress={() => void Linking.openSettings()} />
        </View>
      ) : <>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18 }}>
          <View style={{ width: circle, height: circle, alignItems: 'center', justifyContent: 'center' }}>
            <Ring size={circle} done={ms / VIDEO.note.ms} color={c.accent} back="rgba(255,255,255,0.18)" width={5} />
            <View style={{ width: inner, height: inner, borderRadius: inner / 2, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.08)' }}>
              {made ? <Pressable accessibilityRole="button" accessibilityLabel={playing ? 'Stop' : 'Play'} onPress={() => setPlaying(!playing)} style={{ flex: 1 }}>
                <View pointerEvents="none" style={{ flex: 1 }}>{playing ? <Player uri={made.uri} bare onEnd={() => setPlaying(false)} /> : <Still uri={made.uri} size={inner} />}</View>
              </Pressable> : may ? <LensView ref={lens} front={front} onReady={() => setReady(true)} /> : null}
              {!made && <Svg pointerEvents="none" width={inner} height={inner} style={{ position: 'absolute' }}><Path d={hole(inner)} fill={NIGHT} fillRule="evenodd" /></Svg>}
            </View>
          </View>
          <View style={{ gap: 2 }}>
            <Text style={{ ...words, fontFamily: fonts.heavy, fontSize: 24, lineHeight: 31, fontVariant: ['tabular-nums'] }}>{ms ? length(ms) : '0:00'}</Text>
            <Text accessibilityRole={error ? 'alert' : undefined} style={{ ...words, color: error ? '#FFB4A8' : 'rgba(255,255,255,0.78)' }}>{error ?? (is === 'reading' ? 'One moment' : made ? 'Look, then send' : 'Up to a minute')}</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 28, paddingBottom: Math.max(inset.bottom, 12) + 24, paddingTop: 12 }}>
          {made ? <Glass path={P.bin} label="Record it again" onPress={again} /> : <View style={{ width: 48 }} />}
          {made ? <Pressable accessibilityRole="button" accessibilityLabel="Send" disabled={is !== 'made'} onPress={() => void go()} style={({ pressed }) => ({ ...big, backgroundColor: c.accent, opacity: is !== 'made' ? 0.5 : pressed ? 0.7 : 1 })}><Ic path={P.up} color={c.accentInk} size={30} width={2.4} /></Pressable>
            : <Pressable accessibilityRole="button" accessibilityLabel={is === 'on' ? 'Stop' : 'Record'} disabled={!ready || is === 'reading'} onPress={() => (is === 'on' ? lens.current?.stop() : void record())} style={({ pressed }) => ({ ...big, borderWidth: 4, borderColor: '#FFFFFF', opacity: !ready || is === 'reading' ? 0.4 : pressed ? 0.7 : 1 })}><View style={{ backgroundColor: '#FF6B5E', width: is === 'on' ? 28 : 56, height: is === 'on' ? 28 : 56, borderRadius: is === 'on' ? 7 : 28 }} /></Pressable>}
          {!made && is === 'idle' ? <Glass path={P.again} label="Turn the camera round" onPress={() => { setReady(false); setFront(!front); }} /> : <View style={{ width: 48 }} />}
        </View>
      </>}
    </View>
  );
}

function Still({ uri, size }: { uri: string; size: number }) {
  const [first, setFirst] = useState<string | null>(null);
  useEffect(() => { let over = false; void film.frames(uri, [200], 800).then(([s]) => { if (!over && s) setFirst(s.uri); }, () => undefined); return () => { over = true; }; }, [uri]);
  return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
    {first && <Image source={{ uri: first }} resizeMode="cover" style={{ position: 'absolute', width: size, height: size }} />}
    <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(11,12,18,0.66)', alignItems: 'center', justifyContent: 'center' }}><Ic path="M9 6.500l9 5.500-9 5.500z" color="#FFFFFF" size={28} width={2.2} /></View>
  </View>;
}
