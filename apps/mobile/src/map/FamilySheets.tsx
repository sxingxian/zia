import { useEffect, useState, type ReactNode } from 'react';
import { Linking, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { LonLat, Look, Space } from '@zia/shared';
import Svg, { Path } from 'react-native-svg';
import { BACKGROUND } from '../background';
import { avatarOf } from '../family/avatars';
import { closed, useClosed } from '../family/closedStore';
import { Face } from '../family/Face';
import type { Person } from '../family/family';
import { ago, clock, far, list, nameOf, paused } from '../family/say';
import { family } from '../family/store';
import { firstTown, groupOf, type Listed } from '../maps/countries';
import { maps, useMaps } from '../maps/maps';
import { mb } from '../maps/pack';
import { useTheme } from '../theme';
import { Button, ErrorText, TextButton } from '../ui';
export { Face };

const why = (e: unknown) => (e as Error).message || 'Something went wrong.';

export function Panel({ children, onClose }: { children: ReactNode; onClose?: () => void }) {
  const { c, radius } = useTheme();
  return (
    <View style={{ backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: radius.lg, padding: 18, paddingTop: 10, gap: 14, maxWidth: 480, width: '100%', alignSelf: 'center' }}>
      {onClose && (
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={16} style={{ alignSelf: 'center', paddingVertical: 4, paddingHorizontal: 40 }}>
          <View style={{ width: 38, height: 5, borderRadius: 3, backgroundColor: c.line }} />
        </Pressable>
      )}
      {children}
    </View>
  );
}

function Head({ person, title, note }: { person: Person; title: string; note: string }) {
  const { c, fonts } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
      <Face id={avatarOf(person)} size={54} />
      <View style={{ flex: 1, gap: 2 }} accessibilityLiveRegion="polite">
        <Text accessibilityRole="header" numberOfLines={1} style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 19 }}>{title}</Text>
        <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 }}>{note}</Text>
      </View>
    </View>
  );
}

// Everyone, always in reach: what the markers do, without having to find them on the map
export function FamilyRow({ spaces, space, people, me, says, onPick }: { spaces: Space[]; space: Space; people: Person[]; me: string | null; says: (id: string) => string; onPick: (id: string) => void }) {
  const { c, fonts, radius } = useTheme();
  const mine = people.find((p) => p.id === me);
  const all = [...(mine ? [mine] : []), ...people.filter((p) => p !== mine)];
  return (
    <Panel>
      {spaces.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {spaces.map((s) => (
            <Pressable key={s.id} accessibilityRole="button" accessibilityState={{ selected: s === space }} onPress={() => router.setParams({ space: s.id })}
              style={{ minHeight: 44, justifyContent: 'center', borderWidth: 1, borderColor: s === space ? c.accent : c.line, borderRadius: radius.pill, paddingHorizontal: 14 }}>
              <Text style={{ color: c.ink, fontFamily: fonts.semibold, fontSize: 14 }}>{s.name}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -10 }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'space-between' }}>
        {all.map((p) => {
          const name = p === mine ? 'You' : nameOf(p);
          const says1 = paused(p, Date.now()) ? 'Paused' : p === mine && p.sharing && !p.ride ? 'Sharing' : says(p.id); // short: until when is on the card
          return (
            <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={`${name}, ${says1}`} onPress={() => onPick(p.id)}
              style={({ pressed }) => ({ width: 72, alignItems: 'center', gap: 2, paddingVertical: 4, opacity: pressed ? 0.6 : p.place ? 1 : 0.7 })}>
              <Face id={avatarOf(p)} size={46} />
              <Text numberOfLines={1} style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 13, marginTop: 2 }}>{name}</Text>
              <Text numberOfLines={1} style={{ color: c.mute, fontFamily: fonts.medium, fontSize: 11 }}>{says1}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </Panel>
  );
}

const Fact = ({ label, value }: { label: string; value: string }) => {
  const { c, fonts } = useTheme();
  return (
    <View style={{ flex: 1, borderWidth: 1, borderColor: c.line, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, gap: 2 }}>
      <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 12 }}>{label}</Text>
      <Text numberOfLines={1} style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 15 }}>{value}</Text>
    </View>
  );
};

