import { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import type { TrainAlert } from '@zia/shared';
import { bus } from '../../../src/bus/store';
import { byCode } from '../../../src/maps/countries';
import { Line, Lines, Place } from '../../../src/parts';
import { P } from '../../../src/paths';
import { around } from '../../../src/rails/rails';
import { Badge } from '../../../src/rails/Station';
import { rails, useRails } from '../../../src/rails/store';
import { Ic } from '../../../src/sos/parts';
import { useTheme } from '../../../src/theme';
import { Body, Button, Chevron, Switcher } from '../../../src/ui';

// The metro and tram lines around the middle of the map this lies over
export default function Trains() {
  const { c } = useTheme();
  const { lon, lat, name } = useLocalSearchParams<{ lon?: string; lat?: string; name?: string }>();
  const { cc, rails: r, on, failed } = useRails();
  const [alert, setAlert] = useState<TrainAlert | null>();
  useEffect(() => { if (cc) void bus.alert(cc).then(setAlert); }, [cc]);
  const at = { lon: Number(lon), lat: Number(lat) };
  const all = r && Number.isFinite(at.lon) && Number.isFinite(at.lat) ? around(r, at) : [];
  const hit = new Set(alert?.parts.map((p) => p.line)); // named as in trains.json, which these files keep
  return (
    <Place title="Trains" note={name || (cc ? byCode.get(cc)?.name : undefined)}>
      <Lines><Line icon={P.train} title="All lines on the map" end={<Switcher label="All lines on the map" value={on} onChange={(v) => rails.show(v)} />} /></Lines>
      {all.length ? (
        <Lines>
          {all.map((e) => {
            const bad = e.ways.some((w) => hit.has(w.id));
            return <Line key={e.line} face={<Badge mark={e} />} title={e.name} note={bad ? 'Disrupted' : undefined} label={[e.no, e.name, bad && 'disrupted'].filter(Boolean).join(', ')}
              end={bad ? <Ic path={P.warn} color={c.glowText} size={20} /> : <Chevron />} onPress={() => router.push(`/trains/${e.line}`)} />;
          })}
        </Lines>
      ) : failed ? <><Body mute>The lines can’t be reached right now.</Body><Button ghost title="Try again" onPress={() => { if (cc) void rails.open(cc); }} /></>
        : <Body mute>{r ? 'No train lines around here. Move the map to another city.' : 'Getting the lines.'}</Body>}
    </Place>
  );
}
