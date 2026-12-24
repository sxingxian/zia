import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { byCode } from '../../../src/maps/countries';
import { LIMITS, UNUSED_DAYS, WHOLE_MAX, type Country } from '../../../src/maps/engine';
import { maps, useMaps } from '../../../src/maps/maps';
import { amount, mb } from '../../../src/maps/pack';
import { useTheme } from '../../../src/theme';
import { Body, Button, Card, Label, Row, Screen, TextButton, Title, Toggle } from '../../../src/ui';

const DAY = 86_400_000;
const SOON = 14; // days of warning before an unused map goes
const day = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

export default function MapsOnThisPhone() {
  const s = useMaps();
  const { c, fonts } = useTheme();
  const [limits, setLimits] = useState(false);
  const bytes: Record<string, number> = {};
  for (const b of Object.values(s.blocks)) bytes[b.cc] = (bytes[b.cc] ?? 0) + b.bytes;
  const used = Object.values(bytes).reduce((a, b) => a + b, 0);
  const shades = [c.accent, c.glow, c.mute];
  const list = Object.entries(s.countries).sort(([a], [b]) => Number(b === s.home) - Number(a === s.home));

  function row([cc, k]: [string, Country]) {
    const have = bytes[cc] ? mb(bytes[cc]) : 'Not downloaded yet';
    if (cc === s.home) {
      const whole = (byCode.get(cc)?.mb ?? Infinity) * 1e6;
      const offer = !k.all && whole <= WHOLE_MAX;
      return <Row key={cc} title={k.name} note={bytes[cc] ? `Home, ${have}. Always kept.` : 'Home. Not downloaded yet.'} end={
        offer ? <TextButton title={`Get all, ${mb(whole)}`} label={`Download all of ${k.name}`} onPress={() => { void maps.addAll(cc); router.push('/maps/progress'); }} />
          : <TextButton title="Change" label="Change home" onPress={() => router.push('/maps/start')} />} />;
    }
    const goes = k.used + UNUSED_DAYS * DAY;
    const soon = goes - Date.now() < SOON * DAY;
    return <Row key={cc} title={k.name} note={soon ? `${have}. Not opened since ${day(k.used)}, so it goes on ${day(goes)}.` : have} end={
      soon ? <TextButton title="Keep" label={`Keep ${k.name}`} onPress={() => void maps.keep(cc)} />
        : <TextButton plain title="Remove" label={`Remove ${k.name}`} onPress={() => void maps.remove(cc)} />} />;
  }

  return (
    <Screen footer={<Button ghost grow={1} title="Done" onPress={() => router.replace('/home')} />}>
      <Label>Settings</Label>
      <Title>Maps on this phone</Title>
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

      {s.status !== 'idle' && <Row title={s.status === 'running' ? 'Downloading' : 'Download waiting'} note={s.total ? amount(s.got, s.total) : undefined}
        end={<TextButton title="See" label="See the download" onPress={() => router.push('/maps/progress')} />} />}
      <View style={{ gap: 8 }}>{list.map(row)}</View>
      {s.home ? <Button ghost title="Add a country" onPress={() => router.push('/maps/start?add=1')} />
        : <Button title="Choose your home map" onPress={() => router.push('/maps/start')} />}

      <Toggle label="Download on Wi-Fi only" value={s.prefs.wifiOnly} onChange={(wifiOnly) => void maps.setPrefs({ wifiOnly })} />
      <Toggle label="Keep maps up to date" note="New versions come out monthly" value={s.prefs.autoUpdate} onChange={(autoUpdate) => void maps.setPrefs({ autoUpdate })} />
      <Body mute>A map you don’t open for {UNUSED_DAYS} days is removed. Your home country stays.</Body>
      <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18 }}>Map data © OpenStreetMap contributors. Town names from GeoNames.</Text>
    </Screen>
  );
}
