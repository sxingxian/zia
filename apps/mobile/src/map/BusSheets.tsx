import { useMemo, type ReactNode } from 'react';
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import Svg, { Path } from 'react-native-svg';
import { BUS_OFF_WHY, type BusLine, type BusOff, type BusStop, type LonLat } from '@zia/shared';
import { coming, fresh, nearest, note, rowOf, sorted, STALE, towards, walk, when } from '../bus/say';
import { bus, useBus } from '../bus/store';
import { byBus, clock, far, plate, upper } from '../family/say';
import { useNow } from '../family/store';
import { P } from '../paths';
import { near as stationsNear, type Station } from '../rails/rails';
import { Badges } from '../rails/Station';
import { useRails } from '../rails/store';
import { Ic } from '../sos/parts';
import { useTheme } from '../theme';
import { Button } from '../ui';
import { Panel, Star } from './FamilySheets';

export const BUS_PATH = 'M7 4h10a3 3 0 013 3v7a3 3 0 01-3 3H7a3 3 0 01-3-3V7a3 3 0 013-3zM4 11h16M8 17v2.5M16 17v2.5M8 14.2h.01M16 14.2h.01';
const CREDIT: Record<string, [from: string, licence: string, url: string]> = {
  SG: ['LTA DataMall, under the', 'Singapore Open Data Licence', 'https://data.gov.sg/open-data-licence'],
  HK: ['KMB, Citybus, New Lantao Bus, MTR and the Transport Department (green minibuses) via DATA.GOV.HK, under its', 'terms of use', 'https://data.gov.hk/en/terms-and-conditions'],
  GB: ['Transport for London (Powered by TfL Open Data; contains OS data © Crown copyright and database rights 2016 and Geomni UK Map data © and database rights 2019), under its', 'terms', 'https://tfl.gov.uk/corporate/terms-and-conditions/transport-data-service'],
  TW: ['Taipei City Public Transportation Office and New Taipei City Transportation Bureau, under the', 'Open Government Data License 1.0', 'https://data.gov.tw/en/license'],
  MY: ['data.gov.my, under', 'CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/'],
};

// Where Zia has no bus times, or an admin turned them off
export function NoBuses({ off, onClose }: { off?: BusOff | null; onClose: () => void }) {
  const { c, fonts } = useTheme();
  return (
    <Panel onClose={onClose}>
      <Head title={off ? `No bus times in ${off.place} right now` : 'No bus times here yet'} note={off ? BUS_OFF_WHY[off.why] ?? BUS_OFF_WHY.off : 'Zia has none for this area'} />
      <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 }}>{off ? 'Your saved stops are kept for when they are back. ' : ''}Your family still sees each other move on the map, on a bus too.</Text>
    </Panel>
  );
}

function Head({ title, note: under, end }: { title: string; note: string; end?: ReactNode }) {
  const { c, fonts } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text accessibilityRole="header" style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 19 }}>{title}</Text>
        <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 }}>{under}</Text>
      </View>
      {end}
    </View>
  );
}

export function Number({ no, live, small }: { no: string; live: boolean; small?: boolean }) {
  const { c, fonts } = useTheme();
  return (
    <View style={{ minWidth: small ? 40 : 54, minHeight: small ? 26 : 34, paddingHorizontal: 8, borderRadius: small ? 8 : 11, alignItems: 'center', justifyContent: 'center', backgroundColor: live ? c.accent : c.line }}>
      <Text style={{ color: live ? c.accentInk : c.ink, fontFamily: fonts.heavy, fontSize: small ? 13 : 17 }}>{plate(no)}</Text>
    </View>
  );
}

function Credit() {
  const { c, fonts } = useTheme();
  const credit = CREDIT[useBus().cc ?? ''];
  if (!credit) return null;
  const [from, licence, url] = credit;
  return (
    <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 12, lineHeight: 17 }}>
      Contains bus data from {from}{' '}
      <Text accessibilityRole="link" onPress={() => void Linking.openURL(url).catch(() => undefined)} style={{ color: c.accentText, fontFamily: fonts.semibold }}>{licence}</Text>.
    </Text>
  );
}

