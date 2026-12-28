// The fridge door as one passes it on the family tab: the notes on top of it, and the way to write one
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { Space } from '@zia/shared';
import { useOver } from '../events/store';
import { avatarOf } from '../family/avatars';
import { nameOf } from '../family/say';
import { useFamily } from '../family/store';
import { HEAD, Round } from '../parts';
import { P } from '../paths';
import { useSafe } from '../things/SafeFirst';
import { useTheme } from '../theme';
import { hang } from './notes';
import { Steel, Sticky } from './Paper';
import { useNotes } from './store';

const NOTE = 92, HIGH = 142, SHOWN = 4;

export function FridgeCard({ space }: { space: Space }) {
  const { c, fonts, radius } = useTheme();
  const f = useFamily(), { all } = useNotes(space.id), over = useOver(space), safe = useSafe(f.me), [wide, setWide] = useState(0);
  const people = f.people[space.id] ?? [], person = (id: string) => people.find((p) => p.id === id), top = hang(all).slice(-SHOWN);
  const newest = all[0], by = newest && (newest.by === f.me ? 'you' : person(newest.by) ? nameOf(person(newest.by)!) : null);
  const says = !newest ? (space.ends ? 'Notes for everyone here' : 'Notes for your family') : `${all.length} ${all.length === 1 ? 'note' : 'notes'}${by ? `, the newest by ${by}` : ''}`;
  const step = Math.min(NOTE + 12, (wide - 52 - NOTE) / (SHOWN - 1)), may = !over && !(space.role === 'child' && safe.read !== true); // a child reads how to stay safe first
  return (
    <View onLayout={(e) => setWide(e.nativeEvent.layout.width)} style={{ backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: radius.md, overflow: 'hidden' }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Fridge door, ${says}`} onPress={() => router.push('/notes')} style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}>
        <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ height: HIGH, overflow: 'hidden', borderBottomWidth: 1, borderColor: c.line }}>
          <Steel />
          {wide > 0 && top.map((x, i) => <View key={x.id} style={{ position: 'absolute', left: 14 + i * step, top: i % 2 ? 34 : 20 }}><Sticky x={x} face={avatarOf(person(x.by) ?? { id: x.by, avatar: null })} size={NOTE} most={3} /></View>)}
        </View>
        <View style={{ paddingLeft: 16, paddingRight: may ? HEAD + 28 : 16, paddingVertical: 12, minHeight: 68, justifyContent: 'center' }}>
          <Text numberOfLines={1} style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 17, lineHeight: 23 }}>Fridge door</Text>
          <Text numberOfLines={1} style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 19 }}>{says}</Text>
        </View>
      </Pressable>
      {may && <View style={{ position: 'absolute', right: 14, bottom: 10 }}><Round main size={HEAD} path={P.plus} label="New note" onPress={() => router.push('/notes/edit')} /></View>}
    </View>
  );
}
