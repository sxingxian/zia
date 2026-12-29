// What a station says: its lines, where they go, and how sure the times are
import { Fragment, type ReactNode } from 'react';
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { LonLat } from '@zia/shared';
import { fresh, walk } from '../bus/say';
import { far } from '../family/say';
import { useNow } from '../family/store';
import { inkOn } from '../map/labels';
import { Panel } from '../map/FamilySheets';
import { km } from '../maps/pack';
import { P } from '../paths';
import { Ic } from '../sos/parts';
import { useTheme } from '../theme';
import { Button } from '../ui';
import { levelsOf } from './levels';
import { gap, going, often, station, type Mark } from './rails';
import { asks, board, type Row } from './live';
import { rails, useRails, useTimes, useTimetable } from './store';
import { credits, nextAt, planned } from './times';

// A line by its number, in its own colour. A line without a number shows a train
export function Badge({ mark, small }: { mark: Mark; small?: boolean }) {
  const { fonts } = useTheme();
  const ink = inkOn(mark.colour);
  return (
    <View style={{ minWidth: small ? 34 : 48, minHeight: small ? 24 : 28, paddingHorizontal: small ? 6 : 8, borderRadius: small ? 8 : 9, alignItems: 'center', justifyContent: 'center', backgroundColor: mark.colour }}>
      {mark.no ? <Text numberOfLines={1} style={{ color: ink, fontFamily: fonts.heavy, fontSize: small ? 12 : 14 }}>{mark.no}</Text> : <Ic path={P.train} color={ink} size={small ? 15 : 18} />}
    </View>
  );
}
export function Badges({ marks, most = 3 }: { marks: Mark[]; most?: number }) {
  const { c, fonts } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      {marks.slice(0, most).map((m) => <Badge key={m.line} mark={m} small />)}
      {marks.length > most && <Text style={{ color: c.mute, fontFamily: fonts.semibold, fontSize: 13 }}>+{marks.length - most}</Text>}
    </View>
  );
}

// `room`: how high the list may grow before it scrolls
export function StationSheet({ i, flat, here, room, onWay, onClose }: { i: number; flat: boolean; here: LonLat | null; room: number; onWay?: () => void; onClose: () => void }) {
  const { c, fonts } = useTheme();
  const { rails: r, cc } = useRails();
  const now = useNow(10_000);
  const got = useTimes(cc, r && cc && r.stations[i] ? asks(cc, r, i) : []);
  const plan = useTimetable();
  if (!r || !cc || !r.stations[i]) return null;
  const s = station(r, i), all = going(r, i), trains = nextAt(r, plan, i, now), table = planned(r, i, trains, now), timed = new Set(trains.map((n) => n.line));
  const known = table.length > 0 || all.some((g) => g.way.every), clocked = trains.some((n) => n.times.length);
  const next = board(r, i, got, now), live = !!next?.length;
  const row = (x: Row) => ({ ...x, wayId: x.way?.id });
  const list = next?.length ? next.map(row) : [...table.map(row), ...all.filter((g) => !table.some((x) => x.mark.line === g.way.line)).map((g, n) => ({
    key: `${g.way.id} ${n}`, mark: g.way, to: g.loop ? `By ${g.next}` : `To ${g.to}`, note: g.loop ? 'Goes in a circle' : g.next === g.to ? 'Last stop' : `Next stop ${g.next}`,
    first: timed.has(g.way.line) ? 'Not now' : often(gap(g.way, new Date(now))), then: '', wayId: g.way.id,
  }))];
  const deep = !!levelsOf(r, i);
  const at = { cc, name: s.name, lon: s.lon, lat: s.lat }, saved = rails.isSaved(at);
  return (
    <Panel onClose={onClose}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text accessibilityRole="header" numberOfLines={2} style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 19 }}>{s.name}</Text>
          <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 }}>{here ? `${far(here, s)}, ${walk(km(here, s))}` : live ? fresh(got!.at, now) : clocked ? 'By the timetable' : known ? 'How often trains usually come' : 'No times for this station yet'}</Text>
        </View>
        {(live || known) && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {live ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.accent }} /> : <Ic path={P.clock} color={c.mute} size={16} />}
            <Text style={{ color: live ? c.accentText : c.mute, fontFamily: fonts.bold, fontSize: 13 }}>{live ? 'Live' : clocked ? 'Timetable' : 'Usual times'}</Text>
          </View>
        )}
      </View>
      <ScrollView style={{ maxHeight: room, flexGrow: 0 }}>
        {list.map((x, n) => (
          <Pressable key={x.key} accessibilityRole="button" accessibilityLabel={[x.mark.no || x.mark.name, x.to, x.note, x.first, x.then && (live ? `${x.then} minutes` : x.then)].filter(Boolean).join(', ')}
            onPress={() => router.push(`/trains/${x.mark.line}?from=${i}${x.wayId ? `&way=${x.wayId}` : ''}`)}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, paddingVertical: 8, borderTopWidth: n ? 1 : 0, borderColor: c.line, opacity: pressed ? 0.6 : 1 })}>
            <Badge mark={x.mark} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text numberOfLines={1} style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 15 }}>{x.to}</Text>
              <Text numberOfLines={1} style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13 }}>{x.note}</Text>
            </View>
            {x.first ? (
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={{ color: x.first === 'Not now' ? c.mute : c.ink, fontFamily: live ? fonts.heavy : fonts.bold, fontSize: live ? 19 : 15, fontVariant: ['tabular-nums'] }}>{x.first}</Text>
                {!!x.then && <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13, fontVariant: ['tabular-nums'] }}>{x.then}</Text>}
              </View>
            ) : <Ic path={P.next} color={c.mute} size={18} width={2.4} />}
          </Pressable>
        ))}
      </ScrollView>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {deep && <Button ghost grow={1} title={flat ? 'Levels' : '3D view'} onPress={() => router.push('/trains/inside')} />}
        <Button ghost grow={1} title={saved ? 'Saved' : 'Save'} onPress={() => rails.star(at)} />
        {onWay && <Button grow={1.4} title="Directions" onPress={onWay} />}
      </View>
      {live ? <Source cc={cc} /> : <Planners all={credits(plan, trains)} />}
    </Panel>
  );
}

const Terms = ({ url, children }: { url: string; children: string }) => {
  const { c, fonts } = useTheme();
  return <Text accessibilityRole="link" onPress={() => void Linking.openURL(url).catch(() => undefined)} style={{ color: c.accentText, fontFamily: fonts.semibold }}>{children}</Text>;
};
const Small = ({ children }: { children: ReactNode }) => {
  const { c, fonts } = useTheme();
  return <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 12, lineHeight: 17 }}>{children}</Text>;
};
export const Source = ({ cc }: { cc: string | null }) => (cc === 'GB'
  ? <Small>Powered by TfL Open Data, under its <Terms url="https://tfl.gov.uk/corporate/terms-and-conditions/transport-data-service">terms</Terms>. Contains OS data © Crown copyright and database rights 2016 and Geomni UK Map data © and database rights 2019.</Small>
  : <Small>Train times from MTR via DATA.GOV.HK, under its <Terms url="https://data.gov.hk/en/terms-and-conditions">terms of use</Terms>.</Small>);
// Who published the timetables; adapted by us, which some of them want said
export const Planners = ({ all }: { all: { name: string; terms: string }[] }) => (all.length ? <Small>Timetable, adapted: {all.map((x, n) => <Fragment key={x.name}>{n ? ', ' : ''}<Terms url={x.terms}>{x.name}</Terms></Fragment>)}</Small> : null);
