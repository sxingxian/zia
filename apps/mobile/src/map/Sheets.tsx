import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { firstTown, full, type Listed } from '../maps/countries';
import { maps, useMaps } from '../maps/maps';
import { amount, mb } from '../maps/pack';
import { useTheme } from '../theme';
import { Button, TextButton } from '../ui';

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

// Going somewhere new: what is on its way for the place in view. Nothing when all is here.
export function Arriving({ place, onStop }: { place: string; onStop: () => void }) {
  const s = useMaps();
  if (!s.queue.some((i) => !i.done)) return null;
  const share = s.total ? s.got / s.total : 0;
  const of = amount(s.got, s.total);
  const again = <TextButton plain title="Try again" onPress={() => void maps.resume()} />;
  switch (s.status) {
    case 'wifi': return <Sheet title={place} note="More map is waiting for Wi-Fi" end={<TextButton title="Use mobile data" onPress={() => void maps.resume(true)} />} share={share} />;
    case 'offline': return <Sheet title={place} note="You’re offline. The rest arrives when you’re back." end={again} share={share} />;
    case 'full': return <Sheet title="Your phone is full" note={`Free up ${mb(s.short)} to see more here.`} end={again} />;
    case 'error': return <Sheet title={place} note="The rest of this map didn’t arrive." end={again} share={share} />;
    case 'paused': return <Sheet title={place} note={`Downloads are paused at ${of}`} end={<TextButton title="Resume" onPress={() => void maps.resume()} />} share={share} />;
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
  const t = firstTown(country, home && { ...home, mb: 0 });
  return <Sheet title={full(country)} note={`${t.name} first, ${mb(t.mb * 1e6)}`}
    end={<TextButton title="Download" label={`Download ${country.name}`} onPress={() => void maps.add(country.code, country.name, { name: t.name, lon: t.lon, lat: t.lat })} />} />;
}

// The map ends at a country that is not on the phone
export function Edge({ country, at, onClose }: { country: Listed; at: { lon: number; lat: number }; onClose: () => void }) {
  const s = useMaps();
  const { c, fonts, radius } = useTheme();
  if (s.countries[country.code]) return <Arriving place={country.name} onStop={() => void maps.remove(country.code)} />;
  const t = firstTown(country, { name: '', ...at, mb: 0 });
  return (
    <View accessibilityLiveRegion="polite" style={{ backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: radius.md, padding: 16, gap: 14, maxWidth: 480, width: '100%', alignSelf: 'center' }}>
      <View style={{ gap: 4 }}>
        <Text style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 17 }}>{full(country)} isn’t on this phone</Text>
        <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 }}>Download it to keep going. The area around {t.name} comes first.</Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button ghost grow={1} title="Not now" onPress={onClose} />
        <Button grow={1.4} title={`Download, ${mb(t.mb * 1e6)}`} onPress={() => void maps.add(country.code, country.name, { name: t.name, lon: t.lon, lat: t.lat })} />
      </View>
    </View>
  );
}

// The country's list of files is still on its way
export function Opening({ name }: { name?: string }) {
  const { status } = useMaps();
  const note = { wifi: 'Waiting for Wi-Fi.', offline: 'You’re offline. It starts when you’re back.', full: 'Your phone is full.', error: 'The download didn’t work.', paused: 'The download is paused.', idle: 'Opening the map.', running: 'Getting the map ready.' }[status];
  return <Sheet title={name ?? 'Your map'} note={note} end={status === 'idle' ? undefined : <TextButton title="See" label="See the download" onPress={() => router.push('/maps/progress')} />} />;
}
