import { useEffect, useState } from 'react';
import { Share, Text, View } from 'react-native';
import { good, sum } from '../src/ridetest/ride';
import { end, result, running, start, useNotes } from '../src/ridetest/tasks';
import { useTheme } from '../src/theme';
import { Body, Button, Card, ErrorText, Label, Screen, Title } from '../src/ui';

const STEPS = ['Tap Start, then lock the phone and put it away.', 'Take one bus ride of 10 minutes or more. Wait 5 minutes with the phone locked before and after it.', 'Come back here, tap End and share the result.'];

export default function RideTest() {
  const { c, fonts } = useTheme();
  const notes = useNotes();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, tick] = useState(0);
  const on = running(notes);
  useEffect(() => { if (!on) return; const t = setInterval(() => tick((n) => n + 1), 5_000); return () => clearInterval(t); }, [on]);
  const x = sum(notes, Date.now());
  const exact = notes.findLast((n) => n.k === 'on' || n.k === 'off')?.k === 'on';
  const places = x.rides.reduce((n, q) => n + q.places, 0);

  async function go(what: () => Promise<unknown>) {
    setBusy(true); setError(null);
    try { await what(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const line = (label: string, value: string) => (
    <View key={label} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 16 }}>
      <Text style={{ color: c.mute, fontFamily: fonts.medium, fontSize: 15 }}>{label}</Text>
      <Text style={{ flexShrink: 1, textAlign: 'right', color: c.ink, fontFamily: fonts.bold, fontSize: 15 }}>{value}</Text>
    </View>
  );
  const cost = (b: typeof x.battery.exact) => (b ? `${b.percent}% an hour` : 'Not known yet');

  return (
    <Screen footer={on ? <Button grow={1} busy={busy} title="End" onPress={() => void go(end)} /> : (
      <>
        <Button grow={1} ghost={x.done} busy={busy} title={x.done ? 'Start again' : 'Start'} onPress={() => void go(start)} />
        {x.done && <Button grow={1.4} title="Share result" onPress={() => void go(() => Share.share({ message: result() }))} />}
      </>
    )}>
      <Label>Zia ride test</Label>
      <Title>{on ? 'Running. Lock the phone now' : x.done ? (good(x) ? 'It worked on this phone' : 'Finished') : 'Does it work with the phone locked?'}</Title>
      {(on || x.done) ? (
        <Card>
          {line('Time', `${x.minutes} min`)}
          {line('Rough places', `${x.rough}`)}
          {line('Exact places', on && exact ? `${places}, on now` : `${places}`)}
          {line('Battery, rough only', cost(x.battery.rough))}
          {line('Battery, exact', cost(x.battery.exact))}
        </Card>
      ) : (
        <Card>{STEPS.map((s, i) => (
          <View key={s} style={{ flexDirection: 'row', gap: 12 }}>
            <Text style={{ width: 18, color: c.accentText, fontFamily: fonts.heavy, fontSize: 16, lineHeight: 24 }}>{i + 1}</Text>
            <View style={{ flex: 1 }}><Body>{s}</Body></View>
          </View>
        ))}</Card>
      )}
      <Body mute>Your places stay on this phone and are not stored. The result only has numbers: how many came, how late, how exact, and the battery. The test ends by itself after 3 hours.</Body>
      <ErrorText>{error ?? x.fails.at(-1)}</ErrorText>
    </Screen>
  );
}
