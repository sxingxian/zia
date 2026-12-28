import { useEffect, useState } from 'react';
import { Image, Linking, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { LOOKS, suggestedNow } from '../../../src/map/ChooseMap';
import { byCode, countryAt, groupOf, sizeOf, hasFlat } from '../../../src/maps/countries';
import { useFamily } from '../../../src/family/store';
import { nameOf } from '../../../src/family/say';
import { LIMITS, UNUSED_DAYS, WHOLE_MAX, updates, type Country } from '../../../src/maps/engine';
import { maps, useMaps } from '../../../src/maps/maps';
import { amount, made, mb } from '../../../src/maps/pack';
import { APP } from '../../../src/version';
import { AREAS } from '../../../src/roads/roads';
import { roads, useRoads } from '../../../src/roads/store';
import { Place } from '../../../src/parts';
import { useTheme } from '../../../src/theme';
import { Body, Button, Card, Row, TextButton, Toggle } from '../../../src/ui';

const DAY = 86_400_000;
const SOON = 14; // days of warning before an unused map goes
const day = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

export default function MapsOnThisPhone() {
  const s = useMaps();
  const { c, fonts, radius, scheme } = useTheme();
  const look = s.prefs.look ?? 'full';
  const [limits, setLimits] = useState(false);
  const { held } = useRoads();
  useEffect(() => void roads.open(), []);
  const bytes: Record<string, number> = {};
  for (const b of Object.values(s.blocks)) bytes[b.cc] = (bytes[b.cc] ?? 0) + b.bytes;
  const used = Object.values(bytes).reduce((a, b) => a + b, 0);
  // whose last place is where: those maps stay
  const f = useFamily();
  const there: Record<string, Set<string>> = {};
  for (const p of Object.values(f.people).flat()) {
    const cc = p.id !== f.me && p.place && countryAt(p.place)?.code;
    if (cc) (there[cc] ??= new Set()).add(nameOf(p));
  }
  const news = updates(s);
  const ready = (cc: string) => !!news?.codes.includes(cc) || !!s.countries[cc]?.whole;
  const shades = [c.accent, c.glow, c.mute];
  const list = Object.entries(s.countries).sort(([a], [b]) => Number(b === s.home) - Number(a === s.home));

  function row([cc, k]: [string, Country], inside?: boolean) {
    const have = bytes[cc] ? mb(bytes[cc]) : 'Not downloaded yet';
    if (cc === s.home) {
      const listed = byCode.get(cc), whole = listed ? sizeOf(listed, look) : Infinity;
      const offer = !k.all && whole <= WHOLE_MAX;
      return <Row key={cc} inside={inside} title={k.name} note={bytes[cc] ? `Home, ${have}. ${ready(cc) ? 'New map out.' : 'Always kept.'}` : 'Home. Not downloaded yet.'} end={
        offer ? <TextButton title={`Get all, ${mb(whole)}`} label={`Download all of ${k.name}`} onPress={() => { void maps.addAll(cc); router.push('/maps/progress'); }} />
          : <TextButton title="Change" label="Change home" onPress={() => router.push('/maps/start')} />} />;
    }
    const who = [...(there[cc] ?? [])];
    if (who.length || s.family?.includes(cc)) {
      const name = who.length === 1 ? `${who[0]} is` : who.length === 2 ? `${who.join(' and ')} are` : who.length ? `${who.length} of your family are` : 'Someone in your family was';
      return <Row key={cc} inside={inside} title={k.name} note={`${have}. ${name} here, so it stays.`} end={<TextButton plain title="Remove" label={`Remove ${k.name}`} onPress={() => void maps.remove(cc)} />} />;
    }
    const goes = k.used + UNUSED_DAYS * DAY;
    const soon = goes - Date.now() < SOON * DAY;
    return <Row key={cc} inside={inside} title={k.name} note={soon ? `${have}. Not opened since ${day(k.used)}, so it goes on ${day(goes)}.` : ready(cc) ? `${have}. New map out.` : have} end={
      soon ? <TextButton title="Keep" label={`Keep ${k.name}`} onPress={() => void maps.keep(cc)} />
        : <TextButton plain title="Remove" label={`Remove ${k.name}`} onPress={() => void maps.remove(cc)} />} />;
  }

  return (
    <Place title="Maps on this phone">
      {!!s.home && (
        <View style={{ borderRadius: radius.md, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, overflow: 'hidden' }}>
          <Image source={LOOKS[look][scheme === 'dark' ? 'night' : 'day']} style={{ width: '100%', height: 140 }} />
          <View style={{ paddingHorizontal: 16 }}>
            <Row inside title={LOOKS[look].name} note={suggestedNow(s.fit, hasFlat(Object.keys(s.countries))) === look ? 'Suggested for this phone' : LOOKS[look].note} end={<TextButton title="Change map" onPress={() => router.push('/maps/look')} />} />
          </View>
        </View>
      )}
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 16 }}>{used ? mb(used) : '0 MB'} used of {mb(s.prefs.limit)}</Text>
          <TextButton title={limits ? 'Close' : 'Limit'} label="Change the storage limit" onPress={() => setLimits(!limits)} />
        </View>
        <View style={{ height: 10, borderRadius: 5, overflow: 'hidden', flexDirection: 'row', gap: 2, backgroundColor: c.line }}>
          {list.map(([cc], i) => bytes[cc] ? <View key={cc} style={{ width: `${Math.min(100, (bytes[cc] / s.prefs.limit) * 100)}%`, backgroundColor: shades[i % 3] }} /> : null)}
        </View>
        {limits && (
          <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: 8 }}>
            {LIMITS.map((n) => {
              const on = n === s.prefs.limit;
              return (
                <Pressable key={n} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => void maps.setPrefs({ limit: n })}
                  style={{ flex: 1, minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: on ? c.accent : c.line, backgroundColor: on ? c.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: on ? c.accentInk : c.ink, fontFamily: fonts.bold, fontSize: 14 }}>{mb(n)}</Text>
                </Pressable>
              );
            })}
          </View>
        )}
        <Body mute>The least used parts go first when it is full. Home stays.</Body>
      </Card>

      {news && !(news.began && s.status === 'full') ? (
        <View style={{ borderRadius: 16, borderWidth: 1, borderColor: c.accent, backgroundColor: c.card, paddingHorizontal: 16 }}>
          <Row inside title={!news.began || s.status === 'wifi' ? `${news.codes.length === 1 ? '1 update' : `${news.codes.length} updates`}, ${news.began ? '' : 'about '}${mb(news.bytes)}` : `${s.status === 'running' ? 'Updating' : 'Update waiting'}, ${amount(s.got, s.total)}`}
            note={s.status === 'running' && news.began ? 'You can keep using the map' : s.prefs.autoUpdate && s.prefs.wifiOnly && !s.paused ? 'Comes by itself on Wi-Fi' : 'The maps you have still work'}
            end={news.began && s.status === 'running' ? <TextButton plain title="Pause" label="Pause the update" onPress={() => void maps.pause()} />
              : news.began && s.paused ? <TextButton title="Resume" label="Resume the update" onPress={() => void maps.resume()} />
              : <TextButton title="Update now" onPress={() => void maps.updateNow()} />} />
          {news.began && s.status === 'running' && <View style={{ height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: c.line, marginBottom: 14 }}><View style={{ width: `${s.total ? (s.got / s.total) * 100 : 0}%`, height: 8, borderRadius: 4, backgroundColor: c.accent }} /></View>}
        </View>
      ) : s.status !== 'idle' && <Row title={s.status === 'running' ? 'Downloading' : 'Download waiting'} note={s.total ? amount(s.got, s.total) : undefined}
        end={<TextButton title="See" label="See the download" onPress={() => router.push('/maps/progress')} />} />}
      <View style={{ gap: 8 }}>
        {list.map((x) => {
          const g = groupOf(x[0]);
          if (!g) return row(x);
          const states = list.filter(([cc]) => groupOf(cc)?.group === g.group);
          if (states[0] !== x) return null; // shown with the first of them
          const all = states.reduce((n, [cc]) => n + (bytes[cc] ?? 0), 0);
          return (
            <View key={g.group} style={{ borderRadius: 16, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, paddingHorizontal: 16 }}>
              <Row inside title={g.name} note={`${states.length} ${states.length === 1 ? 'state' : 'states'}${all ? `, ${mb(all)}` : ''}`}
                end={<TextButton title="Add a state" label={`Add a state of ${g.name}`} onPress={() => router.push(`/maps/start?add=1&group=${g.group}`)} />} />
              {states.map((y) => <View key={y[0]} style={{ borderTopWidth: 1, borderColor: c.line }}>{row(y, true)}</View>)}
            </View>
          );
        })}
      </View>
      {AREAS.map((a) => held[a.code] && (
        <Row key={a.code} title={`Roads of ${a.name}`} note={`${mb(held[a.code]!.bytes)}, for directions`} end={<TextButton plain title="Remove" label={`Remove the roads of ${a.name}`} onPress={() => void roads.remove(a.code)} />} />
      ))}
      {s.home ? <Button ghost title="Add a map" onPress={() => router.push('/maps/start?add=1')} />
        : <Button title="Choose your home map" onPress={() => router.push('/maps/start')} />}

      <Card>
        <Toggle label="Download on Wi-Fi only" note="Mobile data is used only when you say so" value={s.prefs.wifiOnly} onChange={(wifiOnly) => void maps.setPrefs({ wifiOnly })} />
        <View style={{ height: 1, backgroundColor: c.line }} />
        <Toggle label="Keep maps up to date" note="New versions come by themselves" value={s.prefs.autoUpdate} onChange={(autoUpdate) => void maps.setPrefs({ autoUpdate })} />
      </Card>
      <Body mute>A map you don’t open for {UNUSED_DAYS} days is removed. Your home map stays.</Body>
      <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18 }}>{[APP, ...list.flatMap(([, k]) => (k.version ? [`${k.name}: map of ${made(k.version)}`] : []))].join('. ')}.</Text>
      <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18 }}>Map data © OpenStreetMap contributors. Town names from GeoNames.</Text>
      {!!s.countries.SG?.version && ( // the notice this licence asks for; a map's version starts with the day its data was fetched
        <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18 }}>
          Singapore’s map contains information from LTA Lane Marking, LTA Kerb Line, LTA Bus Stop, LTA Traffic Signal Aspect, URA Master Plan 2019 Land Use, HDB Property Information and HDB Car Parks Outlines accessed on {s.countries.SG.version.split('-')[0]} from data.gov.sg, which is made available under the terms of the{' '}
          <Text accessibilityRole="link" onPress={() => void Linking.openURL('https://data.gov.sg/open-data-licence').catch(() => undefined)} style={{ color: c.accentText, fontFamily: fonts.semibold }}>Singapore Open Data Licence version 1.0</Text>.
        </Text>
      )}
    </Place>
  );
}
