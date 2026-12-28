// Events from the phone's own calendar: someone chooses which of them the family gets. Nothing is chosen before that.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, Linking, Pressable, SectionList, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { dayAt, momentOf, plusDays } from '@zia/shared';
import { useFamily, useNow } from '../../../src/family/store';
import { Over } from '../../../src/Over';
import { Above, Banner, Head, Line, Lines } from '../../../src/parts';
import { P } from '../../../src/paths';
import { AHEAD, bringIn, find, MOST, type Brought, type Found } from '../../../src/plans/bring';
import { askToBring, canBring, mayBring, readPhone, type May, type Read } from '../../../src/plans/phone';
import { clockOf, dayNamed, everySays } from '../../../src/plans/plans';
import { change, here, newId, usePlans } from '../../../src/plans/store';
import { Who } from '../../../src/plans/Who';
import { askToRing, canPush, mayRing } from '../../../src/sos/push';
import { Ic } from '../../../src/sos/parts';
import { shelf } from '../../../src/things/disk';
import { useTheme } from '../../../src/theme';
import { Body, Button, ErrorText, Switcher, TextButton, Tick, Title } from '../../../src/ui';

const events = (n: number) => `${n} ${n === 1 ? 'event' : 'events'}`;
const WIDE = clockOf('20:00').length > 5 ? 74 : 56;

function Row({ f, day, first, last, on, onPress }: { f: Found; day: string; first: boolean; last: boolean; on: boolean; onPress: () => void }) {
  const { c, fonts, radius } = useTheme();
  const p = f.plans[0]!, here = f.state === 'here', time = p.from ? new Date(f.start).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : 'All day';
  const until = (p.days ?? 1) > 1 ? `${p.days} days` : p.from && p.to ? `Until ${clockOf(p.to)}` : '';
  const note = f.state === 'moved' ? 'Changed on your phone' : [until, p.place, p.every && everySays(p)].filter(Boolean).join(', ');
  return (
    <Pressable disabled={here} accessibilityRole="checkbox" accessibilityState={{ checked: here || on, disabled: here }} accessibilityLabel={[p.title, dayNamed(p.day, day), time, note, here && 'In Zia already'].filter(Boolean).join(', ')} onPress={onPress}
      style={({ pressed }) => ({ backgroundColor: c.card, borderColor: c.line, borderLeftWidth: 1, borderRightWidth: 1, borderTopWidth: first ? 1 : 0, borderBottomWidth: last ? 1 : 0, borderTopLeftRadius: first ? radius.md : 0, borderTopRightRadius: first ? radius.md : 0, borderBottomLeftRadius: last ? radius.md : 0, borderBottomRightRadius: last ? radius.md : 0, paddingHorizontal: 16, opacity: pressed ? 0.6 : 1 })}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 12, borderTopWidth: first ? 0 : 1, borderColor: c.line }}>
        <Text numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2} style={{ width: WIDE, color: here ? c.mute : c.ink, fontFamily: fonts.bold, fontSize: 15, lineHeight: 20 }}>{time}</Text>
        <View style={{ width: 3, alignSelf: 'stretch', borderRadius: 2, backgroundColor: here ? c.line : c.accent }} />
        <View style={{ flex: 1, gap: 1 }}>
          <Text numberOfLines={2} style={{ color: here ? c.mute : c.ink, fontFamily: fonts.bold, fontSize: 16, lineHeight: 22 }}>{p.title}</Text>
          {!!note && <Text numberOfLines={2} style={{ color: f.state === 'moved' ? c.glowText : c.mute, fontFamily: f.state === 'moved' ? fonts.semibold : fonts.regular, fontSize: 14, lineHeight: 19 }}>{note}</Text>}
        </View>
        {here ? <Text style={{ color: c.mute, fontFamily: fonts.semibold, fontSize: 12, lineHeight: 16, borderWidth: 1, borderColor: c.line, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1 }}>In Zia</Text>
          : <View style={{ width: 26, height: 26, borderRadius: 8, borderWidth: 2, borderColor: on ? c.accent : c.mute, backgroundColor: on ? c.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>{on && <Tick color={c.accentInk} />}</View>}
      </View>
    </Pressable>
  );
}

