import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import * as Location from 'expo-location';
import { countries, firstTown, guess, nearest, search, type Listed, type Town } from '../../../src/maps/countries';
import { maps, useMaps } from '../../../src/maps/maps';
import { km, mb } from '../../../src/maps/pack';
import { Body, Button, ErrorText, Field, Label, Row, Screen, TextButton, Title, Toggle } from '../../../src/ui';

const SHOWN = 4; // suggestions before searching
const size = (n: number) => mb(n * 1e6);

// Choose the home country and area, or (?add=1) add more countries.
export default function StartMaps() {
  const adding = useLocalSearchParams<{ add?: string }>().add === '1';
  const { countries: held, home: savedHome, prefs } = useMaps();
  const homePlace = savedHome ? held[savedHome]?.places[0] : undefined;
  const [home, setHome] = useState<Listed | undefined>(() => countries.find((c) => c.code === savedHome) ?? (adding ? undefined : guess()));
  const [town, setTown] = useState<Town | undefined>(() => (homePlace ? { mb: 0, ...homePlace } : home?.towns[0]));
  const [extra, setExtra] = useState<Listed[]>([]);
  const [q, setQ] = useState('');
  const [choosing, setChoosing] = useState<'country' | 'area' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const more = useMemo(() => {
    const free = countries.filter((c) => c.code !== home?.code && !held[c.code]);
    if (q.trim()) return search(q, free).slice(0, 20);
    if (!town) return free.slice(0, SHOWN);
    return free.map((c) => ({ c, d: km(nearest(c.towns, town), town) })).sort((a, b) => a.d - b.d).slice(0, SHOWN).map((x) => x.c);
  }, [q, home, town, held]);
  const picked = [...extra.filter((c) => !more.includes(c)), ...more]; // ticked ones stay in view
  const total = (adding ? 0 : town?.mb ?? 0) + extra.reduce((n, c) => n + firstTown(c, town).mb, 0);
  const count = extra.length + (!adding && home ? 1 : 0);

  function chooseHome(c: Listed, t = c.towns[0]!) {
    setHome(c); setTown(t); setExtra((x) => x.filter((e) => e !== c)); setQ(''); setChoosing(null); setError(null);
  }

  // The position stays on this phone: it only picks the nearest town's streets.
  async function here() {
    setBusy(true); setError(null);
    try {
      if (!(await Location.requestForegroundPermissionsAsync()).granted) return setError('Zia can’t see your location. Choose your area from the list instead.');
      const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const at = { lon: coords.longitude, lat: coords.latitude };
      const all = choosing === 'area' && home ? [home] : countries;
      const best = all.map((c) => ({ c, t: nearest(c.towns, at) })).reduce((a, b) => (km(b.t, at) < km(a.t, at) ? b : a));
      if (km(best.t, at) > 200) return setError(choosing === 'area' && home ? `You don’t seem to be in ${home.name}.` : 'There is no map where you are yet.');
      chooseHome(best.c, { ...best.t, ...at, name: best.t.name });
    } catch {
      setError('Your location isn’t available right now. Choose from the list instead.');
    } finally { setBusy(false); }
  }

  async function go() {
    setBusy(true); setError(null);
    try {
      if (!adding && home && town) await maps.add(home.code, home.name, { name: town.name, lon: town.lon, lat: town.lat }, true);
      for (const c of extra) {
        const t = firstTown(c, town);
        await maps.add(c.code, c.name, { name: t.name, lon: t.lon, lat: t.lat });
      }
      router.replace('/maps/progress');
    } catch {
      setError('Couldn’t save that on this phone. Free up some space and try again.');
      setBusy(false);
    }
  }

  if (choosing) {
    const area = choosing === 'area' && home;
    const list = area ? home.towns.filter((t) => search(q, [{ ...home, name: t.name, towns: [] }]).length) : search(q);
    return (
      <Screen footer={<Button ghost grow={1} title="Back" onPress={() => { setChoosing(null); setQ(''); setError(null); }} />}>
        <Label>Your home map</Label>
        <Title>{area ? `Where in ${home.name}?` : 'Which country is home?'}</Title>
        <Button ghost title="Use my location" onPress={here} busy={busy} />
        <ErrorText>{error}</ErrorText>
        <Field label={area ? 'Search areas' : 'Search countries'} placeholder={area ? 'Town or area' : 'Country or city'} value={q} onChangeText={setQ} autoCorrect={false} />
        <View style={{ gap: 8 }}>
          {area
            ? (list as Town[]).map((t) => <Row key={t.name} title={t.name} note={`First download ${size(t.mb)}`} onPress={() => chooseHome(home, t)} />)
            : (list as Listed[]).map((c) => <Row key={c.code} title={c.name} note={`${c.towns[0]!.name} first, ${size(c.towns[0]!.mb)}`} onPress={() => chooseHome(c)} />)}
          {!list.length && <Body mute>Nothing found for “{q.trim()}”.</Body>}
        </View>
      </Screen>
    );
  }

  return (
    <Screen footer={<>
      <Button ghost grow={1} title={adding ? 'Cancel' : 'Not now'} onPress={async () => { if (!adding && !savedHome) await maps.skip(); router.replace(adding || savedHome ? '/maps' : '/home'); }} />
      <Button grow={2} title={count ? `Download, ${size(total)}` : 'Download'} busy={busy} disabled={adding ? !extra.length : !home || !town} onPress={go} />
    </>}>
      <Label>{adding || savedHome ? 'Maps on this phone' : 'Set up'}</Label>
      <Title>{adding ? 'Add a country' : 'Your home map'}</Title>
      <Body mute>{adding ? 'Zia downloads the main city first, or the part nearest your home.' : 'Zia downloads the map around your home first, and adds more as you look around.'}</Body>
      <ErrorText>{error}</ErrorText>

      {!adding && (
        <View style={{ gap: 8 }}>
          <Label>Home</Label>
          {home && town ? <>
            <Row title={home.name} note={town.mb ? `First download ${size(town.mb)}, always kept` : 'Always kept'} end={<TextButton title="Change" label="Change home country" onPress={() => setChoosing('country')} />} />
            <Row title={town.name} note="These streets download first" end={<TextButton title="Change" label="Change home area" onPress={() => setChoosing('area')} />} />
          </> : <Row title="Choose your home country" note="Its map is always kept on this phone" onPress={() => setChoosing('country')} />}
        </View>
      )}

      <View style={{ gap: 8 }}>
        <Field label={adding ? 'Search countries' : 'Add more countries (optional)'} placeholder="Country or city" value={q} onChangeText={setQ} autoCorrect={false} />
        {picked.map((c) => {
          const t = firstTown(c, town);
          return <Row key={c.code} title={c.name} note={`${t.name} first, ${size(t.mb)}`} checked={extra.includes(c)}
            onPress={() => setExtra((x) => (x.includes(c) ? x.filter((e) => e !== c) : [...x, c]))} />;
        })}
        {!picked.length && <Body mute>{q.trim() ? `Nothing found for “${q.trim()}”.` : 'You have every country.'}</Body>}
      </View>
      <Toggle label="Download on Wi-Fi only" value={prefs.wifiOnly} onChange={(wifiOnly) => void maps.setPrefs({ wifiOnly })} />
    </Screen>
  );
}
