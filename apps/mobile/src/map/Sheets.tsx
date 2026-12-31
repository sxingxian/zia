import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { firstTown, full, sizeOf, type Listed } from '../maps/countries';
import { maps, useMaps } from '../maps/maps';
import { awaited, updates } from '../maps/engine';
import { amount, mb } from '../maps/pack';
import { useTheme } from '../theme';
import { Button, TextButton, Toggle } from '../ui';
import { Panel } from './FamilySheets';

// The card at the bottom of the map
export function Sheet({ title, note, end, share, hint }: { title: string; note: string; end?: ReactNode; share?: number; hint?: string }) {
  const { c, fonts, radius } = useTheme();
  return (
    <View accessibilityLiveRegion="polite" style={{ backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: radius.md, padding: 16, gap: 10, maxWidth: 480, width: '100%', alignSelf: 'center' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 17 }}>{title}</Text>
          <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, fontVariant: ['tabular-nums'] }}>{note}</Text>
        </View>
        {end}
      </View>
      {share !== undefined && (
        <View accessibilityRole="progressbar" accessibilityLabel={title} accessibilityValue={{ min: 0, max: 100, now: Math.floor(share * 100) }}
          style={{ height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: c.line }}>
          <View style={{ width: `${share * 100}%`, height: 8, borderRadius: 4, backgroundColor: c.accent }} />
        </View>
      )}
      {!!hint && <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13 }}>{hint}</Text>}
    </View>
  );
}

// Going somewhere new: what is on its way for the place in view. Nothing when all is here. `bare`: part of what is in view is missing.
export function Arriving({ place, bare = false, onStop }: { place: string; bare?: boolean; onStop: () => void }) {
  const s = useMaps();
  if (!awaited(s, bare)) return null;
  const share = s.total ? s.got / s.total : 0;
  const of = s.total ? amount(s.got, s.total) : 'Working out what you need.';
  const again = <TextButton plain title="Try again" onPress={() => void maps.resume()} />;
  switch (s.status) {
    case 'wifi': return <Sheet title={place} note="More map is waiting for Wi-Fi" end={<TextButton title="Use mobile data" onPress={() => void maps.resume(true)} />} share={share} />;
    case 'offline': return <Sheet title={place} note="You’re offline. The rest arrives when you’re back." end={again} share={share} />;
    case 'full': return <Sheet title="Your phone is full" note={`Free up ${mb(s.short)} to see more here.`} end={again} />;
    case 'error': return <Sheet title={place} note="The rest of this map didn’t arrive." end={again} share={share} />;
    case 'paused': return <Sheet title={place} note={s.total ? `Downloads are paused at ${of}` : 'Downloads are paused.'} end={<TextButton title="Resume" onPress={() => void maps.resume()} />} share={share} />;
    default: return s.queue.some((i) => i.seen && !i.done)
      ? <Sheet title={place} note={`Adding ${s.queue.some((i) => i.seen && i.lod === 'street') ? 'streets' : 'the map'}, ${of}`} end={<TextButton plain title="Stop" label="Stop adding this place" onPress={onStop} />} share={share} hint="Keep moving the map. Buildings appear as they arrive." />
      : <Sheet title="Getting your map" note={of} end={<TextButton plain title="See" label="See the download" onPress={() => router.push('/maps/progress')} />} share={share} />;
  }
}

// On the globe: the country in the middle, to open or to download
export function Below({ country, onOpen }: { country: Listed | null; onOpen: (code: string) => void }) {
  const s = useMaps();
  if (!country) return <Sheet title="Open sea" note="Turn the globe to find a country." />;
  const held = s.countries[country.code];
  if (held?.version) return <Sheet title={full(country)} note={country.code === s.home ? 'Home, on this phone' : 'On this phone'} end={<TextButton title="Open" label={`Open ${country.name}`} onPress={() => onOpen(country.code)} />} />;
  if (held) return <Arriving place={country.name} onStop={() => void maps.remove(country.code)} />;
  const home = s.home ? s.countries[s.home]?.places[0] : undefined;
  const t = firstTown(country, home);
  return <Sheet title={full(country)} note={`${t.name} first, ${mb(sizeOf(t, s.prefs.look))}`}
    end={<TextButton title="Download" label={`Download ${country.name}`} onPress={() => void maps.add(country.code, country.name, { name: t.name, lon: t.lon, lat: t.lat })} />} />;
}

