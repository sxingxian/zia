// A message was held: react, answer, copy, see who has read it, report or delete it
import { useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { REACTIONS } from '@zia/shared';
import { api } from '../api';
import { avatarOf } from '../family/avatars';
import { Face } from '../family/Face';
import { useFamily } from '../family/store';
import { files } from '../moments/files';
import { pass } from '../moments/Glass';
import { best } from '../moments/store';
import { papers } from '../papers/disk';
import { share } from '../papers/store';
import { Over } from '../Over';
import { Line, Lines } from '../parts';
import { P } from '../paths';
import { useTheme } from '../theme';
import { Body, Button, ErrorText, Tick, Title, Toggle } from '../ui';
import { Said, type Who } from './Bubble';
import { lock } from './lock';
import { myReaction, seenBy, type Chat, type Message } from './chat';
import { stop } from '../videos/store';
import { kindOf } from '../videos/Film';
import { chat } from './store';

export function MessageMenu({ space, m, all, who, others, onReply, onClose }: { space: string; m: Message; all: Chat; who: (id: string) => Who; others: string[]; onReply: () => void; onClose: () => void }) {
  const { c } = useTheme();
  const { me } = useFamily();
  const mine = m.by === me, sent = m.state === 'sent', sending = !!m.video && !m.pic?.print;
  const [page, setPage] = useState<'seen' | 'report' | 'delete' | null>(null);
  const now = myReaction(m, me), what = m.poll ? 'poll' : m.plan ? 'plan' : m.video ? kindOf(m.video) : m.pic ? 'photo' : m.file ? 'file' : 'message';

  if (page === 'seen') {
    const seen = seenBy(m, all, others), rest = others.filter((p) => p !== m.by);
    return (
      <Over onClose={onClose}>
        <Title>{seen.length === rest.length ? 'Seen by all' : `Seen by ${seen.length}`}</Title>
        <Lines>{[...rest].sort((a, b) => +seen.includes(b) - +seen.includes(a)).map((id) => {
          const p = who(id), e = m.reactions.find((r) => r.by.includes(id))?.e;
          return <Line key={id} face={<Face id={avatarOf(p)} size={44} />} title={p.name} note={seen.includes(id) ? (e ? `Seen, answered ${e}` : 'Seen') : 'Not opened yet'} end={seen.includes(id) && <Tick color={c.accentText} size={20} />} />;
        })}</Lines>
      </Over>
    );
  }
  if (page === 'report') return <Report what={what} space={space} m={m} name={who(m.by).name} onClose={onClose} />;
  if (page === 'delete') return (
    <Over onClose={onClose}>
      <View style={{ gap: 4 }}><Title>{`Delete this ${m.plan ? 'message' : what}?`}</Title><Body mute>{m.plan ? 'It goes away for everyone. The plan itself stays.' : 'It goes away for everyone.'}</Body></View>
      <View style={{ flexDirection: 'row', gap: 10 }}><Button ghost grow={1} title="Keep it" onPress={onClose} /><Button danger grow={1.4} title="Delete" onPress={() => { chat.remove(space, m.id); onClose(); }} /></View>
    </Over>
  );
  return (
    <Over sheet={false} onClose={onClose}>
      <View pointerEvents="box-none" style={{ paddingHorizontal: 20, gap: 12, width: '100%', maxWidth: 460, alignSelf: 'center' }}>
        <View pointerEvents="none" style={{ maxHeight: 220, overflow: 'hidden', alignItems: mine ? 'flex-end' : 'flex-start' }}><Said space={space} m={m} mine={mine} who={who} of={others.length + 1} /></View>
        {sent && (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', backgroundColor: c.card, borderRadius: 30, padding: 6 }}>
            {REACTIONS.map((e) => (
              <Pressable key={e} accessibilityRole="button" accessibilityLabel={e === now ? `Take back ${e}` : `React with ${e}`} accessibilityState={{ selected: e === now }} onPress={() => { chat.react(space, m.id, e === now ? null : e); onClose(); }}
                style={({ pressed }) => ({ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: e === now ? `${c.accent}33` : 'transparent', transform: [{ scale: pressed ? 1.2 : 1 }] })}>
                <Text allowFontScaling={false} style={{ fontSize: 26, lineHeight: 34 }}>{e}</Text>
              </Pressable>
            ))}
          </View>
        )}
        <Lines>
          {sent && <Line icon={P.reply} title="Reply" onPress={onReply} />}
          {m.pic && !m.video && Platform.OS !== 'web' && <Line icon={P.share} title="Save or send" onPress={() => { onClose(); void best(space, m.id, { by: m.by, ...m.pic! }).then(pass); }} />}
          {(m.file || m.video) && sent && Platform.OS !== 'web' && papers.find(m.id) && <Line icon={P.share} title="Share" onPress={() => { onClose(); void share(m.id); }} />}
          {!!m.text && <Line icon={P.copy} title="Copy" onPress={() => { void Clipboard.setStringAsync(m.text).catch(() => undefined); onClose(); }} />}
          {sent && <Line icon={P.eye} title="Who has seen it" onPress={() => setPage('seen')} />}
          {mine ? <Line danger icon={P.bin} title="Delete" onPress={() => { if (sent) setPage('delete'); else { if (sending) stop(m.id); else chat.remove(space, m.id); onClose(); } }} /> : <Line danger icon={P.flag} title="Report" onPress={() => setPage('report')} />}
        </Lines>
      </View>
    </Over>
  );
}

export function Report({ space, m, name, what = 'message', onClose }: { space: string; m: { id: string; by: string; pic?: unknown }; name: string; what?: 'message' | 'poll' | 'plan' | 'photo' | 'video' | 'video note' | 'note' | 'file'; onClose: () => void }) {
  const [hide, setHide] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  async function go() {
    setBusy(true); setError(null);
    // our server does not have the photos of the chat
    try { const proof = what === 'note' || !('state' in m) ? null : await lock?.({ do: 'proof', space, id: m.id }); await api(`/spaces/${space}/reports`, { body: { message: m.id, ...(proof ? { proof } : null), ...(m.pic ? { picture: (await files.base64(m.id, 'big')) ?? undefined } : null) } }); if (hide) chat.hide(space, m.by, true); setDone(true); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  if (done) return (
    <Over onClose={onClose}>
      <View style={{ gap: 4 }}><Title>Thank you</Title><Body mute>We will look at it. If someone is in danger, call for help now.</Body></View>
      <Button title="Done" onPress={onClose} />
    </Over>
  );
  return (
    <Over onClose={onClose}>
      <View style={{ gap: 4 }}><Title>{`Report this ${what}?`}</Title><Body mute>{what === 'file' ? `The team behind Zia sees the name of this file and who sent it, not what is in it. ${name} is not told.` : `The team behind Zia sees ${what.startsWith('video') ? `the first picture of this ${what}` : `this one ${what}`}. ${name} is not told.`}</Body></View>
      <Toggle label={`Also hide ${name} from me`} note="You can undo this in the chat settings" value={hide} onChange={setHide} />
      <ErrorText>{error}</ErrorText>
      <View style={{ flexDirection: 'row', gap: 10 }}><Button ghost grow={1} title="Cancel" onPress={onClose} /><Button danger grow={1.4} busy={busy} title="Report" onPress={() => void go()} /></View>
    </Over>
  );
}
