import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { when } from '../../../src/bus/say';
import { useNow } from '../../../src/family/store';
import { inkOn } from '../../../src/map/labels';
import { Panel } from '../../../src/map/FamilySheets';
import { useMaps } from '../../../src/maps/maps';
import { Head, Lines, Place } from '../../../src/parts';
import { P } from '../../../src/paths';
import { due } from '../../../src/rails/arrive';
import { Inside } from '../../../src/rails/Inside';
import { levelsOf, type Level, type Side } from '../../../src/rails/levels';
import { asks, ofSide } from '../../../src/rails/live';
import { gap, often, same, waysAt } from '../../../src/rails/rails';
import { Badge, Planners, Source } from '../../../src/rails/Station';
import { useRails, useTimes, useTimetable } from '../../../src/rails/store';
import { credits, nextAt, ofPlatform, say } from '../../../src/rails/times';
import { Ic } from '../../../src/sos/parts';
import { useTheme } from '../../../src/theme';
import { Body } from '../../../src/ui';

const WAITS = 6_000; // ms: until the real times are here no train comes, so that none has to go again
const EXACT = 'Walls, stairs, lifts, gates and platforms are where they really are. Colours are close.';
const TYPICAL = 'Halls and stairs are typical, not the real plan.', BUILT = 'Floors and platforms are the real ones, colours are close. Stairs, lifts and gates are typical.', FLOORS = 'Floors and platforms are the real ones. Halls, stairs and colours are typical.', DRAWN = 'Floors, platforms, the shape of the ticket hall and its exits are the real ones. Gates, stairs and colours are close. Outlines: URA, data.gov.sg.';
const says = (s: Side) => s.no || s.marks[0]!.no;
const numbers = (l: Level) => l.rows.flat().filter((s): s is Side => !!s && !s.idle);

