import { useState } from 'react';
import { Platform, ScrollView, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { dayAt, timeAt, type Plan } from '@zia/shared';
import { useFamily, useNow } from '../../../src/family/store';
import { useKeyboard } from '../../../src/map/FindPlace';
import { Head, Line, Lines } from '../../../src/parts';
import { P } from '../../../src/paths';
import { canBring } from '../../../src/plans/phone';
import { changed, dayOnly, dayShort, EVERY, hours, reminders, remindSays } from '../../../src/plans/plans';
import { DaySheet, RemindSheet, RepeatSheet, TimeSheet } from '../../../src/plans/sheets';
import { change, here, newId, usePlans } from '../../../src/plans/store';
import { Which } from '../../../src/plans/Which';
import { Who } from '../../../src/plans/Who';
import { askToRing, canPush, mayRing } from '../../../src/sos/push';
import { Ic } from '../../../src/sos/parts';
import { useTheme } from '../../../src/theme';
import { Body, Button } from '../../../src/ui';

// The next full hour, and one hour long
function first(day: string, now: number, zone: string): Plan {
  const h = day === dayAt(now, zone) ? Math.min(23, Number(timeAt(now, zone).slice(0, 2)) + 1) : 9;
  const at = (n: number) => `${String(n % 24).padStart(2, '0')}:00`;
  return { title: '', day, from: at(h), to: at(h + 1), zone, who: [], every: null, until: null, remind: 60 };
}

export default function EditPlan() {
  const { c, fonts, radius } = useTheme();
  const { space: of, id, day: asked } = useLocalSearchParams<{ space: string; id?: string; day?: string }>();
  const f = useFamily(), space = f.spaces.find((s) => s.id === of), plans = usePlans(of), now = useNow(), zone = here(), today = dayAt(now, zone);
  const old = id ? plans.all.get(id)?.p : undefined;
  const [draft, setDraft] = useState<Plan>(() => (old ? { ...old, day: asked ?? old.day } : first(asked ?? today, now, zone)));
  const [open, setOpen] = useState<'day' | 'time' | 'repeat' | 'remind' | 'which' | null>(null);
  const keyboard = useKeyboard(), bottom = useSafeAreaInsets().bottom;
  const people = f.people[of] ?? [];
  const back = () => (router.canGoBack() ? router.back() : router.dismissTo('/plans'));
  const set = (p: Partial<Plan>) => setDraft((d) => {
    const n = { ...d, ...p };
    if (!n.from) n.to = null; else n.days = undefined;
    if (n.remind !== null && !reminders(n).some(([m]) => m === n.remind)) n.remind = n.from ? 60 : 1_440;
    if (n.until && n.until < n.day) n.until = null;
    return n;
  });
  const title = draft.title.trim();
  const ready: Plan = { ...draft, title, place: draft.place?.trim() || undefined, note: draft.note?.trim() || undefined };
  function put(only: boolean) {
    if (id && old) change(of, changed(id, old, asked ?? old.day, only, ready, newId())); else change(of, [{ id: newId(), plan: ready }]);
    if (ready.remind !== null && canPush) void mayRing().then((m) => (!m.on && m.ask ? askToRing() : null)).catch(() => undefined);
    router.dismissTo(`/plans?day=${ready.day}&n=${Date.now()}`);
  }
  if (!space || (id && !old && plans.ready)) return <View style={{ flex: 1, backgroundColor: c.bg }}><Head title="" onBack={back} /><View style={{ padding: 20 }}><Body mute>This plan is not there any more.</Body></View></View>;
  const box = { color: c.ink, fontFamily: fonts.semibold, fontSize: 16, paddingVertical: 8, flex: 1, outlineColor: 'transparent' } as const;
  const icon = (path: string) => <View style={{ width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ic path={path} color={c.ink} size={20} /></View>;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingBottom: keyboard }}>
      <Head title={id ? 'Change plan' : 'New plan'} note={space.name} onBack={back} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 6, paddingBottom: 16, gap: 16, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        <TextInput value={draft.title} onChangeText={(v) => set({ title: v })} maxLength={80} autoFocus={!id} placeholder="What is planned?" placeholderTextColor={c.mute} accessibilityLabel="What is planned?" returnKeyType="done"
          style={{ backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 18, paddingVertical: 15, color: c.ink, fontFamily: fonts.bold, fontSize: 18, outlineColor: c.accent }} />
        {!id && !draft.title && canBring && <Button small ghost icon={P.day} title="Choose from this phone’s calendar" onPress={() => router.push(`/plans/bring?space=${of}`)} />}
        <Who title="Who is it for?" people={people} me={f.me} who={draft.who} onChange={(who) => set({ who })} />
        <Lines>
          <Line icon={P.day} title="Day" value={dayShort(draft.day, today)} onPress={() => setOpen('day')} />
          <Line icon={P.clock} title="Time" value={hours(draft)} onPress={() => setOpen('time')} />
          <Line icon={P.again} title="Repeat" value={draft.every ? `${EVERY[draft.every]}${draft.until ? ` to ${dayOnly(draft.until, today)}` : ''}` : 'No'} onPress={() => setOpen('repeat')} />
          <Line icon={P.bell} title="Remind" value={remindSays(draft)} onPress={() => setOpen('remind')} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 13, minHeight: 62 }}>{icon(P.pin)}<TextInput value={draft.place ?? ''} onChangeText={(v) => set({ place: v })} maxLength={80} placeholder="Place" placeholderTextColor={c.mute} accessibilityLabel="Place" style={box} /></View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 13, minHeight: 62 }}>{icon(P.note)}<TextInput value={draft.note ?? ''} onChangeText={(v) => set({ note: v })} maxLength={500} multiline {...(Platform.OS === 'web' && { rows: Math.min(5, (draft.note ?? '').split('\n').length) })} placeholder="Note" placeholderTextColor={c.mute} accessibilityLabel="Note" style={[box, { maxHeight: 120 }]} /></View>
        </Lines>
      </ScrollView>
      <View style={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: keyboard ? 10 : Math.max(bottom, 8) + 8, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        <Button title="Save" disabled={!title} onPress={() => (old?.every ? setOpen('which') : put(false))} />
      </View>
      {open === 'day' && <DaySheet title="Which day?" value={draft.day} today={today} onPick={(day) => { set({ day }); setOpen(null); }} onClose={() => setOpen(null)} />}
      {open === 'time' && <TimeSheet value={draft} onPick={(t) => { set(t); setOpen(null); }} onClose={() => setOpen(null)} />}
      {open === 'repeat' && <RepeatSheet value={draft} today={today} onPick={(r) => { set(r); setOpen(null); }} onClose={() => setOpen(null)} />}
      {open === 'remind' && <RemindSheet value={draft} onPick={(remind) => { set({ remind }); setOpen(null); }} onClose={() => setOpen(null)} />}
      {open === 'which' && <Which title="Change which?" day={dayOnly(asked ?? draft.day, today)} yes="Change" onPick={put} onClose={() => setOpen(null)} />}
    </View>
  );
}
