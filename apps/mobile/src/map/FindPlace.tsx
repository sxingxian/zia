// Looking for a place by name, and the places someone goes to often. What is typed stays on this phone and is not kept.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Keyboard, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { LonLat } from '@zia/shared';
import { avatarOf } from '../family/avatars';
import type { Person } from '../family/family';
import { ago, nameOf } from '../family/say';
import { km } from '../maps/pack';
import { find, type Names } from '../roads/names';
import { usePlaces } from '../roads/places';
import type { Area } from '../roads/roads';
import { names } from '../roads/store';
import type { Goal } from '../roads/trip';
import { metres } from '../roads/way';
import { useTheme } from '../theme';
import { ErrorText } from '../ui';
import { Dot, Icon, Small } from './DirectionSheets';
import { Face, Panel } from './FamilySheets';

// How much of the screen the keyboard takes. Android leaves out its own bar below the keyboard, which is part of our screen
export function useKeyboard() {
  const [high, setHigh] = useState(0), bar = useSafeAreaInsets().bottom;
  useEffect(() => {
    const all = [Keyboard.addListener('keyboardDidShow', (e) => setHigh(e.endCoordinates.height)), Keyboard.addListener('keyboardDidHide', () => setHigh(0))];
    return () => { for (const l of all) l.remove(); };
  }, []);
  return high && Platform.OS === 'android' ? high + bar : high;
}

export function FindPlace({ start = '', area, from, home, people, now, room, onGo, onClose }: {
  start?: string; area: Area; from: LonLat | null; home?: LonLat & { name: string; of: string }; people: Person[]; now: number; room: number; onGo: (g: Goal) => void; onClose: () => void;
}) {
  const { c, fonts, radius } = useTheme();
  const [typed, setTyped] = useState(start);
  const [all, setAll] = useState<Names | null>(null);
  const [done, setDone] = useState(false); // all of them are in
  const [failed, setFailed] = useState(false);
  const saved = usePlaces();
  useEffect(() => {
    let gone = false;
    names(area.code, from, (n) => { if (!gone) setAll(n); return !gone; }).then((n) => { if (!gone) { if (n) { setAll(n); setDone(true); } else setFailed(true); } }, (e: Error) => { console.warn('roads: names', e.message); if (!gone) setFailed(true); });
    return () => { gone = true; };
  }, [area.code]);
  const [asked, setAsked] = useState('');
  // a moment after the last letter. Not useDeferredValue: the map's screen is drawn again and again, and that kept putting it off
  useEffect(() => { const t = setTimeout(() => setAsked(typed.trim()), 150); return () => clearTimeout(t); }, [typed]);
  const found = useMemo(() => (all && asked ? find(all, asked, from) : []), [all, asked, from?.lon.toFixed(3), from?.lat.toFixed(3)] /* about 100 m: a phone in a pocket moves all the time */);
  const off = (p: LonLat) => (from ? metres(km(from, p) * 1000) : '');

  const row = (key: string, face: ReactNode, name: string, note: string, far: string, goal: Goal, first: boolean) => (
    <Pressable key={key} accessibilityRole="button" accessibilityLabel={[name, note, far].filter(Boolean).join(', ')} onPress={() => { Keyboard.dismiss(); onGo(goal); }}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 9, borderTopWidth: first ? 0 : 1, borderColor: c.line, opacity: pressed ? 0.6 : 1 })}>
      {face}
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 15 }}>{name}</Text>
        {!!note && <Text numberOfLines={1} style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13 }}>{note}</Text>}
      </View>
      <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14 }}>{far}</Text>
    </Pressable>
  );
  const own = [
    ...(home ? [{ key: 'home', face: <Dot name="home" size={42} />, name: 'Home', note: home.of, goal: { lon: home.lon, lat: home.lat, name: 'Home' } as Goal }] : []),
    ...people.flatMap((p) => (p.place ? [{ key: p.id, face: <Face id={avatarOf(p)} size={42} />, name: nameOf(p), note: `Updated ${ago(now - p.place.at).toLowerCase()}`, goal: { lon: p.place.lon, lat: p.place.lat, name: nameOf(p), person: p.id } }] : [])),
    ...saved.map((p) => ({ key: `${p.lon},${p.lat}`, face: <Dot name="star" size={42} />, name: p.name, note: 'Saved by you', goal: p })),
  ];

  return (
    <Panel onClose={onClose}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 2, borderColor: c.accent, borderRadius: radius.pill, paddingHorizontal: 16 }}>
        <Icon name="find" size={20} color={c.mute} />
        {/* no value: given back late by a busy phone, it would swallow the letters typed meanwhile */}
        <TextInput autoFocus={!start} defaultValue={start} onChangeText={setTyped} maxLength={80} placeholder="Name, street or postcode" placeholderTextColor={c.mute} accessibilityLabel="Find a place"
          autoCorrect={false} autoComplete="off" importantForAutofill="no" returnKeyType="search"
          style={{ flex: 1, minHeight: 48, color: c.ink, fontFamily: fonts.medium, fontSize: 17 }} />
      </View>
      <ErrorText>{failed ? 'The names of places can’t be opened. Remove the roads under Maps, and get them again.' : null}</ErrorText>
      <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: Math.max(120, Math.min(room, 400)), flexGrow: 0 }}>
        {asked
          ? found.length
            ? found.map((p, i) => row(`${p.lon},${p.lat},${p.name}`, <Dot name="pin" size={42} />, p.name, p.note, p.metres === null ? '' : metres(p.metres), { lon: p.lon, lat: p.lat, name: p.name }, !i))
            : !failed && <View style={{ paddingVertical: 18 }}><Small>{done ? `Nothing in ${area.name} is called that. To look somewhere else, move the map there and zoom in first.` : 'Opening the names of places.'}</Small></View>
          : own.map((p, i) => row(p.key, p.face, p.name, p.note, off(p.goal), p.goal, !i))}
      </ScrollView>
      <Small>Or hold a finger on the map. What you type stays on this phone.</Small>
    </Panel>
  );
}
