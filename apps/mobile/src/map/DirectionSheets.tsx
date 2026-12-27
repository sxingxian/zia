// Directions inside Zia: getting the roads, choosing how to go, the next turn, and being there
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useBus } from '../bus/store';
import { avatarOf } from '../family/avatars';
import { Face } from '../family/Face';
import type { Person } from '../family/family';
import { ago, byBus, clock, upper } from '../family/say';
import { amount, mb } from '../maps/pack';
import { busLeft } from '../roads/bybus';
import { samePlace, savePlace, usePlaces } from '../roads/places';
import type { Area } from '../roads/roads';
import { roads, trip, useRoads, useTrip } from '../roads/store';
import type { Goal } from '../roads/trip';
import { metres, minutes, nextStep, type Mode, type Step, type Turn, type Way } from '../roads/way';
import { useTheme } from '../theme';
import { ShareLine } from '../trips/Sharing';
import { Button, ErrorText } from '../ui';
import { BUS_PATH, Number as BusNumber } from './BusSheets';
import { Panel } from './FamilySheets';

const ICONS = {
  walk: 'M13 2.7a1.8 1.8 0 100 3.6 1.8 1.8 0 000-3.6M9 21l3-6-2.5-3L11 7.5l3 2.5 3 1M12 15l3 2 1 4M11 7.5L8 9l-1 3',
  drive: 'M5 12l1.6-5h10.8L19 12M4 12h16v5H4zM7 17v2M17 17v2M7.5 14.5h.01M16.5 14.5h.01',
  bus: BUS_PATH,
  steps: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  loud: 'M4 9.5v5h3.5L12 18V6L7.5 9.5zM15.5 9a4 4 0 010 6M18 6.5a8 8 0 010 11',
  quiet: 'M4 9.5v5h3.5L12 18V6L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5',
  get: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  find: 'M11 4a7 7 0 100 14 7 7 0 000-14M16 16l4.5 4.5',
  home: 'M4 11.5L12 5l8 6.5M6.5 10v9h11v-9',
  star: 'M12 4l2.4 5.1 5.6.7-4.1 3.9 1.1 5.5-5-2.8-5 2.800 1.100-5.500L4 9.800l5.600-.7z',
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
  off: BUS_PATH,
  end: ICONS.pin,
};
function TurnIcon({ turn, size, color }: { turn: Turn; size: number; color: string }) {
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
function Head({ face, title, note, end }: { face: ReactNode; title: string; note: string; end?: ReactNode }) {
  const { c, fonts } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
      {face}
      <View style={{ flex: 1, gap: 2 }} accessibilityLiveRegion="polite">
        <Text accessibilityRole="header" style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 19 }}>{title}</Text>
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
// The buses at the stop where the way by bus begins
function useLines() {
  const { times } = useBus();
  const { ways } = useTrip();
  return times[ways.bus?.bus?.stops[0]!.code ?? '']?.lines;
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
  const from = trip.get().going ? nextStep(way, along) : 0;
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

// The four parts of a way by bus
function Legs({ way, to, now, room }: { way: Way; to: string; now: number; room: number }) {
  const { c, fonts } = useTheme();
  const lines = useLines();
  const { no, stops, at, walks } = way.bus!;
  const { seconds, leaves } = busLeft(way, 0, 0, lines, now);
  const count = stops.length - 1;
  const wait = leaves === null ? '' : leaves - now < 60_000 ? ', comes now' : `, comes in ${minutes((leaves - now) / 1000)}`;
  const foot = (text: string, far: number, time: number) => ({ mark: <Icon name="walk" color={c.mute} />, text, note: metres(far), end: minutes(time) });
  const badge = <BusNumber no={no} live small />;
  const all = [
    ...(walks[0] ? [foot(`Walk to ${stops[0]!.name}`, at[0]!, walks[0])] : []),
    { mark: badge, text: `Get on at ${stops[0]!.name}`, note: `${count} ${count === 1 ? 'stop' : 'stops'}${wait}`, end: leaves ? clock(leaves) : '' },
    { mark: badge, text: `Get off at ${stops.at(-1)!.name}`, note: 'Zia tells you one stop before', end: leaves ? clock(now + (seconds - walks[1]) * 1000) : '' },
    ...(walks[1] ? [foot(`Walk to ${to}`, way.metres - at.at(-1)!, walks[1])] : []),
  ];
  return (
    <ScrollView style={{ maxHeight: room, flexGrow: 0 }}>
      {all.map((x, i) => (
        <View key={x.text} accessible style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 9, borderTopWidth: i ? 1 : 0, borderColor: c.line }}>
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
// tells: the family will see the ride by bus; undefined when nobody would
export function ChooseWay({ person, now, room, tells, onTell, onClose }: { person?: Person; now: number; room: number; tells?: boolean; onTell: () => void; onClose: () => void }) {
  const t = useTrip();
  const lines = useLines();
  const { c, fonts } = useTheme();
  const [steps, setSteps] = useState(false);
  const way = t.ways[t.mode];
  const note = [
    way ? `${metres(way.metres)} away ${t.mode === 'walk' ? 'on foot' : 'by car'}.` : t.error ? '' : t.here ? 'Looking for a way.' : 'Finding out where you are.',
    person?.place ? `Updated ${ago(now - person.place.at).toLowerCase()}.` : '',
  ].filter(Boolean).join(' ');
  return (
    <Panel onClose={onClose}>
      {!way?.bus && <Head face={faceOf(person)} title={t.goal!.name} note={note} end={!t.goal!.person && t.goal!.name !== 'Home' && <Save place={t.goal!} />} />}
      <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: 8 }}>
        {MODES.map(({ mode, name }) => {
          const [on, w] = [mode === t.mode, t.ways[mode]];
          const says = w ? minutes(busLeft(w, 0, 0, lines, now).seconds) : w === null ? (mode === 'bus' ? 'No bus' : 'No way') : '…';
          return (
            <Pressable key={mode} accessibilityRole="radio" accessibilityLabel={`${name}, ${says}`} accessibilityState={{ checked: on, disabled: !w }} disabled={!w} onPress={() => trip.setMode(mode)}
              style={{ flex: 1, alignItems: 'center', gap: 2, paddingVertical: 9, borderRadius: 16, borderWidth: 2, borderColor: on ? c.accent : c.line, opacity: w === null ? 0.55 : 1 }}>
              <Icon name={mode} color={on ? c.accentText : c.mute} />
              <Text style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 16 }}>{says}</Text>
              <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 12 }}>{name}</Text>
            </Pressable>
          );
        })}
      </View>
      <ErrorText>{t.error}</ErrorText>
      {way?.bus && <Legs way={way} to={t.goal!.name} now={now} room={room * 1.4} />}
      {steps && way && !way.bus && <Steps way={way} along={0} room={room} />}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {!way?.bus ? <Button ghost grow={1} title={steps ? 'Hide steps' : 'Steps'} disabled={!way} onPress={() => setSteps(!steps)} />
          : tells !== undefined && <Button ghost grow={1.4} title={tells ? 'Don’t tell' : 'Tell my family'} onPress={onTell} />}
        <Button grow={1.6} title="Start" disabled={!way} onPress={() => trip.start()} />
      </View>
      <Small>{t.mode === 'drive' ? 'The time is for clear roads. Always follow the signs. ' : ''}{way?.bus && tells ? 'Once you are on the bus, your family sees which one, the next stop and when you get off.' : way?.bus ? 'Worked out on this phone. Zia only asks for the bus times near you.' : 'Worked out on this phone. Zia tells nobody where you are going.'}</Small>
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
  const n = nextStep(way, t.along);
  const s = way.steps[n]!;
  const then: Step | undefined = way.steps[n + 1];
  let [big, text] = [metres(s.at - t.along), s.text];
  if (s.turn === 'on' && s.at - t.along < 40) { // at the stop
    const { leaves } = busLeft(way, t.along, t.leg, lines, now);
    big = leaves === null ? upper(byBus(way.bus!.no)) : leaves - now < 60_000 ? 'Now' : minutes((leaves - now) / 1000);
    text = leaves === null ? 'Get on when it comes' : `Then get on ${byBus(way.bus!.no)}`;
  } else if (s.turn === 'off') {
    const n = way.bus!.at.filter((x) => x > t.along + 20).length;
    big = n > 1 ? `${n} stops` : 'Next stop';
  }
  return (
    <View style={{ backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: radius.lg - 4, overflow: 'hidden', maxWidth: 480, width: '100%', alignSelf: 'center' }}>
      <View accessible accessibilityLabel={t.finding ? 'Finding a new way' : `${s.turn === 'on' || s.turn === 'off' ? '' : 'In '}${big}, ${text}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 14, paddingHorizontal: 18 }}>
        <View style={{ width: 58, height: 58, borderRadius: 18, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}><TurnIcon turn={s.turn} size={34} color={c.accentInk} /></View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 28, lineHeight: 34, letterSpacing: -0.5 }}>{t.finding ? 'One moment' : big}</Text>
          <Text numberOfLines={2} style={{ color: c.ink, fontFamily: fonts.semibold, fontSize: 17, lineHeight: 22 }}>{t.finding ? 'Finding a new way' : text}</Text>
        </View>
      </View>
      {then && !t.finding && (
        <Text numberOfLines={1} style={{ borderTopWidth: 1, borderColor: c.line, paddingVertical: 9, paddingHorizontal: 18, color: c.mute, fontFamily: fonts.regular, fontSize: 14 }}>
          Then after {metres(then.at - s.at)}: {then.text}
        </Text>
      )}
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
  const time = busLeft(way, t.along, t.leg, lines, now).seconds;
  const round = (name: 'steps' | 'loud' | 'quiet', label: string, on: boolean, onPress: () => void) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: on }} onPress={onPress}
      style={({ pressed }) => ({ width: 52, height: 52, borderRadius: 26, borderWidth: 1, borderColor: on && name === 'steps' ? c.accent : c.line, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
      <Icon name={name} color={name === 'quiet' ? c.mute : c.ink} />
    </Pressable>
  );
  return (
    <Panel>
      {steps && <Steps way={way} along={t.along} room={room} />}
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
