// A note as it hangs on the door: the paper, and what is on it. It looks the same in light and dark, as paper does.
import { memo, useId, useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import type { Note } from '@zia/shared';
import { useTheme } from '../theme';
import { Face } from '../family/Face';
import { Ic } from '../sos/parts';
import { P } from '../paths';
import { LINES, pathOf, tilt, type Ink, type Put1 } from './notes';

export const PAPER: Record<Note['paper'], string> = { yellow: '#FFF1A8', pink: '#FFD3E0', blue: '#CFE6FF', green: '#D3F3DD', purple: '#E4D9FF' };
export const PENS = ['#1B1D28', '#C7315F', '#1F5FD0', '#1C7A48'] as const;
export const PEN_NAMES = ['Black', 'Red', 'Blue', 'Green'] as const;
export const INK = PENS[0];

export function Paper({ paper, width, height, turn = 0, up, children }: { paper: Note['paper']; width: number; height?: number; turn?: number; up?: boolean; // held in the hand
  children: ReactNode }) {
  const small = width < 260, r = small ? 5 : 8;
  return <View style={{ width, minHeight: small ? width : undefined, height, backgroundColor: PAPER[paper], borderTopLeftRadius: r, borderTopRightRadius: r, borderBottomLeftRadius: r, borderBottomRightRadius: small ? width * 0.13 : 30, transform: [{ rotate: `${turn}deg` }], boxShadow: up ? '0 20px 36px rgba(6,8,14,0.42)' : '0 5px 14px rgba(20,16,8,0.22)' }}>{children}</View>;
}

export const Drawing = memo(function Drawing({ ink, size }: { ink: Ink; size: number }) {
  return <Svg width={size} height={size} viewBox="0 0 1000 1000" pointerEvents="none">{ink.map((s, i) => <Path key={i} d={pathOf(s.p)} stroke={PENS[s.c]} strokeWidth={13} strokeLinecap="round" strokeLinejoin="round" fill="none" />)}</Svg>;
});

export function Box({ on, size }: { on: boolean; size: number }) {
  return <View style={{ width: size, height: size, borderRadius: size * 0.3, borderWidth: 2, borderColor: INK, alignItems: 'center', justifyContent: 'center' }}>{on && <Svg width={size * 0.75} height={size * 0.75} viewBox="0 0 24 24"><Path d="M5 12.5l4.5 4.5L19 7.5" stroke={INK} strokeWidth={3.4} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg>}</View>;
}

// Words, or a list. On the door only as much as fits; `onTick`: the note is open, and its lines can be ticked
export function Written({ note, done, size, most, onTick }: { note: Note; done: Set<string>; size: number; most?: number; onTick?: (line: string, on: boolean) => void }) {
  const { fonts } = useTheme();
  const words = { color: INK, fontFamily: fonts.hand, fontSize: size, lineHeight: Math.round(size * 1.22) } as const;
  const shown = note.list?.slice(0, most && (note.list.length > most ? most - 1 : most)) ?? [];
  return (
    <>
      {!!note.text && <Text maxFontSizeMultiplier={most && 1.15} numberOfLines={most && (note.list ? 1 : most + 1)} style={[words, !!note.list && { marginBottom: size * 0.25 }]}>{note.text}</Text>}
      {shown.map((x) => {
        const on = done.has(x.k), line = <><Box on={on} size={Math.round(size * 0.78)} /><Text maxFontSizeMultiplier={most && 1.15} numberOfLines={onTick ? undefined : 1} style={[words, { flex: 1 }, on && { textDecorationLine: 'line-through' }]}>{x.t}</Text></>;
        const row = { flexDirection: 'row', alignItems: 'center', gap: size * 0.4, opacity: on ? 0.55 : 1 } as const;
        return onTick ? <Pressable key={x.k} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={x.t} onPress={() => onTick(x.k, !on)} style={[row, { minHeight: 48 }]}>{line}</Pressable> : <View key={x.k} style={row}>{line}</View>;
      })}
      {!!note.list && shown.length < note.list.length && <Text maxFontSizeMultiplier={most && 1.15} style={[words, { opacity: 0.6 }]}>{note.list.length - shown.length} more</Text>}
    </>
  );
}

// A note on the door, held by the face of who put it up
export const Sticky = memo(function Sticky({ x, face, size, up, most = LINES }: { x: Put1; face: string; size: number; up?: boolean; most?: number }) {
  const magnet = Math.round(size * 0.2);
  return (
    <Paper paper={x.note.paper} width={size} turn={tilt(x.id)} up={up}>
      {x.note.ink ? <Drawing ink={x.note.ink} size={size} /> : <View style={{ paddingHorizontal: size * 0.09, paddingTop: size * 0.15, paddingBottom: size * 0.09 }}><Written note={x.note} done={x.done} size={size * 0.137} most={most} /></View>}
      <View style={{ position: 'absolute', top: -magnet * 0.45, left: (size - magnet) / 2, borderRadius: magnet, borderWidth: size < 120 ? 1.5 : 2, borderColor: '#FFFFFF', boxShadow: '0 3px 6px rgba(6,8,14,0.35)' }}><Face id={face} size={magnet - (size < 120 ? 3 : 4)} /></View>
      {x.state !== 'sent' && <View style={{ position: 'absolute', right: 8, bottom: 8, width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(10,11,18,0.72)', alignItems: 'center', justifyContent: 'center' }}><Ic path={x.state === 'failed' ? P.close : P.clock} color="#FFB86B" size={16} /></View>}
    </Paper>
  );
});

// The door itself: brushed steel at night, enamel by day, and its handle
const STEEL = { dark: { a: '#2A3040', b: '#1D2230', c: '#262C3B', edge: '#39415A', grip: ['#5A6480', '#8C97B5', '#4A5370'] }, light: { a: '#FFFFFF', b: '#E9EDF0', c: '#F8FAFB', edge: '#D5DADF', grip: ['#B9C0C8', '#F4F6F8', '#A9B1BA'] } } as const;
export function Steel({ radius = 0, grip = 9 }: { radius?: number; grip?: number }) {
  const { scheme } = useTheme(), k = STEEL[scheme], id = `steel${useId().replace(/\W/g, '')}`; // two doors can be there at once
  const [size, setSize] = useState(''); // Android paints it only once, at the size it had then, so another size is another picture
  return (
    <View pointerEvents="none" aria-hidden onLayout={(e) => setSize(`${e.nativeEvent.layout.width}x${e.nativeEvent.layout.height}`)} style={{ position: 'absolute', inset: 0, borderRadius: radius, overflow: 'hidden' }}>
      <Svg key={size} width="100%" height="100%"><Defs><LinearGradient id={id} x1="0" y1="0" x2="1" y2="0.6"><Stop offset="0" stopColor={k.a} /><Stop offset="0.45" stopColor={k.b} /><Stop offset="1" stopColor={k.c} /></LinearGradient></Defs><Rect width="100%" height="100%" fill={`url(#${id})`} /></Svg>
      <View style={{ position: 'absolute', right: 12, top: 26, bottom: 26, width: grip, borderRadius: grip / 2, flexDirection: 'row', overflow: 'hidden', backgroundColor: k.grip[0] }}><View style={{ flex: 1 }} /><View style={{ flex: 1, backgroundColor: k.grip[1] }} /><View style={{ flex: 1, backgroundColor: k.grip[2] }} /></View>
      {!!radius && <View style={{ position: 'absolute', inset: 0, borderRadius: radius, borderWidth: 1, borderColor: k.edge }} />}
    </View>
  );
}