// The station picked on the map, level by level: a model that turns, with the trains coming in when they really do
export default function InsideStation() {
  const { c, fonts } = useTheme();
  const inset = useSafeAreaInsets(), { height } = useWindowDimensions();
  const { rails: r, cc, picked, halls } = useRails();
  const flat = useMaps().prefs.look === 'flat'; // such a phone does without 3D
  const [on, setOn] = useState(-1), [failed, setFailed] = useState(false), [card, setCard] = useState(0), [head, setHead] = useState(0), [picker, setPicker] = useState(82);
  const now = useNow(10_000);
  const i = r && picked ? same(r, picked, picked.name) : null;
  const levels = useMemo(() => (r && i !== null ? levelsOf(r, i, cc, halls) : null), [r, i, cc, halls]);
  const asked = r && cc && i !== null ? asks(cc, r, i) : [], got = useTimes(cc, asked), [opened] = useState(Date.now), plan = useTimetable();
  if (!r || i === null || !levels) return <Place title="Station"><Body mute>This station isn’t here any more.</Body></Place>;
  const name = r.stations[i]![0], ways = waysAt(r, i), trains = nextAt(r, plan, i, now);

  const train = (s: Side, n: number) => {
    const next = got ? ofSide(r, i, s, got.times).map((l) => when(l, now)).find((x) => x.first) : undefined;
    const table = ofPlatform(trains, s), timed = table && say(table);
    const usual = ways.filter((w) => s.ways.includes(w.id)).map((w) => often(gap(w, new Date(now)))).find(Boolean) ?? '';
    const mark = s.marks[0]!, first = s.to.length ? next?.first ?? timed?.first ?? usual : '', then = (next ?? timed)?.then ?? '', to = s.to.length ? `${/^By /.test(s.to[0]!) ? '' : 'To '}${s.to.join(' or ')}` : 'Trains end here';
    return (
      <View key={n} accessible accessibilityLabel={[s.no && `Platform ${s.no}`, mark.name, to, first, then && (next ? `${then} minutes` : then)].filter(Boolean).join(', ')} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, paddingVertical: 6, borderTopWidth: n ? 1 : 0, borderColor: c.line }}>
        <Badge mark={{ ...mark, no: s.no || mark.no }} />
        <View style={{ flex: 1, gap: 1 }}>
          <Text numberOfLines={1} style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 15 }}>{to}</Text>
          <Text numberOfLines={1} style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13 }}>{s.marks.map((m) => m.name).join(', ')}</Text>
        </View>
        {!!first && (
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ color: first === 'Not now' ? c.mute : c.ink, fontFamily: next ? fonts.heavy : fonts.bold, fontSize: next ? 18 : 14, fontVariant: ['tabular-nums'] }}>{first}</Text>
            {!!then && <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13, fontVariant: ['tabular-nums'] }}>{then}</Text>}
          </View>
        )}
      </View>
    );
  };
  const inside = (l: Level) => (
    <>
      {l.kind === 'hall' && !l.ground && <Body mute>{l.no && !l.shops ? 'Gates and tickets' : 'Gates, tickets and shops'}</Body>}
      {!!l.also.length && <Body mute>{l.also.map((x, n) => (n ? x.replace(/^(Ticket|Transfer|Street|Underpass)/, (w) => w.toLowerCase()) : x)).join(', ')}</Body>}
      {l.kind === 'street' && !l.exits.length && !l.rows.length && <Body mute>The way in</Body>}
      {numbers(l).map(train)}
      {l.exits.map(({ id, at }) => ({ id, at: at === id ? '' : at })).map((e) => (
        <View key={e.id} accessible accessibilityLabel={`Exit ${e.id}${e.at ? `, ${e.at}` : ''}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 38 }}>
          <View style={{ minWidth: 34, minHeight: 26, paddingHorizontal: 6, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: c.glow }}><Text style={{ color: inkOn(c.glow), fontFamily: fonts.heavy, fontSize: 13 }}>{e.id}</Text></View>
          <Text numberOfLines={2} style={{ flex: 1, color: e.at ? c.ink : c.mute, fontFamily: fonts.medium, fontSize: 14, lineHeight: 19 }}>{e.at || `Exit ${e.id}`}</Text>
        </View>
      ))}
    </>
  );
  const title = (text: string) => <Text accessibilityRole="header" numberOfLines={2} style={{ flex: 1, color: c.ink, fontFamily: fonts.bold, fontSize: 18 }}>{text}</Text>;
  const live = !!got && levels.some((l) => numbers(l).some((s) => ofSide(r, i, s, got.times).length));

  if (flat || failed) return (
    <Place title={name} note={`${levels.length} levels`}>
      {levels.map((l, n) => <Lines key={n}><View style={{ paddingVertical: 12, gap: 6 }}>{title([l.no, l.title].filter(Boolean).join(' · '))}{inside(l)}</View></Lines>)}
      {live ? <Source cc={cc} /> : <Planners all={credits(plan, trains)} />}
    </Place>
  );
  const l = levels[on];
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Inside name={name} levels={levels} on={on} room={{ top: head, bottom: card, right: picker + 20 }} due={(s) => (asked.length && !got && Date.now() - opened < WAITS ? [] : due(r, i, s, got, Date.now(), trains))} onPick={(n) => setOn(n === on ? -1 : n)} onFail={() => setFailed(true)}>
        <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, top: 0 }} onLayout={(e) => setHead(e.nativeEvent.layout.height)}>
          <Head title={name} onBack={() => (router.canGoBack() ? router.back() : router.dismissTo('/map'))} />
        </View>
        <View pointerEvents="box-none" style={{ position: 'absolute', right: 12, top: head + 6, bottom: card + 6 }} onLayout={(e) => setPicker(e.nativeEvent.layout.width)}>
          <ScrollView accessibilityRole="radiogroup" accessibilityLabel="Levels" style={{ flexGrow: 0, borderRadius: 24, borderWidth: 1, borderColor: c.line, backgroundColor: c.card }} contentContainerStyle={{ padding: 4, gap: 2 }} showsVerticalScrollIndicator={false}>
            {[undefined, ...levels].map((x, k) => {
              const n = k - 1, mine = n === on, ink = mine ? c.accentInk : c.ink, its = x ? [...new Map(numbers(x).filter(says).map((s) => [`${says(s)} ${s.marks[0]!.colour}`, s])).values()].slice(0, 4) : [];
              return (
                <Pressable key={n} accessibilityRole="radio" accessibilityState={{ checked: mine }} accessibilityLabel={x ? [x.no, x.title].filter(Boolean).join(', ') : 'All levels'} onPress={() => setOn(n)}
                  style={({ pressed }) => ({ minWidth: 54, minHeight: 44, padding: 6, borderRadius: 20, flexDirection: 'row', flexWrap: 'wrap', maxWidth: 88, alignItems: 'center', alignContent: 'center', justifyContent: 'center', gap: 4, backgroundColor: mine ? c.accent : 'transparent', opacity: pressed ? 0.6 : 1 })}>
                  {its.length ? its.map((s, q) => <View key={q} style={{ minWidth: 24, height: 26, paddingHorizontal: 4, borderRadius: 8, alignItems: 'center', justifyContent: 'center', borderWidth: mine ? 1.5 : 0, borderColor: '#FFFFFF', backgroundColor: s.marks[0]!.colour }}><Text numberOfLines={1} style={{ color: inkOn(s.marks[0]!.colour), fontFamily: fonts.heavy, fontSize: 12 }}>{says(s)}</Text></View>)
                    : <Text style={{ color: ink, fontFamily: fonts.bold, fontSize: 13 }}>{!x ? 'All' : x.no || (x.kind === 'street' ? 'Street' : x.kind === 'hall' ? 'Hall' : 'Trains')}</Text>}
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
        <View pointerEvents="box-none" style={{ position: 'absolute', left: 12, right: 12, bottom: 0, paddingBottom: inset.bottom + 12 }} onLayout={(e) => setCard(e.nativeEvent.layout.height)}>
          <Panel>
            <View accessibilityLiveRegion="polite" style={{ paddingTop: 6, gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                {title(l ? [l.no, l.title].filter(Boolean).join(' · ') : `${levels.length} levels`)}
                {!live && !!l?.rows.length && trains.some((n) => n.times.length) && <><Ic path={P.clock} color={c.mute} size={16} /><Text style={{ color: c.mute, fontFamily: fonts.bold, fontSize: 13 }}>Timetable</Text></>}
                {live && !!l?.rows.length && <><View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.accent }} /><Text style={{ color: c.accentText, fontFamily: fonts.bold, fontSize: 13 }}>Live</Text></>}
              </View>
              {l ? <ScrollView style={{ maxHeight: height * 0.26, flexGrow: 0 }}>{inside(l)}</ScrollView> : <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 }}>Drag to turn, tap a level to look inside. {levels[0]!.drawn ? `${EXACT} ${halls!.credit}.` : levels.some((x) => x.plan) ? DRAWN : levels.some((x) => x.no) ? (cc === 'SG' ? `${BUILT}${levels[0]!.long ? ' Length: URA, data.gov.sg.' : ''}` : FLOORS) : TYPICAL}</Text>}
              {!!l?.rows.length && (live ? <Source cc={cc} /> : <Planners all={credits(plan, trains)} />)}
            </View>
          </Panel>
        </View>
      </Inside>
    </View>
  );
}
