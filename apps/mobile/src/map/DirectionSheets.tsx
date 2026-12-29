// Directions inside Zia: getting the roads, choosing how to go, the next turn, and being there
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { trainsAt } from '@zia/shared';
import { useBus } from '../bus/store';
import { avatarOf } from '../family/avatars';
import { Face } from '../family/Face';
import type { Person } from '../family/family';
import { ago, byBus, clock, upper } from '../family/say';
import { amount, mb } from '../maps/pack';
import { isLate, isNight, rideOf, timeLeft } from '../roads/rides';
import { samePlace, savePlace, usePlaces } from '../roads/places';
import type { Area } from '../roads/roads';
import { roads, trip, useRoads, useTrip } from '../roads/store';
import type { Goal } from '../roads/trip';
import { metres, minutes, nextStep, type Mode, type Ride, type Step, type Turn, type Way } from '../roads/way';
import { useTheme } from '../theme';
import { ShareLine } from '../trips/Sharing';
import { Button, ErrorText, TextButton } from '../ui';
import { inkOn } from './labels';
import { P } from '../paths';
import { BUS_PATH, Number as BusNumber } from './BusSheets';
import { Panel } from './FamilySheets';

const ICONS = {
  walk: 'M13 2.7a1.8 1.8 0 100 3.6 1.8 1.8 0 000-3.6M9 21l3-6-2.5-3L11 7.5l3 2.5 3 1M12 15l3 2 1 4M11 7.5L8 9l-1 3',
  drive: 'M5 12l1.6-5h10.8L19 12M4 12h16v5H4zM7 17v2M17 17v2M7.5 14.5h.01M16.5 14.5h.01',
  bus: BUS_PATH,
  train: P.train,
  steps: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  loud: 'M4 9.5v5h3.5L12 18V6L7.5 9.5zM15.5 9a4 4 0 010 6M18 6.5a8 8 0 010 11',
  quiet: 'M4 9.5v5h3.5L12 18V6L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5',
  get: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  find: 'M11 4a7 7 0 100 14 7 7 0 000-14M16 16l4.5 4.5',
  home: 'M4 11.5L12 5l8 6.5M6.5 10v9h11v-9',
  star: 'M12 4l2.4 5.1 5.6.7-4.1 3.9 1.1 5.5-5-2.8-5 2.800 1.100-5.500L4 9.800l5.600-.7z',
  warn: 'M12 4L2.8 19.5h18.4zM12 10v4.500M12 17h.01',
  pin: 'M12 21s7-6.2 7-11.5A7 7 0 005 9.5C5 14.8 12 21 12 21zM12 7.2a2.3 2.3 0 100 4.6 2.3 2.3 0 000-4.6',
};
// Drawn for the left; the right ones are the same, turned over
const TURNS: Record<string, string> = {
  ahead: 'M12 20V5M6.5 10.5L12 5l5.5 5.5',
  left: 'M18 20v-7a3 3 0 00-3-3H5M10 5l-5 5 5 5',
  slight: 'M15 20v-5c0-2-1-3.5-2.5-5L7 5M7 11V5h6',
  sharp: 'M17 20V9a3 3 0 00-5.2-2L6 15M6 8.5V15h6.5',
  back: 'M17 20V9a4.5 4.5 0 00-9 0v8M4 13.5L8 17.5l4-4',
  round: 'M12 21v-4M12 17a5 5 0 115-5M14 10l3 2 2-3',
  stairs: 'M4 19h4v-4h4v-4h4V7h4',
  lift: 'M6 4h12v16H6zM9.5 10L12 7.5l2.5 2.5M9.5 14l2.5 2.5 2.5-2.5',
  on: BUS_PATH,
  train: P.train,
  off: BUS_PATH,
  change: 'M4 8.5h15M15 4.5l4 4-4 4M20 15.5H5M9 11.5l-4 4 4 4',
  end: ICONS.pin,
};
function TurnIcon({ turn, size, color }: { turn: Turn | 'change'; size: number; color: string }) {
  const right = /right/i.test(turn);
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" style={right && { transform: [{ scaleX: -1 }] }}>
      <Path d={TURNS[turn.replace(/(Left|Right)$/, '').replace('right', 'left')]!} stroke={color} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}
