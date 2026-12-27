import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { BusLine, BusStop, Riding, Space } from '@zia/shared';
import type { Found } from '../bus/notice';
import { noticing, ridesClosed } from '../bus/noticing';
import { nearHome, way } from '../bus/ride';
import { arrivals, fetchWay, rider, useRider, useWaiting, wayOf } from '../bus/rider';
import { goingTo, heardLately, rows } from '../bus/say';
import { bus, useBus } from '../bus/store';
import { avatarOf } from '../family/avatars';
import { useClosed } from '../family/closedStore';
import { Face } from '../family/Face';
import type { Person } from '../family/family';
import { ago, byBus, clock, list, nameOf, paused } from '../family/say';
import { useTheme } from '../theme';
import { Button, TextButton, Toggle } from '../ui';
import { Number } from './BusSheets';
import { Panel } from './FamilySheets';

// "Are you on bus 14?": nothing is shared before the yes. `found`: Zia noticed it by itself
export function BoardSheet({ line, stop, found, spaces, people, me, room, onClose, onBoard }: {
  line: Pick<BusLine, 'no' | 'to' | 'says'>; stop: BusStop; found?: Found; spaces: Space[]; people: Record<string, Person[]>; me: string | null; room: number; onClose: () => void; onBoard: () => void;
}) {
  const { c, fonts } = useTheme();
  const s = useBus();
  const closed = useClosed();
  const whenClosed = !!closed.on.length && !!closed.allowed && !!ridesClosed(); // then the ride goes on without the app
  const w = found ? found.way : s.routes ? way(s.routes, s.stops, line, stop.code) : null;
  const home = spaces.find((x) => x.home && !x.ends)?.home ?? null;
  const [chosen, setChosen] = useState<string | null | undefined>(undefined); // undefined: not touched yet
  const [choosing, setChoosing] = useState(false);
  const [always, setAlways] = useState(false);
  useEffect(() => { void bus.route(); }, []);
  const off = chosen === undefined ? (w && nearHome(w, home)) : chosen;
  const mine = spaces.map((x) => ({ x, p: people[x.id]?.find((p) => p.id === me) }));
  const seen = mine.filter(({ p }) => p?.sharing && !paused(p, Date.now())).map(({ x }) => x.name);
  const until = mine.map(({ p }) => p && paused(p, Date.now())).find(Boolean);
  const strong = { color: c.ink, fontFamily: fonts.bold, fontSize: 15 } as const;
  const small = { color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 } as const;
  const part = { borderTopWidth: 1, borderColor: c.line, paddingTop: 12, gap: 2 } as const;
  const offName = w?.stops.find((x) => x.code === off)?.name;

  if (choosing && w) return (
    <Panel onClose={() => setChoosing(false)}>
      <Text accessibilityRole="header" style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 19 }}>Where do you get off?</Text>
      <ScrollView accessibilityRole="radiogroup" style={{ maxHeight: room, flexGrow: 0 }}>
        {[null, ...w.stops.slice(1)].map((x) => (
          <Pressable key={x?.code ?? '-'} accessibilityRole="radio" accessibilityState={{ checked: (x?.code ?? null) === off }} onPress={() => { setChosen(x?.code ?? null); setChoosing(false); }}
            style={({ pressed }) => ({ minHeight: 50, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: x ? 1 : 0, borderColor: c.line, opacity: pressed ? 0.6 : 1 })}>
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={strong}>{x?.name ?? 'I don’t know yet'}</Text>
              {x && <Text numberOfLines={1} style={small}>{x.road}</Text>}
            </View>
            {(x?.code ?? null) === off && <Text style={{ color: c.accentText, fontFamily: fonts.bold, fontSize: 13 }}>Chosen</Text>}
          </Pressable>
        ))}
      </ScrollView>
    </Panel>
  );
  return (
    <Panel onClose={onClose}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Number no={line.no} live />
        <View style={{ flex: 1, gap: 2 }}>
          <Text accessibilityRole="header" style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 21 }}>Are you on {byBus(line.no)}?</Text>
          <Text style={small}>{found ? 'Your phone is moving with it. ' : ''}From {stop.name}{w ? `, towards ${line.says ?? w.stops.at(-1)!.name}` : ''}</Text>
        </View>
      </View>
      <View style={[part, { flexDirection: 'row', alignItems: 'center', gap: 12 }]}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={strong}>Getting off at</Text>
          <Text style={small}>{w ? offName ?? 'I don’t know yet' : s.routesFailed || s.routes ? 'The stops of this bus are not available. Your family still sees which bus it is.' : 'Getting the stops of this bus.'}</Text>
        </View>
        {w ? <TextButton title={offName ? 'Change' : 'Choose'} onPress={() => setChoosing(true)} /> : s.routesFailed && <TextButton title="Try again" onPress={() => void bus.route()} />}
      </View>
      <View style={part}>
        <Text style={strong}>{seen.length ? `${list(seen)} will see` : until ? 'Your location is paused' : 'You’re not sharing with your family'}</Text>
        <Text style={small}>{seen.length ? 'The bus, the next stop and when you should arrive. It ends when you get off.' + (whenClosed ? '' : ' Keep Zia open for the times to stay right.')
          : until ? `Nobody would see your ride. Sharing starts again at ${clock(until)}.` : 'Your ride goes where your location goes, so nobody would see it.'}</Text>
      </View>
      {found && !!seen.length && <View style={part}><Toggle label="Always share my rides" note="Zia asks only when it is not sure. You can turn it off any time." value={always} onChange={setAlways} /></View>}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button ghost grow={1} title={seen.length ? 'Not on it' : 'Close'} onPress={onClose} />
        {seen.length ? <Button grow={1.4} title="Yes, share ride" onPress={() => { if (found) noticing.yes(found, off, always); else rider.start({ cc: s.cc!, no: line.no, from: stop.code, off }, w); onBoard(); }} />
          : !until && !!spaces[0] && <Button grow={1.4} title="Start sharing" onPress={() => router.push(`/family/share?space=${spaces[0]!.id}`)} />}
      </View>
    </Panel>
  );
}

