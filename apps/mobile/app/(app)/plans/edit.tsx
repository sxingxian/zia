import { useState } from 'react';
import { Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { dayAt, daysBetween, length, mayEdit, ownsPlan, weekday, type Plan } from '@zia/shared';
import { useFamily, useNow } from '../../../src/family/store';
import { useKeyboard } from '../../../src/map/FindPlace';
import { Head, Line, Lines } from '../../../src/parts';
import { P } from '../../../src/paths';
import { whoSays } from '../../../src/plans/PlanRow';
import { allDay, changed, clockOf, dayOnly, dayShort, ends, everySays, fit, handed, lastDay, later, remindSays, starts } from '../../../src/plans/plans';
import { blank, filled, saidIn } from '../../../src/plans/link';
import { canBring } from '../../../src/plans/phone';
import { DaySheet, EditSheet, RemindSheet, RepeatSheet, TimeSheet } from '../../../src/plans/sheets';
import { change, here, newId, usePlans } from '../../../src/plans/store';
import { Which } from '../../../src/plans/Which';
import { Who } from '../../../src/plans/Who';
import { askToRing, canPush, mayRing } from '../../../src/sos/push';
import { Ic } from '../../../src/sos/parts';
import { useTheme } from '../../../src/theme';
import { Body, Button, Switcher } from '../../../src/ui';

const said = (v: string) => (v.length > 18 ? { note: v } : { value: v }); // a longer one needs a line of its own
function Pill({ label, value, onPress }: { label: string; value: string; onPress: () => void }) {
  const { c, fonts } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}, ${value}`} onPress={onPress} hitSlop={4} style={({ pressed }) => ({ minHeight: 38, justifyContent: 'center', borderRadius: 12, paddingHorizontal: 11, marginLeft: -5, backgroundColor: `${c.accent}1F`, opacity: pressed ? 0.6 : 1 })}>
      <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ color: c.accentText, fontFamily: fonts.bold, fontSize: 15, lineHeight: 20 }}>{value}</Text>
    </Pressable>
  );
}

export default function EditPlan() {
  const { c, fonts, radius } = useTheme();
  const { space: of, id, day: asked, outside, ...more } = useLocalSearchParams<{ space: string; id?: string; day?: string; outside?: string }>();
  const f = useFamily(), space = f.spaces.find((s) => s.id === of), plans = usePlans(of), now = useNow(), zone = here(), today = dayAt(now, zone);
  const old = id ? plans.all.get(id)?.p : undefined;
  const [draft, setDraft] = useState<Plan>(() => (old ? { ...old, day: asked ?? old.day } : outside ? filled(saidIn({ ...more, day: asked }), now, zone) : blank(asked ?? today, now, zone)));
  const [open, setOpen] = useState<'day' | 'end' | 'from' | 'to' | 'repeat' | 'remind' | 'edit' | 'which' | null>(null);
  const keyboard = useKeyboard(), bottom = useSafeAreaInsets().bottom;
  const back = () => (router.canGoBack() ? router.back() : router.dismissTo('/plans'));
  const set = (p: Partial<Plan>) => setDraft((d) => ({ ...d, ...p }));
  const by = (id && plans.all.get(id)?.by) || f.me || '', people = f.people[of] ?? [], end = lastDay(draft);
  const onDay = (day: string) => set(fit({ ...draft, day, on: draft.on && !draft.on.includes(weekday(day)) ? [...draft.on, weekday(day)].sort((a, b) => a - b) : draft.on }));
  const can = people.filter((p) => mayEdit(draft, by, p.id, p.role)).map((p) => p.id);
  const title = draft.title.trim();
  const ready: Plan = { ...draft, title, place: draft.place?.trim() || undefined, note: draft.note?.trim() || undefined };
  function put(only: boolean) {
    if (id && old) change(of, changed(id, old, asked ?? old.day, only, ready, newId()).map((x) => (x.id !== id && x.plan ? { ...x, plan: handed(x.plan, by, f.me ?? '', people) } : x))); else change(of, [{ id: newId(), plan: ready }]);
    if (ready.remind !== null && canPush) void mayRing().then((m) => (!m.on && m.ask ? askToRing() : null)).catch(() => undefined);
    router.dismissTo(`/plans?day=${ready.day}&n=${Date.now()}`);
  }
  if (!space || (id && !old && plans.ready)) return <View style={{ flex: 1, backgroundColor: c.bg }}><Head title="" onBack={back} /><View style={{ padding: 20 }}><Body mute>This plan is not there any more.</Body></View></View>;
  const box = { color: c.ink, fontFamily: fonts.semibold, fontSize: 16, paddingVertical: 8, flex: 1, outlineColor: 'transparent' } as const;
  const icon = (path: string) => <View style={{ width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ic path={path} color={c.ink} size={20} /></View>;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingBottom: keyboard }}>
      <Head title={id ? 'Edit plan' : 'New plan'} note={space.name} onBack={back} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 6, paddingBottom: 16, gap: 16, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        {outside && <Lines><Line icon={P.link} title="From outside Zia" note="Check it, then save" /></Lines>}
        <TextInput value={draft.title} onChangeText={(v) => set({ title: v })} maxLength={80} autoFocus={!id && !draft.title} placeholder="What is planned?" placeholderTextColor={c.mute} accessibilityLabel="What is planned?" returnKeyType="done"
          style={{ backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 18, paddingVertical: 15, color: c.ink, fontFamily: fonts.bold, fontSize: 18, outlineColor: c.accent }} />
        {!id && !outside && !draft.title && canBring && <Button small ghost icon={P.day} title="Choose from this phone’s calendar" onPress={() => router.push(`/plans/bring?space=${of}`)} />}
        <Who title="Who is it for?" people={people} me={f.me} who={draft.who} onChange={(who) => set({ who })} />
        <Lines>
          <Line icon={P.clock} title="All day" end={<Switcher label="All day" value={!draft.from} onChange={(v) => setDraft((d) => allDay(d, v, blank(d.day, now, zone).from!))} />} />
          <Line title="Starts" end={<><Pill label="Starts on" value={dayShort(draft.day, today)} onPress={() => setOpen('day')} />{draft.from && <Pill label="Starts at" value={clockOf(draft.from)} onPress={() => setOpen('from')} />}</>} />
          <Line title="Ends" end={<>{(!draft.from || draft.to) && <Pill label="Ends on" value={dayShort(end, today)} onPress={() => setOpen('end')} />}{draft.from && <Pill label="Ends at" value={draft.to ? clockOf(draft.to) : 'Not set'} onPress={() => setOpen('to')} />}</>} />
          <Line icon={P.again} title="Repeat" {...said(draft.every ? `${everySays(draft)}${draft.until ? ` to ${dayOnly(draft.until, today)}` : ''}` : 'No')} onPress={() => setOpen('repeat')} />
          <Line icon={P.bell} title="Remind" {...said(remindSays(draft))} onPress={() => setOpen('remind')} />
          {people.length > 1 && !!f.me && ownsPlan(by, f.me, space.role) && <Line icon={P.pen} title="Can edit" value={can.length === people.length ? 'Everyone' : can.length > 2 ? `${can.length} people` : whoSays(can, people, f.me)} onPress={() => setOpen('edit')} />}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 13, minHeight: 62 }}>{icon(P.pin)}<TextInput value={draft.place ?? ''} onChangeText={(v) => set({ place: v })} maxLength={80} placeholder="Place" placeholderTextColor={c.mute} accessibilityLabel="Place" style={box} /></View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 13, minHeight: 62 }}>{icon(P.note)}<TextInput value={draft.note ?? ''} onChangeText={(v) => set({ note: v })} maxLength={500} multiline {...(Platform.OS === 'web' && { rows: Math.min(5, (draft.note ?? '').split('\n').length) })} placeholder="Note" placeholderTextColor={c.mute} accessibilityLabel="Note" style={[box, { maxHeight: 120 }]} /></View>
        </Lines>
      </ScrollView>
      <View style={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: keyboard ? 10 : Math.max(bottom, 8) + 8, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        <Button title="Save" disabled={!title} onPress={() => (old?.every ? setOpen('which') : put(false))} />
      </View>
      {open === 'day' && <DaySheet title="Starts on which day?" value={draft.day} today={today} onPick={(day) => { onDay(day); setOpen(null); }} onClose={() => setOpen(null)} />}
      {open === 'end' && <DaySheet title="Ends on which day?" value={end} today={today} onPick={(day) => { setDraft((d) => ends(d, Math.max(0, daysBetween(d.day, day)), d.to)); setOpen(null); }} onClose={() => setOpen(null)} />}
      {open === 'from' && <TimeSheet title="Starts at?" value={draft.from!} onPick={(t) => { setDraft((d) => starts(d, t!)); setOpen(null); }} onClose={() => setOpen(null)} />}
      {open === 'to' && <TimeSheet title="Ends at?" value={draft.to ?? later(draft.from!)} none={!!draft.to} onPick={(t) => { setDraft((d) => ends(d, length(d), t)); setOpen(null); }} onClose={() => setOpen(null)} />}
      {open === 'repeat' && <RepeatSheet value={draft} today={today} onPick={(r) => { set(r); setOpen(null); }} onClose={() => setOpen(null)} />}
      {open === 'remind' && <RemindSheet value={draft} onPick={(r) => { set(r); setOpen(null); }} onClose={() => setOpen(null)} />}
      {open === 'edit' && <EditSheet value={draft} by={by} people={people} me={f.me} onPick={(edit) => { set({ edit }); setOpen(null); }} onClose={() => setOpen(null)} />}
      {open === 'which' && <Which title="Edit which?" day={dayOnly(asked ?? draft.day, today)} yes="Edit" onPick={put} onClose={() => setOpen(null)} />}
    </View>
  );
}
