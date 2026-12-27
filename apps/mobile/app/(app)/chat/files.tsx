import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { nameOf } from '../../../src/family/say';
import { useFamily } from '../../../src/family/store';
import { Kind, PaperSheet, useSaid } from '../../../src/papers/Paper';
import { byWeek, mb, papersOf, titleOf, type Paper } from '../../../src/papers/papers';
import { tap } from '../../../src/papers/store';
import { Above, Line, Lines, Place } from '../../../src/parts';
import { dayIn, mayChat } from '../../../src/things/chat';
import { chat, useChat } from '../../../src/things/store';
import { useTheme } from '../../../src/theme';
import { Body, TextButton } from '../../../src/ui';

// Every file of the chat, the newest first
export default function Files() {
  const { space: id } = useLocalSearchParams<{ space: string }>();
  const { c } = useTheme();
  const f = useFamily(), all = useChat(id), [open, setOpen] = useState<string | null>(null);
  const space = f.spaces.find((s) => s.id === id);
  if (!f.ready) return null;
  if (!space || !mayChat(space.role, all, f.me)) return <Redirect href="/chat" />;
  const files = papersOf(all.messages), { week, earlier } = byWeek(files, Date.now()), shown = files.find((m) => m.id === open);
  const by = (m: Paper) => { const p = f.people[id]?.find((x) => x.id === m.by); return m.by === f.me ? 'You' : p ? nameOf(p) : 'Someone who left'; };
  const list = (some: Paper[]) => <Lines>{some.map((m) => <Row key={m.id} m={m} by={by(m)} onPress={() => { if (tap(id, m)) setOpen(m.id); }} />)}</Lines>;
  return (
    <Place title="Files" note={space.name} back="/chat">
      {!files.length && all.end && <Body mute>PDFs and other files that you send each other stand here.</Body>}
      {week.length > 0 && <><Above>This week</Above>{list(week)}</>}
      {earlier.length > 0 && <><Above>Earlier</Above>{list(earlier)}</>}
      {!all.end && <View style={{ alignItems: 'center' }}>{all.loading ? <ActivityIndicator color={c.accentText} /> : <TextButton title="Look further back" onPress={() => chat.older(id)} />}</View>}
      {shown && <PaperSheet space={id} m={shown} mine={shown.by === f.me} from={shown.by === f.me ? 'you' : by(shown)} onClose={() => setOpen(null)} />}
    </Place>
  );
}
function Row({ m, by, onPress }: { m: Paper; by: string; onPress: () => void }) {
  const { said } = useSaid(m.id, m.file, by === 'You' ? null : by);
  return <Line face={<Kind name={m.file.name} />} title={titleOf(m.file.name)} note={said ?? `${by}, ${dayIn(m.at, Date.now())}. ${mb(m.file.bytes)}`} onPress={onPress} />;
}