// The stops around someone, with the buses that come next
export function NearSheet({ around, here, room, buses, onPick, onStation, onClose }: { around: LonLat | null; here: boolean; room: number; buses: boolean; onPick: (s: BusStop) => void; onStation: (s: Station) => void; onClose: () => void }) {
  const { c, fonts } = useTheme();
  const s = useBus();
  const now = useNow(10_000);
  const { rails: r } = useRails();
  const trains = useMemo(() => (r && around ? stationsNear(r, around, buses ? 2 : 4) : []), [r, around?.lon, around?.lat, buses]);
  const near = around && buses ? nearest(s.stops, around, 3) : [];
  const what = !r ? 'Buses' : buses ? 'Trains and buses' : 'Trains';
  const title = here ? `${what} near you` : `${what} around here`;
  const under = trains.length ? 'Tap one for its times' : !buses ? 'No station within 1.5 km. Move the map to look elsewhere.' : !s.stops.length ? s.stopsFailed ?? 'Getting the bus stops.' : !near.length ? 'No bus stop within 1 km. Move the map to look elsewhere.' : s.failed ?? 'Tap a stop for its times';
  return (
    <Panel onClose={onClose}>
      <Head title={title} note={under} />
      {near.length + trains.length > 0 && (
        <ScrollView style={{ maxHeight: room, flexGrow: 0 }}>
          {trains.map((t, i) => (
            <Pressable key={`train ${t.i}`} accessibilityRole="button" accessibilityLabel={`${t.name} station, ${here ? walk(t.km) : ''}. ${t.marks.map((m) => m.no || m.name).join(', ')}`} onPress={() => onStation(t)}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 8, borderTopWidth: i ? 1 : 0, borderColor: c.line, opacity: pressed ? 0.6 : 1 })}>
              <Ic path={P.train} color={c.accentText} size={24} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text numberOfLines={1} style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 15 }}>{t.name}</Text>
                <Text numberOfLines={1} style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13 }}>{here && around ? `${far(around, t)}, ${walk(t.km)}` : 'Station'}</Text>
              </View>
              <Badges marks={t.marks} />
            </Pressable>
          ))}
          {near.map(({ stop, km }, i) => {
            const lines = sorted(s.times[stop.code]?.lines ?? [], now);
            return (
              <Pressable key={stop.code} accessibilityRole="button" accessibilityLabel={`${stop.name}, ${here ? walk(km) : stop.road || 'bus stop'}. ${lines.length ? upper(lines.map((l) => byBus(l.no)).join(', ')) : ''}`} onPress={() => onPick(stop)}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 8, borderTopWidth: i || trains.length ? 1 : 0, borderColor: c.line, opacity: pressed ? 0.6 : 1 })}>
                <Svg width={24} height={24} viewBox="0 0 24 24"><Path d={BUS_PATH} stroke={c.accentText} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text numberOfLines={1} style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 15 }}>{stop.name}</Text>
                  <Text numberOfLines={1} style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13 }}>{here && around ? `${far(around, stop)}, ${walk(km)}` : stop.road || 'Bus stop'}</Text>
                </View>
                <View style={{ flexDirection: 'row', gap: 5 }}>
                  {lines.slice(0, 3).map((l) => <Number key={rowOf(l)} small no={l.no} live={false} />)}
                  {lines.length > 3 && <Text style={{ alignSelf: 'center', color: c.mute, fontFamily: fonts.semibold, fontSize: 13 }}>+{lines.length - 3}</Text>}
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {buses && !!s.stopsFailed && !!s.cc && <Button ghost grow={1} title="Try again" onPress={() => void bus.open(s.cc!)} />}
        {(s.stops.length > 0 || !!r) && <Button ghost grow={1} title="Find a stop" onPress={() => router.push('/stops')} />}
        {!!r && around && <Button ghost grow={1} title="All train lines" onPress={() => router.push(`/trains?lon=${around.lon.toFixed(3)}&lat=${around.lat.toFixed(3)}`)} />}
      </View>
      {buses && <Credit />}
    </Panel>
  );
}

function Line({ line, now, to, first, live, planned, picked, onPress }: { line: BusLine; now: number; to?: string; first: boolean; live: boolean; planned: boolean; picked: boolean; onPress: () => void }) {
  const { c, fonts } = useTheme();
  const w = when(line, now, planned);
  const next = coming(line, now)[0];
  const says = note(line, now, planned);
  const on = live && !!next?.live, double = on && next!.deck === 2;
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: picked }} onPress={onPress} accessibilityLabel={`${upper(byBus(line.no))}${to ? ` to ${to}` : ''}, ${w.first}${w.then ? `, ${w.then}${on || !planned ? ' minutes' : ''}` : ''}. ${[says, double && 'Double decker'].filter(Boolean).join('. ')}`}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, padding: 8, borderWidth: 2, borderRadius: 14, borderColor: picked ? c.accent : 'transparent', marginTop: first ? 0 : 2, opacity: pressed ? 0.6 : 1 })}>
      <Number no={line.no} live={on} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={1} style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 15 }}>{to ? `To ${to}` : upper(byBus(line.no))}</Text>
        {!!says && <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13 }}>{says}</Text>}
        {double && <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13 }}>Double decker</Text>}
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={{ color: c.ink, fontFamily: fonts.heavy, fontSize: 19, fontVariant: ['tabular-nums'] }}>{w.first}</Text>
        {!!w.then && <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13, fontVariant: ['tabular-nums'] }}>{w.then}</Text>}
      </View>
    </Pressable>
  );
}

