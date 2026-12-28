// What someone chooses about a plan, each from below
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { mayEdit, ownsPlan, PLAN, remindersOf, REPEATS, type Plan } from '@zia/shared';
import { avatarOf } from '../family/avatars';
import { Face } from '../family/Face';
import type { Person } from '../family/family';
import { nameOf } from '../family/say';
import { Over } from '../Over';
import { Line, Lines, Round } from '../parts';
import { P } from '../paths';
import { useTheme } from '../theme';
import { Body, Button, Check, Tick, Title } from '../ui';
import { Days } from './Days';
import { dayOfWeek, dayOnly, editors, EVERY, everySays, fit, onDays, remindAll, reminders, remindSays, stepSays } from './plans';
import { Clock } from './Wheel';

export function DaySheet({ title, value, today, onPick, onClose }: { title: string; value: string; today: string; onPick: (d: string) => void; onClose: () => void }) {
  const { c, fonts } = useTheme();
  const [at, setAt] = useState(value);
  return (
    <Over onClose={onClose}>
      <View style={{ gap: 2 }}><Title>{title}</Title><Text accessibilityLiveRegion="polite" style={{ color: c.mute, fontFamily: fonts.semibold, fontSize: 16 }}>{new Date(`${at}T12:00Z`).toLocaleDateString([], { month: 'long', year: 'numeric', timeZone: 'UTC' })}</Text></View>
      <Days open at={at} chosen={value} today={today} onChoose={onPick} onTurn={setAt} />
    </Over>
  );
}

// When it starts, or when it ends. `none`: it may also have no end
export function TimeSheet({ title, value, none, onPick, onClose }: { title: string; value: string; none?: boolean; onPick: (t: string | null) => void; onClose: () => void }) {
  const [at, setAt] = useState(value);
  return (
    <Over onClose={onClose}>
      <Title>{title}</Title>
      <Clock value={at} onChange={setAt} />
      {none && <Lines><Line icon={P.close} title="No end time" onPress={() => onPick(null)} /></Lines>}
      <Button title="Done" onPress={() => onPick(at)} />
    </Over>
  );
}

function Choose<T>({ all, value, onPick }: { all: [T, string][]; value: T; onPick: (v: T) => void }) {
  const { c } = useTheme();
  return <View accessibilityRole="radiogroup"><Lines>{all.map(([v, name]) => <Line key={name} checked={v === value} title={name} end={v === value ? <Tick color={c.accentText} size={22} /> : null} onPress={() => onPick(v)} />)}</Lines></View>;
}