// Two buttons under a few words
function Ask({ title, note, no, yes, onNo, onYes }: { title: string; note: string; no: string; yes: string; onNo: () => void; onYes: () => void }) {
  const { c, fonts, radius } = useTheme();
  return (
    <View accessibilityLiveRegion="polite" style={{ backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: radius.md, padding: 16, gap: 14, maxWidth: 480, width: '100%', alignSelf: 'center' }}>
      <View style={{ gap: 4 }}>
        <Text style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 17 }}>{title}</Text>
        <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 }}>{note}</Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button ghost grow={1} title={no} onPress={onNo} />
        <Button grow={1.4} title={yes} onPress={onYes} />
      </View>
    </View>
  );
}
const several = (names: string[]) => (names.length > 2 ? `${names[0]} and ${names.length - 1} more` : names.join(' and '));

// A newer map is out, and this connection or the settings say to ask first
export function Update() {
  const s = useMaps();
  const u = updates(s);
  if (!u) return null;
  const self = s.prefs.autoUpdate && s.prefs.wifiOnly;
  return <Ask title="Your maps have an update" note={`${several(u.codes.map((x) => s.countries[x]?.name ?? 'Roads'))}, ${u.began ? '' : 'about '}${mb(u.bytes)}.${self ? ' It comes by itself on Wi-Fi.' : ''}`}
    no={self ? 'On Wi-Fi' : 'Later'} yes="Update now" onNo={() => void maps.later()} onYes={() => void maps.updateNow()} />;
}
// This phone had trouble with the full map on more than one day. Asked once
export function SlowMap() {
  const { fit } = useMaps();
  const answered = () => maps.setFit({ ...fit, asked: true });
  return <Ask title="Is the map slow?" note="Light 3D moves more easily on this phone. Nothing to download." no="Keep 3D" yes="Use Light 3D"
    onNo={() => void answered()} onYes={() => void answered().then(() => maps.setLook('light'))} />;
}
// It came while the map was open: change it when they say so
export function NewMap({ names, onLater }: { names: string[]; onLater: () => void }) {
  return <Ask title={`${several(names)} ${names.length > 1 ? 'have new maps' : 'has a new map'}`} note="It arrived while you were looking." no="Later" yes="Show it" onNo={onLater} onYes={() => void maps.show()} />;
}

// The map ends at a country that is not on the phone
export function Edge({ country, at, onClose }: { country: Listed; at: { lon: number; lat: number }; onClose: () => void }) {
  const s = useMaps();
  if (s.countries[country.code]) return <Arriving place={country.name} onStop={() => void maps.remove(country.code)} />;
  const t = firstTown(country, at);
  return <Ask title={`${full(country)} isn’t on this phone`} note={`Download it to keep going. The area around ${t.name} comes first.`} no="Not now" yes={`Download, ${mb(sizeOf(t, s.prefs.look))}`}
    onNo={onClose} onYes={() => void maps.add(country.code, country.name, { name: t.name, lon: t.lon, lat: t.lat })} />;
}

// The country's list of files is still on its way
export function Opening({ name }: { name?: string }) {
  const { status } = useMaps();
  const note = { wifi: 'Waiting for Wi-Fi.', offline: 'You’re offline. It starts when you’re back.', full: 'Your phone is full.', error: 'The download didn’t work.', paused: 'The download is paused.', idle: 'Opening the map.', running: 'Getting the map ready.' }[status];
  return <Sheet title={name ?? 'Your map'} note={note} end={status === 'idle' ? undefined : <TextButton title="See" label="See the download" onPress={() => router.push('/maps/progress')} />} />;
}

// What this phone's map leaves out. Nobody else's map changes, and sharing goes on
export function OnMyMap({ event, onChange, onClose }: { event: boolean; onChange: () => void; onClose: () => void }) {
  const { prefs } = useMaps();
  const { c, fonts } = useTheme();
  const set = (p: Partial<typeof prefs>) => { onChange(); void maps.setPrefs(p); };
  return (
    <Panel onClose={onClose}>
      <View style={{ gap: 2 }}>
        <Text accessibilityRole="header" style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 19 }}>Show on my map</Text>
        <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 }}>Only on this phone. Sharing stays as it is.</Text>
      </View>
      <Toggle label={event ? 'People' : 'Family'} note={event ? 'You always show' : 'You, and anyone who sends an SOS, always show'} value={!prefs.hideFamily} onChange={(v) => set({ hideFamily: !v })} />
      <Toggle label="Photos" value={!prefs.hidePhotos} onChange={(v) => set({ hidePhotos: !v })} />
    </Panel>
  );
}

// Moving the map under a photo, to say where it was taken. Null: it is not known where this phone is
export function PlaceSheet({ ready, here, onPut }: { ready: boolean; here: (() => void) | null; onPut: () => void }) {
  const { c, radius } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 10, backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: radius.md, padding: 12, maxWidth: 480, width: '100%', alignSelf: 'center' }}>
      {here && <Button ghost grow={1} title="Where I am" onPress={here} />}
      <Button grow={1.2} title="Put it here" disabled={!ready} onPress={onPut} />
    </View>
  );
}