function Steps({ ride, now, fresh }: { ride: Riding; now: number; fresh: boolean }) {
  const { c, fonts } = useTheme();
  const { stops } = useBus();
  const all = rows(ride, (code) => stops.find((s) => s.code === code)?.name, now, fresh);
  return (
    <View>
      {all.map((r, i) => (
        <View key={r.kind} accessible style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 38 }}>
          <View style={{ width: 16, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' }}>
            {i > 0 && <View style={{ position: 'absolute', top: 0, height: '50%', width: 3, backgroundColor: i === 1 ? c.line : c.accent }} />}
            {i < all.length - 1 && <View style={{ position: 'absolute', bottom: 0, height: '50%', width: 3, backgroundColor: i ? c.accent : c.line }} />}
            <View style={{ width: 14, height: 14, borderRadius: 7, borderWidth: 3, borderColor: r.kind === 'past' ? c.line : c.accent, backgroundColor: r.kind === 'next' || ride.done && r.kind === 'last' ? c.accent : c.card }} />
          </View>
          <Text numberOfLines={1} style={{ flex: 1, color: r.kind === 'past' ? c.mute : c.ink, fontFamily: r.kind === 'past' ? fonts.semibold : fonts.bold, fontSize: 15 }}>{r.text}</Text>
          <Text style={{ color: c.mute, fontFamily: fonts.medium, fontSize: 14, fontVariant: ['tabular-nums'] }}>{r.when}</Text>
        </View>
      ))}
    </View>
  );
}

// What the family sees, and the same for the one who rides
export function RideCard({ person: p, ride, space, me, now, follow, onFollow, onPlain, onClose }: {
  person: Person; ride: Riding; space: Space; me: boolean; now: number; follow: boolean; onFollow: () => void; onPlain: () => void; onClose: () => void;
}) {
  const { c, fonts } = useTheme();
  const s = useBus();
  const own = useRider();
  const waits = useWaiting()[p.id] === ride.on;
  const w = (me && own.way) || wayOf(ride);
  useEffect(() => { void fetchWay(ride.cc, p.place); }, [ride.cc]);
  const fresh = me || heardLately(ride, now);
  const name = nameOf(p);
  const stop = s.stops.find((x) => x.code === ride.off);
  const home = !!w && !!ride.off && !space.ends && nearHome(w, space.home) === ride.off;
  const title = me && ride.done ? 'You have arrived' : me ? `You’re on ${byBus(ride.no)}` : ride.done ? `${name} got off ${byBus(ride.no)}` : `${name} is on ${byBus(ride.no)}`;
  return (
    <Panel onClose={onClose}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Face id={avatarOf(p)} size={54} />
        <View style={{ flex: 1, gap: 2 }} accessibilityLiveRegion="polite">
          <Text accessibilityRole="header" numberOfLines={2} style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 19 }}>{title}</Text>
          <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 }}>{ride.done ? `At ${clock(ride.offAt ?? ride.at)}` : goingTo(ride, stop?.name, home, w?.stops.at(-1)!.name)}</Text>
        </View>
        {!ride.done && (fresh ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.accent }} />
            <Text style={{ color: c.accentText, fontFamily: fonts.bold, fontSize: 13 }}>Live</Text>
          </View>
        ) : <Text style={{ color: c.mute, fontFamily: fonts.semibold, fontSize: 13 }}>{ago(now - ride.at)}</Text>)}
      </View>
      <Steps ride={ride} now={now} fresh={fresh} />
      {!me && !fresh && !ride.done && <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13, lineHeight: 19 }}>{name}’s phone has been quiet for a while, so the time is a guess.</Text>}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {me ? <>
          <Button ghost grow={1} title={ride.done ? 'Your sharing' : 'Pause sharing'} onPress={onPlain} />
          {!!own.ride && <Button grow={1} title="I got off" onPress={() => { noticing.no(); onClose(); }} />}
        </> : <>
          {!!p.place && <Button ghost grow={1} title={follow ? 'Stop following' : 'Follow'} onPress={onFollow} />}
          {!ride.done && !!ride.off && <Button ghost={waits} grow={1.35} title={waits ? 'Don’t tell me' : 'Tell me at arrival'} onPress={() => arrivals.wait(p.id, ride.on)} />}
        </>}
      </View>
      <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13, lineHeight: 19, textAlign: 'center' }}>
        {me ? (ride.done ? 'Your family sees this for 10 minutes.' : 'Your family can see this ride. It ends by itself when you arrive.') : waits ? `Zia tells you when ${name} arrives, while Zia is open.` : `${name} can see that you looked.`}
      </Text>
      {!me && <View style={{ alignItems: 'center' }}><TextButton title={`More about ${name}`} onPress={onPlain} /></View>}
    </Panel>
  );
}
