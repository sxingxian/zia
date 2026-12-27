import { useEffect, useState } from 'react';
import { AppState, Linking, View } from 'react-native';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { ALWAYS } from '@zia/shared';
import { avatarOf } from '../../../src/family/avatars';
import { Face } from '../../../src/family/Face';
import { clock, nameOf } from '../../../src/family/say';
import { guards, useFamily, useNow } from '../../../src/family/store';
import { Above, Line, Lines } from '../../../src/parts';
import { P } from '../../../src/paths';
import { askToRing, canPush, mayRing } from '../../../src/sos/push';
import { mayChat } from '../../../src/things/chat';
import { chat, useChat } from '../../../src/things/store';
import { Button, Label, Screen, Switcher, TextButton, Title } from '../../../src/ui';

const HOUR = 3_600_000;
const morning = (now: number) => { const d = new Date(now); d.setHours(8, 0, 0, 0); return d.getTime() > now ? d.getTime() : d.setDate(d.getDate() + 1); };

export default function ChatSettings() {
  const { space: id } = useLocalSearchParams<{ space: string }>();
  const f = useFamily(), all = useChat(id), now = useNow();
  const [ring, setRing] = useState<{ on: boolean; ask: boolean } | null>(null);
  useEffect(() => {
    if (!canPush) return;
    const look = () => void mayRing().then(setRing, () => undefined);
    look();
    const s = AppState.addEventListener('change', (a) => { if (a === 'active') look(); });
    return () => s.remove();
  }, []);
  const space = f.spaces.find((s) => s.id === id);
  if (!f.ready) return null;
  if (!space || !mayChat(space.role, all, f.me)) return <Redirect href="/chat" />;
  const people = f.people[id] ?? [];
  const children = guards(space.role) ? people.filter((p) => p.role === 'child') : [];
  const hidden = people.filter((p) => all.hidden.includes(p.id));
  const off = all.quiet >= ALWAYS, quiet = !off && all.quiet > now;
  return (
    <Screen footer={<Button ghost grow={1} title="Done" onPress={() => (router.canGoBack() ? router.back() : router.dismissTo('/chat'))} />}>
      <Label>{space.name}</Label>
      <Title>Chat settings</Title>

      <Above>For you</Above>
      <Lines>
        <Line icon={P.bell} title="Tell me about messages" note={quiet ? `Quiet until ${clock(all.quiet)}` : 'SOS alarms always come through'} end={<Switcher label="Tell me about messages" value={!off && !quiet} onChange={(on) => chat.quiet(id, on ? 0 : ALWAYS)} />} />
        {!off && !quiet && <View style={{ flexDirection: 'row', gap: 10, paddingVertical: 12 }}><Button small ghost grow={1} title="Quiet for 1 hour" onPress={() => chat.quiet(id, Date.now() + HOUR)} /><Button small ghost grow={1} title="Until morning" onPress={() => chat.quiet(id, morning(Date.now()))} /></View>}
        {ring && !ring.on && <Line title="This phone shows no notifications" note="Also none for an SOS" end={<TextButton title="Turn on" onPress={() => void (ring.ask ? askToRing().then(() => mayRing()).then(setRing) : Linking.openSettings()).catch(() => undefined)} />} />}
      </Lines>

      {children.length > 0 && <><Above>For the children</Above>
        <Lines>{children.map((p) => <Line key={p.id} face={<Face id={avatarOf(p)} size={44} />} title={`${nameOf(p)} can use the chat`} note={all.children[p.id] ? 'Can read and write here' : 'Cannot read or write here'} end={<Switcher label={`${nameOf(p)} can use the chat`} value={!!all.children[p.id]} onChange={(on) => chat.allow(id, p.id, on)} />} />)}</Lines></>}

      {hidden.length > 0 && <><Above>Hidden from you</Above>
        <Lines>{hidden.map((p) => <Line key={p.id} face={<Face id={avatarOf(p)} size={44} />} title={nameOf(p)} end={<TextButton title="Show again" onPress={() => chat.hide(id, p.id, false)} />} />)}</Lines></>}

      <Above>For everyone</Above>
      <Lines>
        <Line icon={P.clock} title="Kept for one year" note="Then messages are deleted for good" />
        <Line icon={P.shield} title={`Only ${space.name} can read here`} note="No ads. We only see what is reported." />
      </Lines>
    </Screen>
  );
}
