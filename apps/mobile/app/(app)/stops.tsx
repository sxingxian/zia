import { useMemo, useState } from 'react';
import { router } from 'expo-router';
import type { BusStop } from '@zia/shared';
import { find } from '../../src/bus/say';
import { bus, useBus } from '../../src/bus/store';
import { Above, Place } from '../../src/parts';
import { search, type Station } from '../../src/rails/rails';
import { Badges } from '../../src/rails/Station';
import { rails, useRails } from '../../src/rails/store';
import { Body, Field, Row } from '../../src/ui';

// Saved stations and bus stops, and a search through all of them. The one tapped opens on the map this lies over.
export default function Stops() {
  const { cc, stops, saved, planned } = useBus();
  const { cc: land, rails: r, saved: kept } = useRails();
  const [q, setQ] = useState('');
  const found = useMemo(() => find(stops, q), [stops, q]);
  const trains = useMemo(() => (r ? search(r, q, null) : []), [r, q]);
  const mine = stops.filter((s) => saved.includes(s.code)), stations = kept.filter((s) => s.cc === land);
  const leave = () => (router.canGoBack() ? router.back() : router.dismissTo('/map'));
  const row = (s: BusStop) => <Row key={s.code} title={s.name} note={planned ? s.road || 'Bus stop' : `${s.road}, stop ${s.code}`} onPress={() => { bus.pick(s.code); leave(); }} />;
  const go = (s: { name: string; lon: number; lat: number }) => { bus.pick(null); rails.pick({ cc: land!, name: s.name, lon: s.lon, lat: s.lat }); leave(); };
  const train = (s: Station) => <Row key={`train ${s.i}`} title={s.name} note="Station" end={<Badges marks={s.marks} />} onPress={() => go(s)} />;
  return (
    <Place title="Find a stop">
      <Field label={planned ? 'Name or number' : 'Name, road or number'} value={q} onChangeText={setQ} placeholder={{ HK: 'Star Ferry', GB: 'Trafalgar Square', MY: 'Larkin Sentral', TW: 'Taipei Main Sta' }[cc ?? ''] ?? 'Victoria St'} autoCorrect={false} maxLength={60} />
      {q.trim() ? (found.length || trains.length ? <>{trains.map(train)}{found.map(row)}</> : <Body mute>{planned ? 'No stop like that around here. Move the map to where you want to go, then search again.' : 'No stop like that. Try the road, or the 5-digit number on the bus stop.'}</Body>)
        : mine.length || stations.length ? <><Above>Saved on this phone</Above>{stations.map((s) => <Row key={`${s.name} ${s.lon}`} title={s.name} note="Station" onPress={() => go(s)} />)}{mine.map(row)}</>
        : <Body mute>Save a stop on the map, and it waits for you here.</Body>}
    </Place>
  );
}