function Weekdays({ on, onChange }: { on: number[]; onChange: (on: number[]) => void }) {
  const { c, fonts } = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      {[0, 1, 2, 3, 4, 5, 6].map((n) => {
        const is = on.includes(n);
        return (
          <Pressable key={n} accessibilityRole="checkbox" accessibilityState={{ checked: is }} accessibilityLabel={dayOfWeek(n, 'long')} hitSlop={3} onPress={() => { const next = is ? on.filter((x) => x !== n) : [...on, n].sort((a, b) => a - b); if (next.length) onChange(next); }}
            style={({ pressed }) => ({ width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', borderWidth: is ? 0 : 1, borderColor: c.line, backgroundColor: is ? c.accent : c.card, opacity: pressed ? 0.6 : 1 })}>
            <Text allowFontScaling={false} style={{ color: is ? c.accentInk : c.ink, fontFamily: fonts.bold, fontSize: 16, lineHeight: 21 }}>{dayOfWeek(n, 'narrow')}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function RepeatSheet({ value, today, onPick, onClose }: { value: Plan; today: string; onPick: (r: Pick<Plan, 'day' | 'every' | 'step' | 'on' | 'until'>) => void; onClose: () => void }) {
  const [p, setP] = useState(value), [day, setDay] = useState(false), step = p.step ?? 1;
  const set = (n: Partial<Plan>) => setP((o) => ({ ...o, ...n }));
  if (day) return <DaySheet title="Until which day?" value={p.until ?? p.day} today={today} onPick={(d) => { set({ until: d < p.day ? p.day : d }); setDay(false); }} onClose={() => setDay(false)} />;
  return (
    <Over onClose={onClose}>
      <View style={{ gap: 4 }}><Title>How often?</Title>{p.every && <Body mute>{everySays(p)}</Body>}</View>
      <Choose all={[[null, 'Just once'], ...REPEATS.map((r) => [r, EVERY[r]] as [Plan['every'], string])]} value={p.every} onPick={(every) => set({ every, step: undefined })} />
      {p.every === 'week' && <Weekdays on={onDays(p)} onChange={(on) => set({ on })} />}
      {p.every && (
        <Lines>
          <Line icon={P.again} title={stepSays(p.every, step)} end={<View style={{ flexDirection: 'row', gap: 8 }}><Round path={P.less} label="More often" disabled={step < 2} onPress={() => set({ step: step - 1 })} /><Round path={P.plus} label="Less often" disabled={step >= PLAN.step} onPress={() => set({ step: step + 1 })} /></View>} />
          <Line icon={P.day} title="Until" value={p.until ? dayOnly(p.until, today) : 'No end'} onPress={() => setDay(true)} />
          {p.until && <Line icon={P.close} title="No end" onPress={() => set({ until: null })} />}
        </Lines>
      )}
      <Button title="Done" onPress={() => { const { day, every, step, on, until } = fit(p); onPick({ day, every, step, on, until }); }} />
    </Over>
  );
}

export function RemindSheet({ value, onPick, onClose }: { value: Plan; onPick: (r: Pick<Plan, 'remind' | 'also'>) => void; onClose: () => void }) {
  const [on, setOn] = useState(() => remindersOf(value));
  const all = [...reminders(value), ...remindersOf(value).filter((m) => !reminders(value).some(([n]) => n === m)).map((m): [number, string] => [m, remindSays({ from: value.from, remind: m })])].sort(([a], [b]) => a - b);
  return (
    <Over onClose={onClose}>
      <View style={{ gap: 4 }}><Title>Remind when?</Title><Body mute>{on.length < PLAN.reminders ? `Up to ${PLAN.reminders} times` : `${PLAN.reminders} are the most`}</Body></View>
      <Lines>{all.map(([m, name]) => { const is = on.includes(m); return <Line key={m} box checked={is} title={name} end={<Check on={is} still={!is && on.length >= PLAN.reminders} />} onPress={() => { if (is) setOn(on.filter((x) => x !== m)); else if (on.length < PLAN.reminders) setOn([...on, m]); }} />; })}</Lines>
      <Button title={on.length ? 'Done' : 'No reminder'} onPress={() => onPick(remindAll(on))} />
    </Over>
  );
}

// Who may change it, besides guardians and whoever planned it
export function EditSheet({ value, by, people, me, onPick, onClose }: { value: Plan; by: string; people: Person[]; me: string | null; onPick: (edit: Plan['edit']) => void; onClose: () => void }) {
  const [on, setOn] = useState(() => people.filter((p) => mayEdit(value, by, p.id, p.role)).map((p) => p.id));
  return (
    <Over onClose={onClose}>
      <View style={{ gap: 4 }}><Title>Who can change it?</Title><Body mute>Guardians and whoever planned it always can.</Body></View>
      <Lines>{people.map((p) => {
        const always = ownsPlan(by, p.id, p.role), is = on.includes(p.id);
        return <Line key={p.id} face={<Face id={avatarOf(p)} size={40} />} title={p.id === me ? 'You' : nameOf(p)} note={p.id === by ? 'Planned it' : always ? 'Guardian' : undefined} box checked={always ? undefined : is} end={<Check on={is} still={always} />} onPress={always ? undefined : () => setOn(is ? on.filter((x) => x !== p.id) : [...on, p.id])} />;
      })}</Lines>
      <Button title="Done" onPress={() => onPick(editors(value, by, people, on))} />
    </Over>
  );
}
