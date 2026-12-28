import { Pressable, Text, View } from 'react-native';
import { dayAt } from '@zia/shared';
import { avatarOf } from '../family/avatars';
import { Face } from '../family/Face';
import type { Person } from '../family/family';
import { list, nameOf } from '../family/say';
import { P } from '../paths';
import { Ic } from '../sos/parts';
import { useTheme } from '../theme';
import { clockOf, hours, noteOf, type Entry } from './plans';

const SHOWN = 3, WIDE = clockOf('20:00').length > 5 ? 74 : 56; // "8:00 PM" needs more room than "20:00"
export const partOf = (who: string[], people: Person[]) => (who.length ? people.filter((p) => who.includes(p.id)) : people);
export const whoSays = (who: string[], people: Person[], me: string | null) => (who.length ? list(partOf(who, people).map((p) => (p.id === me ? 'You' : nameOf(p)))) : 'Everyone');

export function Faces({ who, people, size = 32 }: { who: string[]; people: Person[]; size?: number }) {
  const { c, fonts } = useTheme();
  const all = partOf(who, people);
  const ring = { padding: 2, borderRadius: size, backgroundColor: c.card } as const;
  if (!who.length && people.length > 1) return <View style={{ width: size + 4, height: size + 4, borderRadius: size, borderWidth: 1, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ic path={P.family} color={c.ink} size={size * 0.56} /></View>;
  return (
    <View style={{ flexDirection: 'row' }}>
      {all.slice(0, all.length > SHOWN ? SHOWN - 1 : SHOWN).map((p, i) => <View key={p.id} style={{ ...ring, marginLeft: i ? -10 : 0 }}><Face id={avatarOf(p)} size={size} /></View>)}
      {all.length > SHOWN && <View style={{ ...ring, marginLeft: -10 }}><View style={{ width: size, height: size, borderRadius: size, backgroundColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Text allowFontScaling={false} style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 13 }}>+{all.length - SHOWN + 1}</Text></View></View>}
    </View>
  );
}

export function PlanRow({ e, day, zone, people, me, onPress }: { e: Entry; day: string; zone: string; people: Person[]; me: string | null; onPress: () => void }) {
  const { c, fonts } = useTheme();
  const amber = c.glowText, note = noteOf(e, day, zone);
  const at = (t: number) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  // of one that lasts several days: when it starts, the whole day, when it ends
  const starts = !e.p.from ? 'All day' : dayAt(e.start, zone) === day ? at(e.start) : dayAt(e.end - 1, zone) === day ? `Until\n${at(e.end)}` : 'All day';
  return (
    <Pressable accessibilityRole="button" onPress={onPress} accessibilityLabel={[e.p.title, e.p.from ? hours(e.p) : 'All day', note, whoSays(e.p.who, people, me), e.waiting && 'Waiting for internet'].filter(Boolean).join(', ')}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 12, opacity: pressed ? 0.6 : 1 })}>
      <Text numberOfLines={starts.includes('\n') ? 2 : 1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2} style={{ width: WIDE, color: c.ink, fontFamily: fonts.bold, fontSize: 15, lineHeight: 20 }}>{starts}</Text>
      <View style={{ width: 3, alignSelf: 'stretch', borderRadius: 2, backgroundColor: c.accent }} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text numberOfLines={2} style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 16, lineHeight: 22 }}>{e.p.title}</Text>
        {e.waiting ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}><Ic path={P.clock} color={amber} size={14} /><Text style={{ color: amber, fontFamily: fonts.semibold, fontSize: 14, lineHeight: 19 }}>Waiting for internet</Text></View>
          : !!note && <Text numberOfLines={2} style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 19 }}>{note}</Text>}
      </View>
      <Faces who={e.p.who} people={people} />
    </Pressable>
  );
}