// Where Zia has no roads yet, the phone's own map app shows the way; it only learns of this one place, and only on this tap
export const otherApp = ({ lon, lat }: LonLat) =>
  void Linking.openURL(Platform.OS === 'ios' ? `https://maps.apple.com/?daddr=${lat},${lon}` : `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`).catch(() => undefined);

export function PersonCard({ space, person: p, says, from, now, guardian, follow, onFollow, onWay, onClose }: {
  space: Space; person: Person; says: string; from: LonLat | null; now: number; guardian: boolean; follow: boolean; onFollow: () => void; onWay: () => void; onClose: () => void;
}) {
  const { c, fonts } = useTheme();
  const until = paused(p, now);
  const name = nameOf(p);
  return (
    <Panel onClose={onClose}>
      <Head person={p} title={name} note={!p.sharing ? `${name} has not turned on sharing with ${space.name}.` : until ? `Paused. Sharing starts again at ${clock(until)}.` : says} />
      {p.place && (
        <>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Fact label="Updated" value={ago(now - p.place.at)} />
            {from && <Fact label="From you" value={far(from, p.place)} />}
            {p.place.battery !== null && <Fact label="Battery" value={`${p.place.battery}%`} />}
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button ghost grow={1.35} title={follow ? 'Stop following' : 'Follow'} onPress={onFollow} />
            <Button grow={1} title="Directions" onPress={onWay} />
          </View>
          <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13, textAlign: 'center' }}>{name} can see that you looked.</Text>
        </>
      )}
      {guardian && p.role === 'child' && <TextButton title={`${name}’s sharing`} onPress={() => router.push(`/family/child?space=${space.id}&user=${p.id}`)} />}
    </Panel>
  );
}

// Somewhere this phone has no map of yet
export function FarAway({ person, country, now, onClose }: { person: Person; country: Listed; now: number; onClose: () => void }) {
  const s = useMaps();
  const at = person.place!;
  const held = s.countries[country.code];
  const group = groupOf(country.code);
  const t = firstTown({ ...country, towns: [...country.towns].sort((a, b) => Math.hypot(a.lon - at.lon, a.lat - at.lat) - Math.hypot(b.lon - at.lon, b.lat - at.lat)) });
  return (
    <Panel onClose={onClose}>
      <Head person={person} title={`${nameOf(person)} is in ${country.name}`}
        note={held ? 'The map is on its way. You can go on using Zia.' : `${group ? `In the ${group.name}, seen` : 'Seen'} ${ago(now - at.at).toLowerCase()}. Get the map there to see where ${nameOf(person)} is.`} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button ghost grow={1} title={held ? 'Close' : 'Not now'} onPress={onClose} />
        {held ? <Button grow={1.4} title="See the download" onPress={() => router.push('/maps/progress')} />
          : <Button grow={1.4} title={`Get it, ${mb(t.mb * 1e6)}`} onPress={() => void maps.add(country.code, country.name, { name: t.name, lon: at.lon, lat: at.lat })} />}
      </View>
    </Panel>
  );
}

// They said yes to sharing while Zia is closed, and the phone's settings say less
export function OnlyWhileOpen({ space, me }: { space: Space; me: Person }) {
  const { c, fonts } = useTheme();
  return (
    <Panel>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 8 }}>
        <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: `${c.glow}40`, alignItems: 'center', justifyContent: 'center' }}>
          <Svg width={22} height={22} viewBox="0 0 24 24"><Path d="M6 10a6 6 0 0112 0v4l2 3H4l2-3zM10 20h4" stroke={c.ink} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text accessibilityRole="header" style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 17 }}>Sharing stops when Zia closes</Text>
          <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 }}>Location is set to “only while using” on this phone.</Text>
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button ghost grow={1} title="Leave it" onPress={() => void closed.answer(me.id, space.id, false)} />
        <Button grow={1.6} title="Open settings" onPress={() => void Linking.openSettings()} />
      </View>
    </Panel>
  );
}

