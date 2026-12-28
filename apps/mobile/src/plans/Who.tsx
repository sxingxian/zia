// Whom a plan is for: everyone, or some of the family
import { useMemo, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { avatarOf } from '../family/avatars';
import { Face } from '../family/Face';
import type { Person } from '../family/family';
import { nameOf } from '../family/say';
import { P } from '../paths';
import { Ic } from '../sos/parts';
import { useTheme } from '../theme';

export function Who({ title, people, me, who, onChange }: { title: string; people: Person[]; me: string | null; who: string[]; onChange: (who: string[]) => void }) {
  const { c, fonts } = useTheme();
  const all = useMemo(() => [...people.filter((p) => p.id === me), ...people.filter((p) => p.id !== me)], [people, me]);
  if (all.length < 2) return null;
  const pick = (person: string) => {
    const next = who.includes(person) ? who.filter((x) => x !== person) : [...who, person];
    onChange(next.length === all.length ? [] : next);
  };
  const face = (key: string, name: string, on: boolean, picture: ReactNode, onPress: () => void) => (
    <Pressable key={key} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={name} onPress={onPress} style={({ pressed }) => ({ width: 66, alignItems: 'center', gap: 4, opacity: pressed ? 0.6 : 1 })}>
      <View style={{ width: 58, height: 58, borderRadius: 29, borderWidth: 3, borderColor: on ? c.accent : 'transparent', alignItems: 'center', justifyContent: 'center', opacity: on ? 1 : 0.55 }}>{picture}</View>
      <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ color: on ? c.ink : c.mute, fontFamily: on ? fonts.bold : fonts.semibold, fontSize: 13, lineHeight: 18 }}>{name}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ color: c.mute, fontFamily: fonts.semibold, fontSize: 14, paddingHorizontal: 4 }}>{title}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginHorizontal: -20 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 4 }}>
        {face('all', 'Everyone', !who.length, <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ic path={P.family} color={c.ink} size={24} /></View>, () => onChange([]))}
        {all.map((p) => face(p.id, p.id === me ? 'You' : nameOf(p), who.includes(p.id), <Face id={avatarOf(p)} size={48} />, () => pick(p.id)))}
      </ScrollView>
      {!!who.length && <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13, paddingHorizontal: 4 }}>The whole family can see this.</Text>}
    </View>
  );
}
