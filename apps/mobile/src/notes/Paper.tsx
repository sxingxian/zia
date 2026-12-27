// A note as it hangs on the door: the paper, and what is on it. It looks the same in light and dark, as paper does.
import { memo, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import type { Note } from '@zia/shared';
import { useTheme } from '../theme';
import { pathOf, type Ink } from './notes';

export const PAPER: Record<Note['paper'], string> = { yellow: '#FFF1A8', pink: '#FFD3E0', blue: '#CFE6FF', green: '#D3F3DD', purple: '#E4D9FF' };
export const PENS = ['#1B1D28', '#C7315F', '#1F5FD0', '#1C7A48'] as const;
export const PEN_NAMES = ['Black', 'Red', 'Blue', 'Green'] as const;
export const INK = PENS[0];

export function Paper({ paper, width, height, turn = 0, children }: { paper: Note['paper']; width: number; height?: number; turn?: number; children: ReactNode }) {
  const small = width < 260, r = small ? 5 : 8;
  return <View style={{ width, minHeight: small ? width : undefined, height, backgroundColor: PAPER[paper], borderTopLeftRadius: r, borderTopRightRadius: r, borderBottomLeftRadius: r, borderBottomRightRadius: small ? 22 : 30, transform: [{ rotate: `${turn}deg` }], boxShadow: '0 6px 16px rgba(20,16,8,0.14)' }}>{children}</View>;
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
      {!!note.text && <Text numberOfLines={most && (note.list ? 1 : most + 1)} style={[words, !!note.list && { marginBottom: size * 0.25 }]}>{note.text}</Text>}
      {shown.map((x) => {
        const on = done.has(x.k), line = <><Box on={on} size={Math.round(size * 0.78)} /><Text numberOfLines={onTick ? undefined : 1} style={[words, { flex: 1 }, on && { textDecorationLine: 'line-through' }]}>{x.t}</Text></>;
        const row = { flexDirection: 'row', alignItems: 'center', gap: size * 0.4, opacity: on ? 0.55 : 1 } as const;
        return onTick ? <Pressable key={x.k} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={x.t} onPress={() => onTick(x.k, !on)} style={[row, { minHeight: 48 }]}>{line}</Pressable> : <View key={x.k} style={row}>{line}</View>;
      })}
      {!!note.list && shown.length < note.list.length && <Text style={[words, { opacity: 0.6 }]}>{note.list.length - shown.length} more</Text>}
    </>
  );
}