export function Icon({ name, size = 24, color, full }: { name: keyof typeof ICONS; size?: number; color: string; full?: boolean }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24"><Path d={ICONS[name]} stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill={full ? color : 'none'} /></Svg>;
}
export function Dot({ name, size = 54 }: { name: keyof typeof ICONS; size?: number }) {
  const { c } = useTheme();
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center' }}><Icon name={name} color={c.accentText} /></View>;
}
export function Head({ face, title, note, end }: { face: ReactNode; title: string; note: string; end?: ReactNode }) {
  const { c, fonts } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
      {face}
      <View style={{ flex: 1, gap: 2 }} accessibilityLiveRegion="polite">
        <Text accessibilityRole="header" numberOfLines={2} style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 19 }}>{title}</Text>
        <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 }}>{note}</Text>
      </View>
      {end}
    </View>
  );
}
export function Small({ children }: { children: ReactNode }) {
  const { c, fonts } = useTheme();
  return <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13, lineHeight: 19, textAlign: 'center' }}>{children}</Text>;
}
// The buses at the stop they go to
function useLines() {
  const { times } = useBus();
  const { ways, leg } = useTrip();
  const r = leg % 2 ? undefined : rideOf(ways.bus, leg);
  return r && !r.train ? times[r.stops[0]!.code]?.lines : undefined;
}
const faceOf = (p?: Person) => (p ? <Face id={avatarOf(p)} size={54} /> : <Dot name="pin" />);

// The first time in an area
export function GetRoads({ area, onClose }: { area: Area; onClose: () => void }) {
  const { getting, error } = useRoads();
  const { c } = useTheme();
  return (
    <Panel onClose={onClose}>
      <Head face={<Dot name="get" />} title={`Get the roads of ${area.name}`} note="Then directions work without internet, and nobody learns where you go." />
      {getting && (
        <View style={{ gap: 6 }} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round((getting.got / getting.total) * 100) }}>
          <View style={{ height: 8, borderRadius: 4, backgroundColor: c.line, overflow: 'hidden' }}><View style={{ height: 8, borderRadius: 4, backgroundColor: c.accent, width: `${(getting.got / getting.total) * 100}%` }} /></View>
          <Small>{amount(getting.got, getting.total)}</Small>
        </View>
      )}
      <ErrorText>{error}</ErrorText>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button ghost grow={1} title={getting ? 'Stop' : 'Not now'} onPress={() => { if (getting) void roads.stop(); else onClose(); }} />
        {!getting && <Button grow={1.6} title={error ? 'Try again' : `Get them, ${mb(area.bytes)}`} onPress={() => void roads.fetch(area.code)} />}
      </View>
      <Small>New roads come with your map updates. You can remove them under Maps.</Small>
    </Panel>
  );
}

function Steps({ way, along, room }: { way: Way; along: number; room: number }) {
  const { c, fonts } = useTheme();
  const from = trip.get().going ? nextStep(way, along, trip.get().leg) : 0;
  return (
    <ScrollView style={{ maxHeight: room, flexGrow: 0 }}>
      {way.steps.slice(from).map((s, i) => (
        <View key={s.at + s.text} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 11, borderTopWidth: i ? 1 : 0, borderColor: c.line }}>
          <TurnIcon turn={s.turn} size={24} color={c.accentText} />
          <Text style={{ flex: 1, color: c.ink, fontFamily: fonts.semibold, fontSize: 15, lineHeight: 21 }}>{s.text}</Text>
          {s.at > 0 && <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14 }}>{metres(Math.max(0, s.at - along))}</Text>}
        </View>
      ))}
    </ScrollView>
  );
}

// The star beside a place: kept for the next time
function Save({ place }: { place: Goal }) {
  const { c } = useTheme();
  const on = usePlaces().some((p) => samePlace(p, place));
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={on ? 'Remove from your places' : 'Save to your places'} accessibilityState={{ selected: on }} hitSlop={8}
      onPress={() => void savePlace(place, !on).catch((e: Error) => console.warn('places:', e.message))} style={({ pressed }) => ({ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.5 : 1 })}>
      <Icon name="star" color={on ? c.accentText : c.mute} full={on} />
    </Pressable>
  );
}

