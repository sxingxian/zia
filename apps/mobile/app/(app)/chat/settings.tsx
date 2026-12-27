import { useEffect, useState } from 'react';
import { AppState, Linking, View } from 'react-native';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { ALWAYS, type Space } from '@zia/shared';
import { api } from '../../../src/api';
import { avatarOf } from '../../../src/family/avatars';
import { Face } from '../../../src/family/Face';
import { clock, nameOf } from '../../../src/family/say';
import { goneOn } from '../../../src/events/events';
import { family, guards, useFamily, useNow } from '../../../src/family/store';
import { Above, Line, Lines, Place } from '../../../src/parts';
import { P } from '../../../src/paths';
import { dayOf } from '../../../src/plus/plus';
import { askToRing, canPush, mayRing } from '../../../src/sos/push';
import { mayChat } from '../../../src/things/chat';
import { chat, useChat } from '../../../src/things/store';
import { Button, Chevron, ErrorText, Switcher, TextButton } from '../../../src/ui';

const HOUR = 3_600_000;
const morning = (now: number) => { const d = new Date(now); d.setHours(8, 0, 0, 0); return d.getTime() > now ? d.getTime() : d.setDate(d.getDate() + 1); };

export default function ChatSettings() {
  const { space: id } = useLocalSearchParams<{ space: string }>();
  const f = useFamily(), all = useChat(id), now = useNow();
  const [error, setError] = useState<string | null>(null);
  const [ring, setRing] = useState<{ on: boolean; ask: boolean } | null>(null);
  useEffect(() => {
    if (!canPush) return;
    const look = () => void mayRing().then(setRing, () => undefined);
    look();
    const s = AppState.addEventListener('change', (a) => { if (a === 'active') look(); });
    return () => s.remove();
  }, []);
  const space = f.spaces.find((s) => s.id === id);
  const rules = useRules(space, setError);
  if (!f.ready) return null;
  if (!space || !mayChat(space.role, all, f.me)) return <Redirect href="/chat" />;
  const people = f.people[id] ?? [];
  const children = guards(space.role) && !space.ends ? people.filter((p) => p.role === 'child') : [];
  const hidden = people.filter((p) => all.hidden.includes(p.id));
  const off = all.quiet >= ALWAYS, quiet = !off && all.quiet > now;
  return (
    <Place title="Chat settings" note={space.name} back="/chat">
      <Above>For you</Above>
      <Lines>
        <Line icon={P.bell} title="Tell me about messages" note={quiet ? `Quiet until ${clock(all.quiet)}` : 'SOS alarms always come through'} end={<Switcher label="Tell me about messages" value={!off && !quiet} onChange={(on) => chat.quiet(id, on ? 0 : ALWAYS)} />} />
        {!off && !quiet && <View style={{ flexDirection: 'row', gap: 10, paddingVertical: 12 }}><Button small ghost grow={1} title="Quiet for 1 hour" onPress={() => chat.quiet(id, Date.now() + HOUR)} /><Button small ghost grow={1} title="Until morning" onPress={() => chat.quiet(id, morning(Date.now()))} /></View>}
        {ring && !ring.on && <Line title="This phone shows no notifications" note="Also none for an SOS" end={<TextButton title="Turn on" onPress={() => void (ring.ask ? askToRing().then(() => mayRing()).then(setRing) : Linking.openSettings()).catch(() => undefined)} />} />}
      </Lines>

      {children.length > 0 && <><Above>For the children</Above>
        <Lines>{children.map((p) => <Line key={p.id} face={<Face id={avatarOf(p)} size={44} />} title={nameOf(p)} note={all.children[p.id] ? 'Can use chat, moments and notes' : 'Cannot use chat, moments and notes'} end={<Switcher label={`${nameOf(p)} can use the chat`} value={!!all.children[p.id]} onChange={(on) => chat.allow(id, p.id, on)} />} />)}</Lines></>}

      {hidden.length > 0 && <><Above>Hidden from you</Above>
        <Lines>{hidden.map((p) => <Line key={p.id} face={<Face id={avatarOf(p)} size={44} />} title={nameOf(p)} end={<TextButton title="Show again" onPress={() => chat.hide(id, p.id, false)} />} />)}</Lines></>}

      <Above>On this phone</Above>
      <Lines>
        <Line icon={P.get} title="Earlier chats" note="From another phone or a backup" end={<Chevron />} onPress={() => router.push(`/chat/bring?space=${id}`)} />
        <Line icon={P.shield} title="Chat backup" note="In your own Google Drive" end={<Chevron />} onPress={() => router.push('/account/backup')} />
      </Lines>

      <Above>For everyone</Above>
      <Lines>
        <Line icon={P.file} title="Files" note={`Everything sent to ${space.name}`} end={<Chevron />} onPress={() => router.push(`/chat/files?space=${id}`)} />
        {space.ends ? <Line icon={P.clock} title={`Kept until ${goneOn(space)}`} note="Then all of the event is deleted for good" /> : rules}
        <Line icon={P.shield} title="Locked end to end" note={`Only phones of ${space.name} can open it. We only see what is reported.`} />
      </Lines>
      <ErrorText>{error}</ErrorText>
    </Place>
  );
}

// What the owner's plan means here. Only the owner is shown the way to Zia Plus
function useRules(space: Space | undefined, onError: (e: string | null) => void) {
  const [want, setWant] = useState<boolean | null>(null);
  if (!space) return [];
  const own = space.role === 'owner', full = want ?? space.full;
  const more = own && !space.plus ? { end: <Chevron />, onPress: () => router.push('/account/plus') } : {};
  async function change(on: boolean) {
    setWant(on); onError(null);
    try { await api(`/spaces/${space!.id}`, { method: 'PATCH', body: { full: on } }); await family.refresh(); } catch (e) { onError((e as Error).message); } finally { setWant(null); }
  }
  return [
    <Line key="here" icon={P.photo} title="Photos and files stay on your phones" note="They come when a phone that has them is online" />,
    space.plus ? <Line key="full" icon={P.full} title="Photos in full size" note={own ? 'Uses more mobile data' : full ? 'On' : 'Turned off by the owner'} end={own && <Switcher label="Photos in full size" value={full} onChange={(on) => void change(on)} />} />
      : own && <Line key="full" icon={P.full} title="Photos in full size" note="With Zia Plus" {...more} />,
    space.plus ? <Line key="kept" icon={P.clock} title="Kept for 2 years" note="Then messages are deleted for good" />
      : <Line key="kept" icon={P.clock} title="Kept for 6 months" note={(space.keep ?? 0) > Date.now() ? `From ${dayOf(space.keep!)}. Until then nothing is deleted` : own ? '2 years with Zia Plus' : 'Then messages are deleted for good'} {...more} />,
  ];
}