// `room`: how high the list may grow before it scrolls
// `line`: the bus whose way the map shows; "I’m on this bus" is about that one
// A station or stop of the map before its times are here, or where nobody publishes any
export function PostSheet({ name, note, onWay, onClose }: { name: string; note: string; onWay?: () => void; onClose: () => void }) {
  return (
    <Panel onClose={onClose}>
      <Head title={name} note={note} />
      {onWay && <View style={{ flexDirection: 'row' }}><Button grow={1} title="Directions" onPress={onWay} /></View>}
    </Panel>
  );
}

export function StopSheet({ stop, now, room, line, onLine, onBoard, onWay, onClose }: { stop: BusStop; now: number; room: number; line?: BusLine; onLine: (l: BusLine) => void; onBoard?: (l: BusLine) => void; onWay?: () => void; onClose: () => void }) {
  const { c, fonts } = useTheme();
  const s = useBus();
  const planned = !s.asks;
  const t = s.times[stop.code];
  const lines = sorted(t?.lines ?? [], now);
  const name = new Map(s.stops.map((x) => [x.code, x.name]));
  const live = !!t && now - t.at < STALE;
  const saved = s.saved.includes(stop.code);
  const anyLive = live && lines.some((l) => coming(l, now)[0]?.live);
  const hidden = anyLive && !lines.some((l) => coming(l, now).some((x) => x.live && x.place)); // times, but not where the buses are
  const says = !t ? s.failed ?? 'Getting the times.' : s.failed && !live ? `Can’t get new times. These are from ${clock(t.at)}.` : planned && !anyLive ? 'Timetable, works offline' : `${fresh(t.at, now)}${hidden ? '. Bus positions aren’t published here.' : ''}`;
  return (
    <Panel onClose={onClose}>
      <Head title={stop.name} note={!stop.road ? says : `${stop.road}${s.planned ? '' : `, stop ${stop.code}`}\n${says}`} end={(
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginRight: -8 }}>
          {anyLive && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.accent }} />}
          {anyLive && <Text style={{ color: c.accentText, fontFamily: fonts.bold, fontSize: 13 }}>Live</Text>}
          <Star on={saved} label="stops" onPress={() => bus.save(stop.code)} />
        </View>
      )} />
      {planned && !anyLive && lines.length > 0 && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 14, backgroundColor: c.bg }}>
          <Svg width={22} height={22} viewBox="0 0 24 24"><Path d="M12 3a9 9 0 100 18 9 9 0 000-18zM12 7.5V12l3 2" stroke={c.ink} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg>
          <Text style={{ flex: 1, color: c.ink, fontFamily: fonts.regular, fontSize: 13, lineHeight: 19 }}>No live times right now. These are the planned ones, so come a little early.</Text>
        </View>
      )}
      {lines.length > 0 ? (
        <ScrollView accessibilityRole="radiogroup" style={{ maxHeight: room, flexGrow: 0, marginHorizontal: -8 }}>
          {lines.map((l, i) => <Line key={rowOf(l)} line={l} picked={!!line && rowOf(l) === rowOf(line)} onPress={() => onLine(l)} now={now} to={l.says ?? towards(name.get(l.to) ?? '')} first={!i} live={live} planned={planned} />)}
        </ScrollView>
      ) : !!t && <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 }}>{planned ? 'No bus is planned here in the next 6 hours.' : 'No bus is on its way here right now.'}</Text>}
      {(!!s.failed || !!onWay || (!!line && !!onBoard)) && <View style={{ flexDirection: 'row', gap: 10 }}>
        {onWay && <Button ghost={!!s.failed || (!!line && !!onBoard)} grow={1} title="Directions" onPress={onWay} />}
        {!!s.failed && <Button grow={1} title="Try again" onPress={() => bus.again()} />}
        {!s.failed && line && onBoard && <Button grow={1.4} title={`I’m on ${byBus(line.no)}`} onPress={() => onBoard(line)} />}
      </View>}
      <Credit />
    </Panel>
  );
}