export default function Bring() {
  const { c, fonts } = useTheme(), bottom = Math.max(useSafeAreaInsets().bottom, 8) + 8;
  const { space: of } = useLocalSearchParams<{ space: string }>();
  const f = useFamily(), space = f.spaces.find((s) => s.id === of), plans = usePlans(of), zone = here(), today = dayAt(useNow(), zone);
  const [may, setMay] = useState<May | null>(null), [got, setGot] = useState<Read | null>(null), [brought, setBrought] = useState<Brought | null>(null);
  const [failed, setFailed] = useState(false), [only, setOnly] = useState<string | null>(null), [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState<'calendar' | 'add' | null>(null), [who, setWho] = useState<string[] | null>(null), [remind, setRemind] = useState(false);
  const back = () => (router.canGoBack() ? router.back() : router.dismissTo('/plans'));

  // What the phone allows may change in its settings, and its calendar in another app
  const look = useCallback(() => void mayBring().then(setMay, () => setMay('no')), []);
  const read = useCallback(() => {
    setFailed(false);
    const from = momentOf(today, '00:00', zone);
    readPhone(from, momentOf(plusDays(today, AHEAD), '00:00', zone), zone).then(setGot, (e: Error) => { console.warn('calendar:', e.message); setFailed(true); });
  }, [today, zone]);
  useEffect(() => { look(); void shelf.load(`brought.${of}`).then((t) => setBrought(t ? (JSON.parse(t) as Brought) : {})).catch(() => setBrought({})); }, [of, look]);
  useEffect(() => { if (may === 'yes') read(); }, [may, read]);
  useEffect(() => { const s = AppState.addEventListener('change', (x) => { if (x === 'active') { look(); if (may === 'yes') read(); } }); return () => s.remove(); }, [look, read, may]);

  const all = useMemo(() => (got && brought && plans.ready ? find(got.events, plans, brought, today, zone) : null), [got, brought, plans, today, zone]);
  const shown = useMemo(() => (only ? all?.filter((x) => x.calendar === only) : all) ?? [], [all, only]);
  const days = useMemo(() => {
    const m = new Map<string, Found[]>();
    for (const x of shown) { const d = dayAt(x.start, zone); m.set(d, [...(m.get(d) ?? []), x]); }
    return [...m].map(([day, data]) => ({ day, data }));
  }, [shown, zone]);
  const free = shown.filter((x) => x.state !== 'here'), taken = (all ?? []).filter((x) => chosen.has(x.key) && x.state !== 'here'), many = taken.reduce((n, x) => n + x.plans.length, 0);
  const full = free.length > 0 && free.every((x) => chosen.has(x.key));
  const flip = (keys: string[], on: boolean) => setChosen((old) => { const s = new Set(old); for (const k of keys) if (on) s.add(k); else s.delete(k); return s; });
  const moved = taken.length > 0 && taken.every((x) => x.state === 'moved'), name = got?.calendars.find((x) => x.id === only)?.name;

  function add() {
    const r = bringIn(taken, plans, brought!, { who: who ?? (f.me ? [f.me] : []), remind }, today, newId);
    change(of, r.change);
    void shelf.save(`brought.${of}`, JSON.stringify(r.brought)).catch((e: Error) => console.warn('calendar:', e.message));
    if (remind && canPush) void mayRing().then((m) => (!m.on && m.ask ? askToRing() : null)).catch(() => undefined);
    const day = dayAt(taken[0]!.start, zone);
    router.dismissTo(`/plans?day=${day < today ? today : day}&n=${Date.now()}`);
  }

  const foot = (children: React.ReactNode) => <View style={{ gap: 8, paddingHorizontal: 20, paddingTop: 10, paddingBottom: bottom, width: '100%', maxWidth: 560, alignSelf: 'center' }}>{children}</View>;
  if (!space || !canBring) return <View style={{ flex: 1, backgroundColor: c.bg }}><Head title="" onBack={back} /><View style={{ padding: 20 }}><Body mute>{space ? 'This works in the Zia app on your phone.' : 'This space is not there any more.'}</Body></View></View>;
  if (may !== 'yes') return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Head title="From your phone" note={space.name} onBack={back} />
      {may && <>
        <View style={{ flex: 1, padding: 20, gap: 16, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
          <Title>Bring in your events</Title>
          <Body mute>Zia shows you the calendars on this phone. Your family sees only the events you choose.</Body>
          <Lines>
            <Line icon={P.family} title="Name, time and place" note="What your family sees" />
            <Line icon={P.hidden} title="Notes, links and guests" note="Stay on this phone" />
          </Lines>
          {may === 'no' && <Body mute>Zia may not see your calendar yet. You can allow it in your phone’s settings.</Body>}
        </View>
        {foot(may === 'no' ? <Button title="Open settings" onPress={() => void Linking.openSettings()} /> : <Button title="Show my events" onPress={() => void askToBring().then(setMay, () => setMay('no'))} />)}
      </>}
    </View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Head title="From your phone" note="Tick what your family may see" onBack={back} />
      <SectionList sections={days} keyExtractor={(x) => x.key} stickySectionHeadersEnabled={false} initialNumToRender={14} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 16, width: '100%', maxWidth: 560, alignSelf: 'center' }}
        ListHeaderComponent={!all ? <></> : <View style={{ gap: 4 }}>
          {!!got!.lost.length && <Banner icon={P.day}>{`Zia could not read: ${got!.lost.join(', ')}`}</Banner>}
          {got!.calendars.length > 1 && <Lines><Line icon={P.day} title="Calendar" value={name ?? 'All'} onPress={() => setOpen('calendar')} /></Lines>}
          {/* all at once only from one calendar that someone chose, so that work does not slip in */}
          {(only || got!.calendars.length === 1) && free.length > 1 && <View style={{ alignItems: 'flex-end', paddingHorizontal: 4 }}><TextButton title={full ? 'Untick all' : `Tick all ${free.length}`} onPress={() => flip(free.map((x) => x.key), !full)} /></View>}
        </View>}
        renderSectionHeader={({ section }) => <View style={{ paddingTop: 16, paddingBottom: 12 }}><Above>{dayNamed(section.day, today)}</Above></View>}
        renderItem={({ item, index, section }) => <Row f={item} day={today} first={!index} last={index === section.data.length - 1} on={chosen.has(item.key)} onPress={() => flip([item.key], !chosen.has(item.key))} />}
        ListEmptyComponent={failed && !got ? <View style={{ alignItems: 'center', gap: 14, paddingVertical: 36 }}><ErrorText>Zia could not read your calendar.</ErrorText><Button small ghost title="  Try again  " onPress={read} /></View> : all ? <View style={{ alignItems: 'center', paddingVertical: 36 }}><Body mute mid>No events in the next 12 months</Body></View> : <></>} />
      {!!all?.length && foot(<>
        {many > MOST && <Text accessibilityLiveRegion="polite" style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, textAlign: 'center' }}>That is too many at once. Please choose fewer.</Text>}
        <Button title={taken.length ? `${moved ? 'Update' : 'Add'} ${events(taken.length)}` : 'Add events'} disabled={!taken.length || many > MOST} onPress={() => (moved ? add() : setOpen('add'))} />
      </>)}
      {open === 'calendar' && (
        <Over onClose={() => setOpen(null)}>
          <Title>Which calendar?</Title>
          <View accessibilityRole="radiogroup"><Lines>{[{ id: null, name: 'All', from: '' }, ...got!.calendars].map((x) => <Line key={x.id ?? ''} title={x.name} note={x.from === x.name ? undefined : x.from} checked={x.id === only} end={x.id === only ? <Tick color={c.accentText} size={22} /> : null} onPress={() => { setOnly(x.id); setOpen(null); }} />)}</Lines></View>
        </Over>
      )}
      {open === 'add' && (
        <Over onClose={() => setOpen(null)}>
          <Title>{`Add ${events(taken.length)}?`}</Title>
          <Who title={taken.length === 1 ? 'Who is it for?' : 'Who are they for?'} people={f.people[of] ?? []} me={f.me} who={who ?? (f.me ? [f.me] : [])} onChange={setWho} />
          <Lines><Line icon={P.bell} title="Remind in Zia, too" note="1 hour before, or the day before" end={<Switcher label="Remind in Zia, too" value={remind} onChange={setRemind} />} /></Lines>
          <Button title={`Add to ${space.name}`} onPress={add} />
        </Over>
      )}
    </View>
  );
}