const MODES: { mode: Mode; name: string }[] = [{ mode: 'walk', name: 'Walk' }, { mode: 'drive', name: 'Drive' }, { mode: 'bus', name: 'Bus' }];

// A bus or a train by what stands on its front; a train in the colour of its line
export function Badge({ ride, large }: { ride: Ride; large?: boolean }) {
  const { fonts } = useTheme();
  if (!ride.train) return <BusNumber no={ride.no} live small />;
  const { colour } = ride.train;
  return (
    <View style={{ minWidth: large ? 58 : 40, minHeight: large ? 58 : 26, paddingHorizontal: 8, borderRadius: large ? 18 : 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colour }}>
      <Text style={{ color: inkOn(colour), fontFamily: fonts.heavy, fontSize: large ? 22 : 13 }}>{ride.no}</Text>
    </View>
  );
}
const count = (n: number) => `${n} ${n === 1 ? 'stop' : 'stops'}`;
export const placeOf = (name: string, exit: string) => (exit ? `${name}, Exit ${exit}` : name);
const direct = (way: Way) => way.rides?.length === 1 && !way.rides[0]!.train; // one bus all the way

// Seconds and metres on foot in a leg of a way with rides
export function onFoot(way: Way, leg: number) {
  const [before, after] = [way.rides![(leg >> 1) - 1], way.rides![leg >> 1]];
  const seconds = way.steps.filter((s) => (s.leg === leg && s.turn !== 'on' && s.turn !== 'train') || (s.leg === leg - 1 && s.turn === 'off')).reduce((n, s) => n + s.seconds, 0);
  return { seconds, far: (after?.at[0] ?? way.metres) - (before?.at.at(-1) ?? 0) };
}
// All parts of a way with rides
function Legs({ way, to, now, room }: { way: Way; to: string; now: number; room: number }) {
  const { c, fonts } = useTheme();
  const lines = useLines();
  const rides = way.rides!;
  const { leaves, starts } = timeLeft(way, 0, 0, lines, now);
  const walk = (leg: number, name: string) => {
    const { seconds, far } = onFoot(way, leg);
    return seconds >= 20 && far >= 20 ? [{ mark: <Icon name="walk" color={c.mute} />, text: `Walk to ${name}`, note: metres(far), end: minutes(seconds) }] : [];
  };
  const wait = leaves === null ? '' : leaves - now < 60_000 ? ', comes now' : `, comes in ${minutes((leaves - now) / 1000)}`;
  const all = rides.flatMap((r, i) => {
    const [first, last, n] = [r.stops[0]!, r.stops.at(-1)!, r.stops.length - 1];
    const mark = <Badge ride={r} />;
    const on = starts.get(r)!;
    const begin = r.change ? [{ mark: <TurnIcon turn="change" size={24} color={c.mute} />, text: `Change inside ${first.name}`, note: r.leaves === null ? 'Usual walk and wait' : 'Walk and wait', end: minutes(i ? (on - starts.get(rides[i - 1]!)!) / 1000 - rides[i - 1]!.secs.at(-1)! : r.wait) }]
      : walk(i * 2, r.train ? placeOf(first.name, r.train.exits[0]) : first.name);
    return [...begin, ...(direct(way) ? [
      { mark, text: `Get on at ${first.name}`, note: `${count(n)}${wait}`, end: leaves ? clock(on) : '' },
      { mark, text: `Get off at ${last.name}`, note: 'Zia tells you one stop before', end: leaves ? clock(on + r.secs.at(-1)! * 1000) : '' },
    ] : [r.train ? { mark, text: `${r.train.name} to ${last.name}`, note: `${count(n)}, first ${r.stops[1]!.name}${r.train.by ? `, ${r.train.by}` : ''}`, end: clock(on) }
      : { mark, text: `${upper(byBus(r.no))} to ${last.name}`, note: `${count(n)}${i ? ', live times later' : wait}`, end: clock(on) }])];
  });
  return (
    <ScrollView style={{ maxHeight: room, flexGrow: 0 }}>
      {[...all, ...walk(rides.length * 2, to)].map((x, i) => (
        <View key={i + x.text} accessible style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 9, borderTopWidth: i ? 1 : 0, borderColor: c.line }}>
          <View style={{ width: 48, alignItems: 'center' }}>{x.mark}</View>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={2} style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 15, lineHeight: 21 }}>{x.text}</Text>
            <Text numberOfLines={1} style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 }}>{x.note}</Text>
          </View>
          <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, fontVariant: ['tabular-nums'] }}>{x.end}</Text>
        </View>
      ))}
    </ScrollView>
  );
}
// The ways by train and bus to choose from
function Options({ now }: { now: number }) {
  const { rides, ways } = useTrip();
  const lines = useLines();
  const { c, fonts } = useTheme();
  return (
    <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
      {rides.map((w, i) => {
        const on = w === ways.bus;
        const { seconds } = timeLeft(w, 0, 0, on ? lines : undefined, now);
        const changes = w.rides!.length - 1;
        const walks = w.steps.filter((s) => s.turn !== 'on' && s.turn !== 'train').reduce((n, s) => n + s.seconds, 0);
        const note = `${changes ? `${changes} ${changes === 1 ? 'change' : 'changes'}` : 'No change'}, ${minutes(walks)} on foot`;
        return (
          <Pressable key={i} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => trip.pick(w)}
            accessibilityLabel={`${w.rides!.map((r) => r.train?.name ?? byBus(r.no)).join(', then ')}. ${minutes(seconds)}, there at ${clock(now + seconds * 1000)}. ${note}`}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 16, borderWidth: 2, borderColor: on ? c.accent : c.line }}>
            <View style={{ flex: 1, gap: 6 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5 }}>
                {w.rides!.map((r, k) => <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>{k > 0 && <Text style={{ color: c.mute, fontFamily: fonts.bold, fontSize: 14 }}>›</Text>}<Badge ride={r} /></View>)}
              </View>
              <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13 }}>{note}</Text>
            </View>
            <View style={{ alignItems: 'flex-end', gap: 4 }}>
              <Text style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 16 }}>{minutes(seconds)}</Text>
              <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13, fontVariant: ['tabular-nums'] }}>{clock(now + seconds * 1000)}</Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}
