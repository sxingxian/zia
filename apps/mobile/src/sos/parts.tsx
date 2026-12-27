// Pieces the SOS screens share
import type { ReactNode } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useTheme } from '../theme';
import { quick, type Where } from './numbers';

export const PATHS = {
  call: 'M6 4h3.5l1.5 4.5-2 1.5a11 11 0 005 5l1.5-2 4.5 1.5V18a2 2 0 01-2 2A14 14 0 014 6a2 2 0 012-2z',
  text: 'M5 5h14a2 2 0 012 2v8a2 2 0 01-2 2h-7l-5 4v-4H5a2 2 0 01-2-2V7a2 2 0 012-2z',
  ok: 'M5 12.5l4.5 4.5L19 7.5', way: 'M12 3l8 17-8-4-8 4z', moon: 'M20 14A8 8 0 0110 4a8 8 0 1010 10z', back: 'M15 5l-7 7 7 7',
  off: 'M4 4l16 16M8.5 16.5a5 5 0 017 0M5.5 13a9 9 0 014-2.4M2.5 9.5a14 14 0 014-2.6M13 7a14 14 0 018.5 2.500M12 20h.01',
} as const;
export const Ic = ({ path, color, size = 22, width = 2 }: { path: string; color: string; size?: number; width?: number }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24"><Path d={path} stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg>
);

// end: a number, which is never cut off
export function Big({ title, end, onPress, icon, look = 'main', grow = 1, disabled }: { title: string; end?: string; onPress: () => void; icon?: string; look?: 'main' | 'ghost' | 'red'; grow?: number; disabled?: boolean }) {
  const { c, fonts, radius } = useTheme();
  const ink = look === 'main' ? c.accentInk : look === 'red' ? '#FFFFFF' : c.ink;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={end ? `${title} ${end}` : title} accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => ({ flexGrow: grow, flexBasis: end ? 'auto' : 0, flexShrink: 1, minHeight: 54, borderRadius: radius.pill, paddingHorizontal: 10, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', borderWidth: look === 'ghost' ? 1.5 : 0, borderColor: c.line, backgroundColor: look === 'main' ? c.accent : look === 'red' ? c.danger : c.card, opacity: disabled ? 0.55 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] })}>
      {icon && <Ic path={icon} color={ink} size={20} />}
      <Text numberOfLines={1} adjustsFontSizeToFit style={{ color: ink, fontFamily: fonts.bold, fontSize: 16, flexShrink: 1 }}>{title}</Text>
      {end && <Text style={{ color: ink, fontFamily: fonts.bold, fontSize: 16 }}>{end}</Text>}
    </Pressable>
  );
}

// Opens the phone's own dialler with the number in it: the last tap is always the person's
export const dial = (n: string) => void Linking.openURL(`tel:${n}`).catch(() => undefined);

export function CallButton({ name, number }: { name: string; number: string }) {
  const { c } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Call ${name}`} onPress={() => dial(number)}
      style={({ pressed }) => ({ width: 48, height: 48, borderRadius: 24, borderWidth: 1.5, borderColor: c.line, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
      <Ic path={PATHS.call} color={c.ink} size={21} />
    </Pressable>
  );
}

export function Calls({ at }: { at: Where | null }) {
  const { c, fonts } = useTheme();
  const lines = at ? quick(at.code) : [];
  if (!lines.length) return <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 }}>{at ? `Zia has no checked emergency number for ${at.name} yet.` : 'Zia does not know which country’s emergency numbers to show.'}</Text>;
  return (
    <View style={{ gap: 6 }}>
      {at!.abroad && <Text style={{ color: c.mute, fontFamily: fonts.medium, fontSize: 13 }}>Numbers that work in {at!.name}</Text>}
      <View style={st.two}>{lines.map((l) => <Big key={l.number + l.what} look="ghost" icon={PATHS.call} title={l.what} end={l.number} onPress={() => dial(l.number)} />)}</View>
    </View>
  );
}

export function PersonLine({ face, title, note, color, end, first }: { face: ReactNode; title: string; note: string; color?: string; end?: ReactNode; first?: boolean }) {
  const { c, fonts } = useTheme();
  return (
    <View accessible={!end} style={{ flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 12, borderTopWidth: first ? 0 : 1, borderColor: c.line }}>
      {face}
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 16 }}>{title}</Text>
        {!!note && <Text style={{ color: color ?? c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 19 }}>{note}</Text>}
      </View>
      {end}
    </View>
  );
}
export const st = StyleSheet.create({ two: { flexDirection: 'row', gap: 10 } });
