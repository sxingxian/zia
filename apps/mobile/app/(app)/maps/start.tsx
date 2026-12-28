import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import * as Location from 'expo-location';
import { countries, countryAt, firstTown, full, sizeOf, groupOf, guess, hasFlat, listed, nearest, search, statesOf, type Group, type Listed, type Town } from '../../../src/maps/countries';
import { maps, useMaps } from '../../../src/maps/maps';
import { ChooseMap, useSuggested } from '../../../src/map/ChooseMap';
import { km, mb, type Look } from '../../../src/maps/pack';
import { Body, Button, Chevron, ErrorText, Field, Label, Row, Screen, TextButton, Title, Toggle } from '../../../src/ui';

const SHOWN = 4; // suggestions before searching

// Choose the home country and area, or (?add=1) add more maps. ?group=US goes straight to its states.
export default function StartMaps() {
  const { home, prefs } = useMaps();
  const [first] = useState(!home && !prefs.look); // which kind of map is asked together with the first one
  return first ? <First /> : <Start suggest={() => 'full'} />;
}
function First() {
  const { suggested, test } = useSuggested();
  return <View style={{ flex: 1 }}>{test}<Start first suggest={suggested} /></View>;
}

function Start({ first, suggest }: { first?: boolean; suggest: (flat: boolean) => Look | null }) {
  const params = useLocalSearchParams<{ add?: string; group?: string }>();
  const adding = params.add === '1';
  const { countries: held, home: savedHome, prefs } = useMaps();
  const homePlace = savedHome ? held[savedHome]?.places[0] : undefined;
  const [home, setHome] = useState<Listed | undefined>(() => countries.find((c) => c.code === savedHome) ?? (adding ? undefined : guess()));
  const [town, setTown] = useState<Town | undefined>(() => (homePlace ? { mb: 0, light: 0, ...homePlace } : home?.towns[0]));
  const [extra, setExtra] = useState<Listed[]>([]);
  const [q, setQ] = useState('');
  const [choosing, setChoosing] = useState<'country' | 'area' | 'look' | null>(null);
  const [group, setGroup] = useState<Group | null>(() => (adding && groupOf(`${params.group}-`)) || null); // choosing one of its states
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const flat = !!home && hasFlat([...Object.keys(held), home.code, ...extra.map((c) => c.code)]); // the 2D map can be chosen
  const suggested = suggest(flat), look = prefs.look ?? suggested ?? 'full'; // until it is chosen, the likely one
  const size = (t: Town) => mb(sizeOf(t, look));
  const more = useMemo((): (Listed | Group)[] => {
    const free = countries.filter((c) => c.code !== home?.code && !held[c.code] && (prefs.look !== 'flat' || c.flat));
    if (group) return search(q, statesOf(group.group, free));
    if (q.trim()) return listed(q, free).slice(0, 20);
    if (!town) return listed('', free).slice(0, SHOWN);
    return free.map((c) => ({ c, d: km(nearest(c.towns, town), town) })).sort((a, b) => a.d - b.d).slice(0, SHOWN).map((x) => x.c);
  }, [q, home, town, held, group, prefs.look]);
  const mine = group ? statesOf(group.group, extra) : extra;
  const shown = [...mine, ...more.filter((c) => !mine.includes(c as Listed))]; // ticked ones stay in view, on top
  const homes = choosing === 'country' ? (group ? search(q, statesOf(group.group)) : listed(q)) : [];
  const areas = choosing === 'area' && home ? home.towns.filter((t) => search(q, [{ ...home, name: t.name, towns: [] }]).length) : [];
  const total = (as: Look) => (adding || !town ? 0 : sizeOf(town, as)) + extra.reduce((n, c) => n + sizeOf(firstTown(c, town), as), 0);
  const count = extra.length + (!adding && home ? 1 : 0);

  function chooseHome(c: Listed, t = c.towns[0]!) {
    setHome(c); setTown(t); setExtra((x) => x.filter((e) => e !== c)); setQ(''); setChoosing(null); setGroup(null); setError(null);
  }
  function open(g: Group | null) { setGroup(g); setQ(''); setError(null); }

  // The position stays on this phone: it only picks the nearest town's streets.
  async function here() {
    setBusy(true); setError(null);
    try {
      if (!(await Location.requestForegroundPermissionsAsync()).granted) return setError('Zia can’t see your location. Choose your area from the list instead.');
      const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const at = { lon: coords.longitude, lat: coords.latitude };
      const there = countryAt(at);
      const all = choosing === 'area' && home ? [home] : there ? [there] : countries;
      const best = all.map((c) => ({ c, t: nearest(c.towns, at) })).reduce((a, b) => (km(b.t, at) < km(a.t, at) ? b : a));
      if (km(best.t, at) > 200) return setError(choosing === 'area' && home ? `You don’t seem to be in ${home.name}.` : 'There is no map where you are yet.');
      chooseHome(best.c, { ...best.t, ...at, name: best.t.name });
    } catch {
      setError('Your location isn’t available right now. Choose from the list instead.');
    } finally { setBusy(false); }
  }

  async function go(as?: Look) {
    if (!as && first) return setChoosing('look');
    setBusy(true); setError(null);
    try {
      if (as) await maps.setLook(as);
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

  const box = (label: string, inStates: boolean) => (
    <Field label={label} placeholder={inStates ? 'State or city' : 'Country, state or city'} value={q} onChangeText={setQ} autoCorrect={false} />
  );
  const nothing = <Body mute>{q.trim() ? `Nothing found for “${q.trim()}”.` : 'You have every map.'}</Body>;

  if (choosing === 'look') return <ChooseMap label={town ? `Your home map, ${town.name}` : 'Your maps'} suggested={suggested} sizes={{ full: total('full'), light: total('light'), ...(flat ? { flat: total('flat') } : {}) }}
    action={(as) => `Download, ${mb(total(as))}`} busy={busy} error={error} onBack={() => { setChoosing(null); setError(null); }} onPick={go} />;
  if (choosing) {
    const area = choosing === 'area' && home;
    const back = () => { if (group) open(null); else { setChoosing(null); setQ(''); setError(null); } };
    return (
      <Screen key={group?.group ?? choosing} footer={<Button ghost grow={1} title="Back" onPress={back} />}>
        <Label>{group ? group.name : 'Your home map'}</Label>
        <Title>{area ? `Where in ${home.name}?` : group ? 'Which state is home?' : 'Which country is home?'}</Title>
        <Button ghost title="Use my location" onPress={here} busy={busy} />
        <ErrorText>{error}</ErrorText>
        {area ? <Field label="Search areas" placeholder="Town or area" value={q} onChangeText={setQ} autoCorrect={false} /> : box(group ? 'Search states' : 'Search', !!group)}
        <View style={{ gap: 8 }}>
          {area ? areas.map((t) => <Row key={t.name} title={t.name} note={`First download ${size(t)}`} onPress={() => chooseHome(home, t)} />)
            : homes.map((c) => ('group' in c ? <States key={c.group} of={c} onPress={() => open(c)} />
              : <Row key={c.code} title={group ? c.name : full(c)} note={`${c.towns[0]!.name} first, ${size(c.towns[0]!)}`} onPress={() => chooseHome(c)} />))}
          {!(area ? areas : homes).length && nothing}
        </View>
      </Screen>
    );
  }

  const list = (
    <View style={{ gap: 8 }}>
      {box(group ? 'Search states' : adding ? 'Search' : 'Add more maps (optional)', !!group)}
      {shown.map((c) => {
        if ('group' in c) return <States key={c.group} of={c} onPress={() => open(c)} />;
        const t = firstTown(c, town);
        return <Row key={c.code} title={group ? c.name : full(c)} note={`${t.name} first, ${size(t)}`} checked={extra.includes(c)}
          onPress={() => setExtra((x) => (x.includes(c) ? x.filter((e) => e !== c) : [...x, c]))} />;
      })}
      {!shown.length && nothing}
    </View>
  );
  const get = (title: string) => <Button grow={2} title={first ? 'Next' : count ? `${title}, ${mb(total(look))}` : title} busy={busy} disabled={adding ? !extra.length : !home || !town} onPress={() => void go()} />;

  if (group) {
    return (
      <Screen key={group.group} footer={<>
        <Button ghost grow={1} title="Back" onPress={() => (params.group ? router.replace('/maps') : open(null))} />
        {get(adding && count ? `Add ${count}` : 'Download')}
      </>}>
        <Label>{adding ? 'Add a map' : 'Your home map'}</Label>
        <Title>{group.name}</Title>
        <Body mute>Tick the states you want. Each is its own map, so you only download what you need.</Body>
        <ErrorText>{error}</ErrorText>
        {list}
      </Screen>
    );
  }

  return (
    <Screen footer={<>
      <Button ghost grow={1} title={adding ? 'Cancel' : 'Not now'} onPress={async () => { if (!adding && !savedHome) await maps.skip(); { if (adding || savedHome) router.replace('/maps'); else router.dismissTo('/map'); }; }} />
      {get('Download')}
    </>}>
      <Label>{adding || savedHome ? 'Maps on this phone' : 'Set up'}</Label>
      <Title>{adding ? 'Add a map' : 'Your home map'}</Title>
      <Body mute>{adding ? 'Zia downloads the main city first, or the part nearest your home.' : 'Zia downloads the map around your home first, and adds more as you look around.'}</Body>
      <ErrorText>{error}</ErrorText>

      {!adding && (
        <View style={{ gap: 8 }}>
          <Label>Home</Label>
          {home && town ? <>
            <Row title={full(home)} note={town.mb ? `First download ${size(town)}, always kept` : 'Always kept'} end={<TextButton title="Change" label="Change home country" onPress={() => setChoosing('country')} />} />
            <Row title={town.name} note="These streets download first" end={<TextButton title="Change" label="Change home area" onPress={() => setChoosing('area')} />} />
          </> : <Row title="Choose your home country" note="Its map is always kept on this phone" onPress={() => setChoosing('country')} />}
        </View>
      )}

      {list}
      <Toggle label="Download on Wi-Fi only" value={prefs.wifiOnly} onChange={(wifiOnly) => void maps.setPrefs({ wifiOnly })} />
    </Screen>
  );
}

// One row for a country that comes in states
function States({ of, onPress }: { of: Group; onPress: () => void }) {
  return <Row title={of.name} note="Choose a state" end={<Chevron />} onPress={onPress} />;
}