function Trouble({ title, text }: { title: string; text: string }) {
  const { c, fonts } = useTheme();
  return (
    <View accessible accessibilityRole="alert" style={{ flexDirection: 'row', gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 16, backgroundColor: `${c.glow}2E` }}>
      <Icon name="warn" color={c.ink} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 15 }}>{title}</Text>
        <Text style={{ color: c.ink, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 }}>{text}</Text>
      </View>
    </View>
  );
}
// tells: the family will see the ride by bus; undefined when nobody would
export function ChooseWay({ person, now, room, tells, onTell, onPlay, onClose }: { person?: Person; now: number; room: number; tells?: boolean; onTell: () => void; onPlay?: () => void; onClose: () => void }) {
  const t = useTrip();
  const lines = useLines();
  const { cc } = useBus();
  const { c, fonts } = useTheme();
  const [steps, setSteps] = useState(false);
  const way = t.ways[t.mode];
  const rides = way?.rides;
  const plain = !!way && direct(way) && t.rides.length < 2; // one bus and nothing to choose: its parts are shown at once
  const bus = rides?.some((r) => !r.train);
  const trains = rides?.some((r) => r.train);
  const note = [
    way ? `${metres(way.metres)} away ${t.mode === 'walk' ? 'on foot' : 'by car'}.` : t.error ? '' : t.here ? 'Looking for a way.' : 'Finding out where you are.',
    person?.place ? `Updated ${ago(now - person.place.at).toLowerCase()}.` : '',
  ].filter(Boolean).join(' ');
  const small = t.mode === 'drive' ? 'The time is for clear roads. Always follow the signs. Worked out on this phone. Zia tells nobody where you are going.'
    : bus && tells ? 'Once you are on the bus, your family sees which one, the next stop and when you get off.'
    : trains ? `${isLate(new Date(now)) ? 'It is late: check when the last train goes.' : rides!.every((r) => !r.train || r.train.by) ? 'Trains can be late: look at the signs too.' : 'Trains come every few minutes, so Zia adds the usual wait.'}${t.notice === undefined ? ' Zia could not check for disruptions.' : ''} Worked out on this phone.`
    : rides ? 'Worked out on this phone. Zia only asks for the bus times near you.' : 'Worked out on this phone. Zia tells nobody where you are going.';
  return (
    <Panel onClose={onClose}>
      {!rides && <Head face={faceOf(person)} title={t.goal!.name} note={note} end={!t.goal!.person && t.goal!.name !== 'Home' && <Save place={t.goal!} />} />}
      <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: 8 }}>
        {MODES.map(({ mode, name: plainName }) => {
          const [on, w] = [mode === t.mode, t.ways[mode]];
          const mrt = mode === 'bus' && trainsAt(cc, t.here);
          const name = mrt ? `${mrt} and bus` : plainName;
          const says = w ? minutes(timeLeft(w, 0, 0, lines, now).seconds) : w === null ? (mode !== 'bus' ? 'No way' : !mrt ? 'No bus' : isNight(new Date(now)) ? 'Not now' : 'No way') : '…';
          return (
            <Pressable key={mode} accessibilityRole="radio" accessibilityLabel={`${name}, ${says}`} accessibilityState={{ checked: on, disabled: !w }} disabled={!w} onPress={() => trip.setMode(mode)}
              style={{ flex: 1, alignItems: 'center', gap: 2, paddingVertical: 9, borderRadius: 16, borderWidth: 2, borderColor: on ? c.accent : c.line, opacity: w === null ? 0.55 : 1 }}>
              <Icon name={mrt ? 'train' : mode} color={on ? c.accentText : c.mute} />
              <Text numberOfLines={1} style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 16 }}>{says.replace(/( h \d+) min$/, '$1')}</Text>
              <Text numberOfLines={1} style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 12 }}>{name}</Text>
            </Pressable>
          );
        })}
      </View>
      <ErrorText>{t.error}</ErrorText>
      {t.notice && !steps && (t.mode === 'bus' || t.ways.bus === null) && <Trouble {...t.notice} />}
      {rides && !plain && !steps && <Options now={now} />}
      {way && rides && (plain || steps) && <Legs way={way} to={t.goal!.name} now={now} room={room * 1.4} />}
      {steps && way && !rides && <Steps way={way} along={0} room={room} />}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {!plain && <Button ghost grow={1} title={steps ? 'Hide steps' : 'Steps'} disabled={!way} onPress={() => setSteps(!steps)} />}
        <Button ghost grow={1.2} title="Full map" disabled={!way || !onPlay} onPress={() => onPlay?.()} />
        <Button grow={1.2} title="Start" disabled={!way} onPress={() => trip.start()} />
      </View>
      {bus && tells !== undefined && <View style={{ alignItems: 'center' }}><TextButton title={tells ? 'Don’t tell my family about the bus' : 'Tell my family once I’m on the bus'} onPress={onTell} /></View>}
      <Small>{small}</Small>
    </Panel>
  );
}

