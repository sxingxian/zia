// What someone chooses about a plan, each from below
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { REPEATS, type Plan } from '@zia/shared';
import { Over } from '../Over';
import { Line, Lines, Round } from '../parts';
import { P } from '../paths';
import { useTheme } from '../theme';
import { Button, Switcher, Tick, Title } from '../ui';
import { Days } from './Days';
import { clockOf, dayOnly, EVERY, reminders } from './plans';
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

const plus = (t: string, n: number) => { const [h, m] = t.split(':').map(Number) as [number, number], x = (((h * 60 + m + n) % 1_440) + 1_440) % 1_440; return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
const minutes = (a: string, b: string) => { const n = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)); return (n(b) - n(a) + 1_440) % 1_440; };

export function TimeSheet({ value, onPick, onClose }: { value: Plan; onPick: (t: Pick<Plan, 'from' | 'to' | 'days'>) => void; onClose: () => void }) {
  const { c, fonts, radius } = useTheme();
  const [from, setFrom] = useState(value.from ?? '09:00'), [to, setTo] = useState<string | null>(value.from ? value.to : '10:00');
  const [whole, setWhole] = useState(!value.from), [days, setDays] = useState(value.days ?? 1), [end, setEnd] = useState(false);
  const half = (name: string, t: string | null, on: boolean, press: () => void) => (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`${name}, ${t ? clockOf(t) : 'no time'}`} onPress={press}
      style={({ pressed }) => ({ flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: radius.md, borderWidth: 2, borderColor: on ? c.accent : c.line, backgroundColor: c.card, opacity: pressed ? 0.6 : 1 })}>
      <Text style={{ color: c.mute, fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 }}>{name}</Text>
      <Text style={{ color: t ? c.ink : c.mute, fontFamily: fonts.bold, fontSize: 18, lineHeight: 24 }}>{t ? clockOf(t) : 'Not set'}</Text>
    </Pressable>
  );
  const set = (t: string) => { if (end) return setTo(t); if (to) setTo(plus(t, minutes(from, to))); setFrom(t); }; // it stays as long as it was
  return (
    <Over onClose={onClose}>
      <Title>What time?</Title>
      {!whole && <View style={{ flexDirection: 'row', gap: 10 }}>{half('Starts', from, !end, () => setEnd(false))}{half('Ends', to, end, () => { setEnd(true); if (!to) setTo(plus(from, 60)); })}</View>}
      {!whole && <Clock key={String(end)} value={end ? to ?? from : from} onChange={set} />}
      <Lines>
        <Line icon={P.day} title="All day" end={<Switcher label="All day" value={whole} onChange={(v) => { setWhole(v); setEnd(false); }} />} />
        {whole && <Line icon={P.again} title={days === 1 ? '1 day' : `${days} days`} end={<View style={{ flexDirection: 'row', gap: 8 }}><Round path={P.less} label="One day less" disabled={days < 2} onPress={() => setDays(days - 1)} /><Round path={P.plus} label="One day more" disabled={days > 59} onPress={() => setDays(days + 1)} /></View>} />}
        {!whole && end && <Line icon={P.close} title="No end time" onPress={() => { setTo(null); setEnd(false); }} />}
      </Lines>
      <Button title="Done" onPress={() => onPick(whole ? { from: null, to: null, days: days > 1 ? days : undefined } : { from, to: to === from ? null : to, days: undefined })} />
    </Over>
  );
}

function Choose<T>({ all, value, onPick }: { all: [T, string][]; value: T; onPick: (v: T) => void }) {
  const { c } = useTheme();
  return <View accessibilityRole="radiogroup"><Lines>{all.map(([v, name]) => <Line key={name} checked={v === value} title={name} end={v === value ? <Tick color={c.accentText} size={22} /> : null} onPress={() => onPick(v)} />)}</Lines></View>;
}

export function RepeatSheet({ value, today, onPick, onClose }: { value: Plan; today: string; onPick: (r: Pick<Plan, 'every' | 'until'>) => void; onClose: () => void }) {
  const [every, setEvery] = useState(value.every), [until, setUntil] = useState(value.until), [day, setDay] = useState(false);
  if (day) return <DaySheet title="Until which day?" value={until ?? value.day} today={today} onPick={(d) => { setUntil(d < value.day ? value.day : d); setDay(false); }} onClose={() => setDay(false)} />;
  return (
    <Over onClose={onClose}>
      <Title>How often?</Title>
      <Choose all={[[null, 'Just once'], ...REPEATS.map((r) => [r, EVERY[r]] as [Plan['every'], string])]} value={every} onPick={setEvery} />
      {every && <Lines><Line icon={P.day} title="Until" value={until ? dayOnly(until, today) : 'No end'} onPress={() => setDay(true)} />{until && <Line icon={P.close} title="No end" onPress={() => setUntil(null)} />}</Lines>}
      <Button title="Done" onPress={() => onPick({ every, until: every ? until : null })} />
    </Over>
  );
}

export function RemindSheet({ value, onPick, onClose }: { value: Plan; onPick: (n: number | null) => void; onClose: () => void }) {
  return (
    <Over onClose={onClose}>
      <Title>Remind when?</Title>
      <Choose all={[[null, 'No reminder'], ...reminders(value)]} value={value.remind} onPick={onPick} />
    </Over>
  );
}
