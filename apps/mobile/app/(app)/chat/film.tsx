import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, PanResponder, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFamily } from '../../../src/family/store';
import { useKeyboard } from '../../../src/map/FindPlace';
import { Glass, NIGHT } from '../../../src/moments/Glass';
import { mb } from '../../../src/papers/papers';
import { Round } from '../../../src/parts';
import { P } from '../../../src/paths';
import { Ic } from '../../../src/sos/parts';
import { SosButton } from '../../../src/sos/SosButton';
import { useMention } from '../../../src/things/Mention';
import { useTheme } from '../../../src/theme';
import { howFor, length, longest, move, sizeOf, type Cut } from '../../../src/videos/cut';
import { film, type Shot } from '../../../src/videos/native';
import { Player } from '../../../src/videos/Player';
import { reel, send } from '../../../src/videos/store';

const WORDS = 500, SHOTS = 8, GRIP = 22, HIGH = 56;

// A video before it goes into the chat: cut, with a few words if one likes
export default function SendVideo() {
  const { c, fonts } = useTheme();
  const { re } = useLocalSearchParams<{ re?: string }>();
  const [r] = useState(reel.now), [text, setText] = useState(''), [gone, setGone] = useState(false), [shots, setShots] = useState<Shot[]>([]), [playing, setPlaying] = useState(false), [error, setError] = useState<string | null>(null);
  const most = r ? longest(r.seen) : 0, [cut, setCut] = useState<Cut>({ from: 0, until: most }), [width, setWidth] = useState(0);
  const f = useFamily(), keyboard = useKeyboard(), inset = useSafeAreaInsets(), space = f.spaces.find((s) => s.id === r?.space);
  useEffect(() => { if (r) void film.frames(r.uri, Array.from({ length: SHOTS }, (_, i) => ((i + 0.5) * r.seen.ms) / SHOTS), 480).then(setShots, () => undefined); }, [r]);
  const mention = useMention(space?.id, text, setText);
  if (!r || !space) return <Redirect href="/chat" />;
  const { seen } = r, ms = cut.until - cut.from, bytes = sizeOf(seen, howFor(seen, space.plus, ms), ms), first = shots[Math.min(SHOTS - 1, Math.floor((cut.from / seen.ms) * SHOTS))];
  const leave = () => (router.canGoBack() ? router.back() : router.dismissTo('/chat'));
  const change = (end: keyof Cut, to: number) => { setPlaying(false); setCut((x) => move(x, end, to, seen.ms, most)); };
  async function go() {
    if (gone) return;
    setGone(true); setPlaying(false); setError(null);
    try { await send(r!, cut, false, text, re || undefined); leave(); } catch { setGone(false); setError('This video can’t be read. Try another one.'); }
  }
  return (
    <View style={{ flex: 1, backgroundColor: NIGHT, paddingBottom: keyboard }}>
      <StatusBar style="light" />
      <View style={{ paddingTop: inset.top + 12, paddingHorizontal: 20, paddingBottom: 10, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Glass path={P.close} label="Do not send it" onPress={() => { reel.now = null; film.drop(r.uri); leave(); }} />
        <Text accessibilityRole="header" numberOfLines={1} style={{ flex: 1, color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 18, lineHeight: 24 }}>To {space.name}</Text>
        <SosButton head={48} />
      </View>
      <View style={{ flex: 1 }}>
        {playing ? <Player key={`${cut.from} ${cut.until}`} uri={r.uri} from={cut.from} until={cut.until} onEnd={() => setPlaying(false)} /> : (
          <Pressable accessibilityRole="button" accessibilityLabel="Play" onPress={() => setPlaying(true)} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            {first && <Image source={{ uri: first.uri }} resizeMode="contain" style={{ position: 'absolute', width: '100%', height: '100%' }} />}
            <View style={{ width: 68, height: 68, borderRadius: 34, backgroundColor: 'rgba(11,12,18,0.66)', alignItems: 'center', justifyContent: 'center' }}><Ic path="M9 6.500l9 5.500-9 5.500z" color="#FFFFFF" size={30} width={2.2} /></View>
          </Pressable>
        )}
      </View>
      {!keyboard && (
        <View style={{ paddingHorizontal: 20, paddingTop: 14, gap: 8, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
          <View onLayout={(e) => setWidth(e.nativeEvent.layout.width - 2 * GRIP)} style={{ height: HIGH, paddingHorizontal: GRIP }}>
            <View style={{ flex: 1, flexDirection: 'row', borderRadius: 6, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.14)' }}>{shots.map((s, i) => <Image key={i} source={{ uri: s.uri }} resizeMode="cover" style={{ flex: 1, height: HIGH }} />)}</View>
            {width > 0 && <>
              <View pointerEvents="none" style={{ position: 'absolute', left: GRIP, width: (width * cut.from) / seen.ms, top: 0, bottom: 0, backgroundColor: 'rgba(11,12,18,0.7)' }} />
              <View pointerEvents="none" style={{ position: 'absolute', right: GRIP, width: width * (1 - cut.until / seen.ms), top: 0, bottom: 0, backgroundColor: 'rgba(11,12,18,0.7)' }} />
              <View pointerEvents="none" style={{ position: 'absolute', left: GRIP + (width * cut.from) / seen.ms, width: (width * ms) / seen.ms, top: 0, bottom: 0, borderTopWidth: 3, borderBottomWidth: 3, borderColor: c.accent }} />
              <Grip label="Start" at={cut.from} left={(width * cut.from) / seen.ms} scale={seen.ms / width} onMove={(t) => change('from', t)} />
              <Grip label="End" end at={cut.until} left={GRIP + (width * cut.until) / seen.ms} scale={seen.ms / width} onMove={(t) => change('until', t)} />
            </>}
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
            <Text accessibilityLiveRegion="polite" style={{ color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 14, lineHeight: 19 }}>{length(ms)}</Text>
            <Text style={{ flexShrink: 1, textAlign: 'right', color: 'rgba(255,255,255,0.78)', fontFamily: fonts.medium, fontSize: 14, lineHeight: 19 }}>{most < seen.ms ? `Up to ${length(most)} can be sent` : mb(bytes)}</Text>
          </View>
          {error && <Text accessibilityRole="alert" style={{ color: '#FFB4A8', fontFamily: fonts.semibold, fontSize: 14, lineHeight: 19 }}>{error}</Text>}
        </View>
      )}
      {mention.list && <View style={{ paddingHorizontal: 16, paddingTop: 12, width: '100%', maxWidth: 560, alignSelf: 'center' }}>{mention.list}</View>}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingHorizontal: 16, paddingTop: 12, paddingBottom: keyboard ? 10 : Math.max(inset.bottom, 8) + 10, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        <TextInput {...mention.box} value={text} onChangeText={setText} multiline maxLength={WORDS} placeholder="Add a few words" placeholderTextColor="rgba(255,255,255,0.72)" accessibilityLabel="A few words"
          {...(Platform.OS === 'web' && { rows: Math.min(4, text.split('\n').length) })}
          style={{ flex: 1, minHeight: 48, maxHeight: 120, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.14)', paddingHorizontal: 18, paddingTop: 12, paddingBottom: 12, color: '#FFFFFF', fontFamily: fonts.medium, fontSize: 16, lineHeight: 22 }} />
        <View style={{ opacity: gone ? 0.5 : 1 }}><Round main size={48} path={P.up} label="Send" onPress={() => void go()} /></View>
      </View>
    </View>
  );
}

// One end of what is sent. With a screen reader it goes by seconds
function Grip({ label, at, left, scale, end, onMove }: { label: string; at: number; left: number; scale: number; end?: boolean; onMove: (ms: number) => void }) {
  const { c } = useTheme();
  const now = useRef({ at, scale, onMove, start: 0 });
  Object.assign(now.current, { at, scale, onMove });
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true, onMoveShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => { now.current.start = now.current.at; },
    onPanResponderMove: (_, g) => now.current.onMove(now.current.start + g.dx * now.current.scale),
  }), []);
  return (
    <View {...pan.panHandlers} accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text: length(at) }} accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => onMove(at + (e.nativeEvent.actionName === 'increment' ? 1_000 : -1_000))} hitSlop={{ top: 10, bottom: 10, left: end ? 4 : 14, right: end ? 14 : 4 }}
      style={{ position: 'absolute', left, width: GRIP, top: 0, bottom: 0, backgroundColor: c.accent, borderTopLeftRadius: end ? 0 : 10, borderBottomLeftRadius: end ? 0 : 10, borderTopRightRadius: end ? 10 : 0, borderBottomRightRadius: end ? 10 : 0, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: 3, height: 20, borderRadius: 2, backgroundColor: c.accentInk }} />
    </View>
  );
}