// At the top while on the way
export function NextTurn({ now }: { now: number }) {
  const t = useTrip();
  const lines = useLines();
  const { c, fonts, radius } = useTheme();
  const way = t.ways[t.mode];
  if (!way) return null;
  const n = nextStep(way, t.along, t.leg);
  const s = way.steps[n]!;
  const next: Step | undefined = way.steps[n + 1];
  let [big, text] = [metres(s.at - t.along), s.text];
  let then = next && (next.at - s.at < 20 ? `Then ${next.text[0]!.toLowerCase()}${next.text.slice(1)}` : `Then after ${metres(next.at - s.at)}: ${next.text}`);
  let turn: Turn | 'change' = s.turn;
  const r = rideOf(way, s.leg ?? 0);
  const there = r && (r.change || s.at - t.along < (r.train ? 60 : 40)); // at the stop
  const more = way.rides?.[((s.leg ?? 0) >> 1) + 1];
  if (s.turn === 'train') {
    if (r!.change) { turn = 'change'; [big, text] = ['Change here', `Follow the signs to the ${r!.train!.name}`]; }
    else if (!there) { text = `Go to ${placeOf(r!.stops[0]!.name, r!.train!.exits[0])}`; }
    else big = r!.stops[0]!.name;
    const { leaves } = timeLeft(way, t.along, t.leg, lines, now), soon = leaves !== null && leaves > now;
    then = there ? `Take the train${soon ? ` at ${clock(leaves)}` : ''} whose next stop is ${r!.stops[1]!.name}` : `Then take the ${r!.train!.name} to ${r!.stops.at(-1)!.name}`;
  } else if (s.turn === 'on' && there) {
    const { leaves } = timeLeft(way, t.along, t.leg, lines, now);
    big = leaves === null ? upper(byBus(r!.no)) : leaves - now < 60_000 ? 'Now' : minutes((leaves - now) / 1000);
    text = leaves === null ? 'Get on when it comes' : `Then get on ${byBus(r!.no)}`;
  } else if (s.turn === 'off') {
    const stops = r!.at.filter((x) => x > t.along + 20).length;
    big = stops > 1 ? `${stops} stops` : 'Next stop';
    if (more) then = more.change ? `Then change to the ${more.train!.name}` : `Then ${more.train ? `take the ${more.train.name}` : `get on ${byBus(more.no)}`}`;
    else if (r!.train?.exits[1]) then = `Then leave by Exit ${r!.train.exits[1]}`;
  }
  const badge = r?.train && turn !== 'change' && (s.turn === 'off' || (s.turn === 'train' && there));
  return (
    <View style={{ backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: radius.lg - 4, overflow: 'hidden', maxWidth: 480, width: '100%', alignSelf: 'center' }}>
      <View accessible accessibilityLabel={t.finding ? 'Finding a new way' : `${/^\d.* (m|km)$/.test(big) ? 'In ' : ''}${big}, ${text}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 14, paddingHorizontal: 18 }}>
        {badge ? <Badge ride={r!} large /> : <View style={{ width: 58, height: 58, borderRadius: 18, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}><TurnIcon turn={turn} size={34} color={c.accentInk} /></View>}
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} adjustsFontSizeToFit style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 28, lineHeight: 34, letterSpacing: -0.5 }}>{t.finding ? 'One moment' : big}</Text>
          <Text numberOfLines={2} style={{ color: c.ink, fontFamily: fonts.semibold, fontSize: 17, lineHeight: 22 }}>{t.finding ? 'Finding a new way' : text}</Text>
        </View>
      </View>
      {then && !t.finding && (
        <Text numberOfLines={1} style={{ borderTopWidth: 1, borderColor: c.line, paddingVertical: 9, paddingHorizontal: 18, color: c.mute, fontFamily: fonts.regular, fontSize: 14 }}>
          {then}
        </Text>
      )}
    </View>
  );
}

// Phones have no position underground, so there Zia goes by the time, and people say what is so
function OnTrain({ ride: r, aboard, along, room }: { ride: Ride; aboard: boolean; along: number; room: number }) {
  const { c, fonts } = useTheme();
  const last = r.stops.at(-1)!;
  if (!aboard) return (
    <View style={{ gap: 14, paddingTop: 8 }}>
      <View accessible style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Badge ride={r} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 17 }}>To {last.name}</Text>
          <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14 }}>{count(r.stops.length - 1)}, about {minutes(r.secs.at(-1)!)}</Text>
        </View>
      </View>
      <View style={{ flexDirection: 'row' }}><Button grow={1} title="I’m on the train" onPress={() => trip.aboard()} /></View>
    </View>
  );
  const at = Math.max(0, r.at.findLastIndex((x) => x <= along + 20));
  const from = Math.max(0, Math.min(at - 1, r.stops.length - 6)); // the one behind them, and what is ahead
  const tint = r.train!.colour;
  return (
    <View style={{ gap: 12, paddingTop: 8 }}>
      <ScrollView style={{ maxHeight: room, flexGrow: 0 }}>
        {r.stops.slice(from).map((s, k) => {
          const i = k + from;
          return (
            <View key={i} accessible style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 34 }}>
              <View style={{ width: 16, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' }}>
                {i > 0 && <View style={{ position: 'absolute', top: 0, height: '50%', width: 3, backgroundColor: tint, opacity: i <= at ? 0.4 : 1 }} />}
                {i < r.stops.length - 1 && <View style={{ position: 'absolute', bottom: 0, height: '50%', width: 3, backgroundColor: tint, opacity: i < at ? 0.4 : 1 }} />}
                <View style={{ width: 14, height: 14, borderRadius: 7, borderWidth: 3, borderColor: tint, backgroundColor: i === at ? c.glow : c.card }} />
              </View>
              <Text numberOfLines={1} style={{ flex: 1, color: i < at ? c.mute : c.ink, fontFamily: i === at || s === last ? fonts.bold : fonts.semibold, fontSize: 15 }}>{s.name}</Text>
              <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13 }}>{s === last ? 'Get off' : i === at ? 'About here' : ''}</Text>
            </View>
          );
        })}
      </ScrollView>
      <Small>Underground, Zia goes by the time since you got on.</Small>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button ghost grow={1} title="I’m still waiting" onPress={() => trip.waiting()} />
        <Button grow={1} title={last.name.length > 12 ? 'I’m there' : `I’m at ${last.name}`} onPress={() => trip.off()} />
      </View>
    </View>
  );
}

export function OnTheWay({ person, now, room, onEnd }: { person?: Person; now: number; room: number; onEnd: () => void }) {
  const t = useTrip();
  const lines = useLines();
  const { c, fonts } = useTheme();
  const [steps, setSteps] = useState(false);
  const way = t.ways[t.mode];
  if (!way) return null;
  if (t.moved) return (
    <Panel>
      <View style={{ paddingTop: 8 }}><Head face={faceOf(person)} title={`${t.goal!.name} is moving`} note={`${t.goal!.name} is now ${metres(t.moved.metres)} from where this way ends.`} /></View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button ghost grow={1} title="Keep old way" onPress={() => trip.answer(false)} />
        <Button grow={1} title={`Follow ${t.goal!.name}`} onPress={() => trip.answer(true)} />
      </View>
    </Panel>
  );
  const time = timeLeft(way, t.along, t.leg, lines, now).seconds;
  const ride = rideOf(way, t.leg);
  const train = ride?.train && (t.leg % 2 || ride.change || t.along > ride.at[0]! - 60) ? ride : undefined;
  const round = (name: 'steps' | 'loud' | 'quiet', label: string, on: boolean, onPress: () => void) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: on }} onPress={onPress}
      style={({ pressed }) => ({ width: 52, height: 52, borderRadius: 26, borderWidth: 1, borderColor: on && name === 'steps' ? c.accent : c.line, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
      <Icon name={name} color={name === 'quiet' ? c.mute : c.ink} />
    </Pressable>
  );
  return (
    <Panel>
      {steps ? <Steps way={way} along={t.along} room={room} /> : train && <OnTrain ride={train} aboard={t.leg % 2 === 1} along={t.along} room={room} />}
      <ShareLine eta={now + time * 1000} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 8 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: c.accentText, fontFamily: fonts.bold, fontSize: 24, letterSpacing: -0.4 }}>{minutes(time)}</Text>
          <Text numberOfLines={1} style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14 }}>{metres(way.metres - t.along)}, {clock(now + time * 1000)}</Text>
        </View>
        {round('steps', steps ? 'Hide steps' : 'Steps', steps, () => setSteps(!steps))}
        {round(t.loud ? 'loud' : 'quiet', t.loud ? 'Turn the voice off' : 'Turn the voice on', t.loud, () => trip.sound(!t.loud))}
        <Button ghost title="End" onPress={onEnd} />
      </View>
    </Panel>
  );
}

export function There({ person, home, onHome, onClose }: { person?: Person; home: boolean; onHome: () => void; onClose: () => void }) {
  const t = useTrip();
  return (
    <Panel onClose={onClose}>
      <Head face={faceOf(person)} title={person ? `You’re with ${t.goal!.name}` : 'You’re there'} note={`${metres(t.there!.metres)} in ${minutes(t.there!.seconds)}`} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {home && <Button ghost grow={1.7} title="Way back home" onPress={onHome} />}
        <Button grow={1} title="Done" onPress={onClose} />
      </View>
    </Panel>
  );
}

// Opens as soon as the roads are here
export function useReady(want: { goal?: Goal; area: Area } | null, go: (g?: Goal) => void) {
  const { held } = useRoads();
  const ready = want && held[want.area.code];
  useEffect(() => { if (want && ready) go(want.goal); }, [want, !!ready]);
}
