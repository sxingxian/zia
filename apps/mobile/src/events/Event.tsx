// An event on the Family tab: its code, its end and the way out, and what is left of it once it is over
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { Space } from '@zia/shared';
import { family, useFamily, useNow } from '../family/store';
import { momentsOf } from '../moments/moments';
import { Over } from '../Over';
import { Head, Line, Lines } from '../parts';
import { P } from '../paths';
import { mayChat } from '../things/chat';
import { useChat, useShelf } from '../things/store';
import { useTheme } from '../theme';
import { Body, Button, Chevron, ErrorText, TextButton, Title } from '../ui';
import { Choice } from './Choice';
import { Sure } from './Sure';
import { choices, endsSays, goneOn, longDate } from './events';
import { endAt, useOver } from './store';
import { SpacesSheet, Mark } from '../family/Spaces';

export function EventLines({ space }: { space: Space }) {
  const now = useNow(), { me } = useFamily(), [open, setOpen] = useState<'end' | 'leave' | null>(null);
  const over = useOver(space), host = space.role === 'owner';
  return (
    <>
      <Lines>
        {host && !over && <Line icon={P.plus} title="Invite people" note="With a code or a link" end={<Chevron />} onPress={() => router.push(`/events/code?space=${space.id}`)} />}
        <Line icon={P.clock} title={over ? 'The event is over' : endsSays(space, now)} note={over ? `All of it is deleted on ${goneOn(space)}` : host ? 'Change it, or end it now' : 'Then nobody here sees you anymore'} end={host && !over ? <Chevron /> : undefined} onPress={host && !over ? () => setOpen('end') : undefined} />
        {!host && space.role !== 'child' && <Line icon={P.out} title="Leave the event" onPress={() => setOpen('leave')} />}
      </Lines>
      {open === 'end' && <EndSheet space={space} onClose={() => setOpen(null)} />}
      {open === 'leave' && <Sure title={`Leave ${space.name}?`} note="Your messages and photos here go with you." yes="Leave" onYes={() => family.leave(space.id, me!)} onClose={() => setOpen(null)} />}
    </>
  );
}

function EndSheet({ space, onClose }: { space: Space; onClose: () => void }) {
  const list = choices(useNow());
  const [pick, setPick] = useState<number | null>(null), [ending, setEnding] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  if (ending) return <Sure title="End it now?" note="Nobody here sees the others anymore. Photos and chat can still be read for 7 days." yes="End it now" onYes={() => endAt(space.id, null)} onClose={onClose} />;
  const at = pick === null ? null : list[pick];
  const save = () => { setBusy(true); setError(null); endAt(space.id, at!.ends).then(onClose, (e: Error) => { setError(e.message || 'Something went wrong.'); setBusy(false); }); };
  return (
    <Over onClose={onClose}>
      <View style={{ gap: 4 }}><Title>When does it end?</Title><Body mute>{longDate(at?.ends ?? space.ends!)}</Body></View>
      <Choice label="Ends" all={list.map((x) => x.title)} value={pick} onPick={setPick} />
      <ErrorText>{error}</ErrorText>
      <Button title="Save" busy={busy} disabled={!at} onPress={save} />
      <View style={{ alignItems: 'center' }}><TextButton danger title="End it now" onPress={() => setEnding(true)} /></View>
    </Over>
  );
}

// Home, once the event is over
export function Ended({ space }: { space: Space }) {
  const { c, fonts } = useTheme();
  const { me } = useFamily(), chat = useChat(space.id), all = useShelf(space.id);
  const [open, setOpen] = useState(false);
  const photos = momentsOf(all, me).all.length, reads = mayChat(space.role, chat, me);
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Head title={space.name} note="Event" onTitle={() => setOpen(true)} label={`${space.name}. Change space`} />
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 36, gap: 14, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        <View style={{ alignItems: 'center', gap: 12, paddingBottom: 12 }}>
          <Mark space={space} size={76} />
          <Title>The event is over</Title>
          <Body mute>Nobody here sees where you are anymore.</Body>
        </View>
        {reads && <Lines>
          <Line icon={P.photo} title={photos === 1 ? '1 photo' : photos ? `${photos} photos` : 'No photos'} note={photos ? `Yours to keep until ${goneOn(space)}` : undefined} end={!!photos && <Chevron />} onPress={photos ? () => router.navigate('/moments') : undefined} />
          <Line icon={P.chat} title="Chat" note={`Can be read until ${goneOn(space)}`} end={<Chevron />} onPress={() => router.navigate('/chat')} />
        </Lines>}
        <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 }}>{reads ? 'Then all of it is deleted, for everyone.' : `All of it is deleted on ${goneOn(space)}.`}</Text>
      </ScrollView>
      {open && <SpacesSheet onClose={() => setOpen(false)} />}
    </View>
  );
}
