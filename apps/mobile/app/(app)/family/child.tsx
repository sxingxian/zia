import { useState } from 'react';
import { Text, View } from 'react-native';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { avatarOf } from '../../../src/family/avatars';
import { Face } from '../../../src/family/Face';
import { clock, nameOf, paused } from '../../../src/family/say';
import { family, useFamily, useNow } from '../../../src/family/store';
import { useTheme } from '../../../src/theme';
import { Button, Card, ErrorText, Label, Row, Screen, TextButton, Title, Toggle } from '../../../src/ui';

// A guardian looks after a child's sharing. The server checks all of it again.
export default function Child() {
  const { c, fonts } = useTheme();
  const { space: id, user } = useLocalSearchParams<{ space: string; user: string }>();
  const f = useFamily();
  const now = useNow();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const space = f.spaces.find((s) => s.id === id);
  const child = f.people[id]?.find((p) => p.id === user);
  if (!f.ready) return null;
  if (!space || child?.role !== 'child' || !['owner', 'guardian'].includes(space.role)) return <Redirect href="/home" />;
  const name = nameOf(child);
  const until = paused(child, now);

  async function go(what: Promise<unknown>) {
    setBusy(true); setError(null);
    try { await what; } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const phone = !child.sharing ? ['Sharing is not on yet', `${name} says yes on their own phone first.`]
    : until ? [`Paused until ${clock(until)}`, 'Then it starts again by itself.']
    : child.pauseLocked ? ['Your location is on', 'A guardian keeps it on for you. Ask them if you need a break.']
    : ['Your location is on', 'You can pause it for up to 8 hours.'];

  return (
    <Screen footer={<Button ghost grow={1} title="Done" onPress={() => (router.canGoBack() ? router.back() : router.replace('/map'))} />}>
      <Label>{space.name}</Label>
      <Title>{`${name}’s sharing`}</Title>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Face id={avatarOf(child)} size={64} />
        <Text style={{ color: c.mute, fontFamily: fonts.medium, fontSize: 15 }}>Child</Text>
      </View>
      <Card>
        <Toggle label={`${name} can pause sharing`} note={child.pauseLocked ? `Off: only a guardian can pause it for ${name}.` : 'On: for up to 8 hours at a time.'}
          value={!child.pauseLocked} onChange={(on) => { if (!busy) void go(family.lock(id, user, !on)); }} />
      </Card>
      <Card>
        <Toggle label={`An SOS rings for ${name}`} note={child.alarmsOff ? 'Off: this phone stays quiet.' : 'On: when someone in the family needs help.'}
          value={!child.alarmsOff} onChange={(on) => { if (!busy) void go(family.childAlarms(id, user, on)); }} />
      </Card>
      {child.sharing && <Row title={until ? `Paused until ${clock(until)}` : 'Give a break'} note={until ? undefined : 'Pause for 1 hour. It starts again by itself.'}
        end={<TextButton title={until ? 'Share again' : 'Pause'} onPress={() => { if (!busy) void go(family.pause(id, user, until ? 0 : 1)); }} />} />}
      <Label>{`${name}’s phone shows`}</Label>
      <Row title={phone[0]!} note={phone[1]} />
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