const HOURS = [1, 3, 8];
export function PauseSheet({ space, me, people, now, onClose }: { space: Space; me: Person; people: Person[]; now: number; onClose: () => void }) {
  const { c, fonts } = useTheme();
  const [hours, setHours] = useState(3);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [looks, setLooks] = useState<Look[] | null>(null);
  const [asking, setAsking] = useState(false); // really leave?
  const until = paused(me, now);
  const others = people.filter((p) => p !== me);
  const whenClosed = useClosed().on.includes(space.id);
  const guardian = space.role === 'owner' || space.role === 'guardian';
  const line = { borderTopWidth: 1, borderColor: c.line, paddingTop: 12, gap: 2 } as const;
  const small = { color: c.mute, fontFamily: fonts.regular, fontSize: 13, lineHeight: 19 } as const;
  const strong = { color: c.ink, fontFamily: fonts.bold, fontSize: 15 } as const;
  useEffect(() => { family.looks(space.id).then(setLooks, () => undefined); }, [space.id]);

  async function go(what: () => Promise<unknown>, done?: () => void) {
    setBusy(true); setError(null);
    try { await what(); done?.(); } catch (e) { setError(why(e)); } finally { setBusy(false); }
  }
  const title = !me.sharing ? 'You’re not sharing' : until ? `Paused until ${clock(until)}` : me.pauseLocked ? 'Your location is on' : 'Pause sharing';
  const note = !me.sharing ? `${space.name} can’t see where you are.` : until ? 'Your family sees that you paused, and until when. Then it starts again by itself.'
    : me.pauseLocked ? 'A guardian keeps it on for you. Ask them if you need a break.' : 'Your family sees that you paused, and until when. Then it starts again by itself.';

  return (
    <Panel onClose={onClose}>
      <View style={{ gap: 4 }}>
        <Text accessibilityRole="header" style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 21 }}>{title}</Text>
        <Text style={{ ...small, fontSize: 14, lineHeight: 21 }}>{note}</Text>
      </View>
      {me.sharing && !until && !me.pauseLocked && (
        <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: 8 }}>
          {HOURS.map((h) => (
            <Pressable key={h} accessibilityRole="radio" accessibilityState={{ checked: h === hours }} onPress={() => setHours(h)}
              style={{ flex: 1, minHeight: 60, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: h === hours ? c.accent : c.line, borderRadius: 16 }}>
              <Text style={strong}>{h} {h === 1 ? 'hour' : 'hours'}</Text>
              <Text style={small}>{clock(now + h * 3_600_000)}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {others.length > 0 && me.sharing && (
        <View style={line}>
          <Text style={strong}>Who can see you</Text>
          <Text style={small}>{list(others.map(nameOf))}</Text>
          {looks?.slice(0, 3).map((l) => { const p = others.find((o) => o.id === l.viewerId); return p && <Text key={l.viewerId} style={small}>{nameOf(p)} looked {ago(now - l.at).toLowerCase()}</Text>; })}
        </View>
      )}
      <View style={[line, { flexDirection: 'row', flexWrap: 'wrap', columnGap: 22 }]}>
        <TextButton title="Your marker" onPress={() => router.push('/family/marker')} />
        <TextButton title="Bus rides" onPress={() => router.push(`/family/rides?space=${space.id}`)} />
        {BACKGROUND && me.sharing && <TextButton title={whenClosed ? 'Share only while Zia is open' : 'Keep sharing when closed'}
          onPress={() => (whenClosed ? void go(() => closed.answer(me.id, space.id, false)) : router.push(`/family/closed?space=${space.id}`))} />}
        {guardian && me.place && <TextButton title={space.home ? 'Move home here' : 'Home is here'} onPress={() => void go(() => family.setHome(space.id, me.place!), onClose)} />}
        {(space.role === 'adult' || space.role === 'guardian') && <TextButton plain title={asking ? `Yes, leave ${space.name}` : 'Leave this family'} onPress={() => (asking ? void go(() => family.leave(space.id, me.id), onClose) : setAsking(true))} />}
      </View>
      <ErrorText>{error}</ErrorText>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button ghost grow={1} title={me.pauseLocked || until ? 'Close' : 'Cancel'} onPress={onClose} />
        {!me.sharing ? <Button grow={1.6} title="Share where I am" onPress={() => router.push(`/family/share?space=${space.id}`)} />
          : until ? <Button grow={1.6} busy={busy} title="Share again now" onPress={() => void go(() => family.pause(space.id, me.id, 0), onClose)} />
          : !me.pauseLocked && <Button grow={1.6} busy={busy} title={`Pause for ${hours} ${hours === 1 ? 'hour' : 'hours'}`} onPress={() => void go(() => family.pause(space.id, me.id, hours), onClose)} />}
      </View>
    </Panel>
  );
}
