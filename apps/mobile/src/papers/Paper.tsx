// A file in the chat: inside its bubble, in the list of files, looked at closer, and before it goes out
import { useState } from 'react';
import { Platform, Text, useWindowDimensions, View } from 'react-native';
import { router } from 'expo-router';
import type { Papers } from '@zia/shared';
import { clock } from '../family/say';
import { Over } from '../Over';
import { Line, Lines } from '../parts';
import { P } from '../paths';
import { Ic } from '../sos/parts';
import { dayIn, type Message } from '../things/chat';
import { Report } from '../things/MessageMenu';
import { useTheme } from '../theme';
import { Body, Button, ErrorText, Title } from '../ui';
import { papers } from './disk';
import { alone, kindOf, mb, titleOf, type Paper, type Why } from './papers';
import { sendPaper, share, usePaper, type Chosen } from './store';

export function Kind({ name, size = 46, ink }: { name: string; size?: number; ink?: string }) {
  const { c, fonts } = useTheme();
  return <View aria-hidden style={{ width: size, height: size, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: `${ink ?? c.accent}26` }}><Text numberOfLines={1} allowFontScaling={false} style={{ color: ink ?? c.accentText, fontFamily: fonts.heavy, fontSize: 12.5, letterSpacing: 0.2 }}>{kindOf(name)}</Text></View>;
}
// Where it is, in a few words
export function useSaid(id: string, f: Papers, from: string | null) {
  const { is, bytes } = usePaper(id, f);
  return { is, bytes, said: is === 'coming' ? (bytes ? `${mb(bytes)} of ${mb(f.bytes)}` : mb(f.bytes)) : is === 'waits' ? (from ? `Waiting for ${from}’s phone` : 'Waiting for a phone that has it') : is === 'tight' ? 'This phone is too full' : null };
}

export function PaperIn({ m, f, mine, from }: { m: Message; f: Papers; mine: boolean; from: string }) {
  const { c, fonts } = useTheme();
  const { is, bytes, said } = useSaid(m.id, f, mine ? null : from), ink = mine ? c.accentInk : c.ink;
  const width = Math.min(252, useWindowDimensions().width * 0.8 - 80); // as wide as a bubble may be, on small phones too
  const act = is === 'ask' || is === 'tight' ? P.get : is === 'coming' && !alone(f) ? P.close : null;
  return (
    <View style={{ width, gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Kind name={f.name} ink={mine ? c.accentInk : undefined} />
        <View style={{ flex: 1 }}>
          <Text numberOfLines={2} style={{ color: ink, fontFamily: fonts.bold, fontSize: 16, lineHeight: 21 }}>{titleOf(f.name)}</Text>
          <Text style={{ color: mine ? ink : c.mute, fontFamily: fonts.medium, fontSize: 14, lineHeight: 19 }}>{said ?? mb(f.bytes)}</Text>
        </View>
        {act && <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: mine ? `${c.accentInk}26` : c.accent }}><Ic path={act} color={c.accentInk} size={20} width={2.2} /></View>}
      </View>
      {is === 'coming' && <View style={{ height: 5, borderRadius: 3, backgroundColor: mine ? `${c.accentInk}33` : c.line, overflow: 'hidden' }}><View style={{ height: 5, borderRadius: 3, backgroundColor: mine ? c.accentInk : c.accent, width: `${Math.max(2, Math.round((bytes / f.bytes) * 100))}%` }} /></View>}
    </View>
  );
}

export function PaperSheet({ space, m, mine, from, onClose }: { space: string; m: Paper; mine: boolean; from: string; onClose: () => void }) {
  const { c, fonts } = useTheme();
  const [report, setReport] = useState(false), [error, setError] = useState<string | null>(null), [saved, setSaved] = useState(false);
  if (report) return <Report what="file" space={space} m={m} name={from} onClose={onClose} />;
  const open = () => { setError(null); papers.open(m.id).catch(() => setError('No app on this phone can open this file. You can still share it.')); };
  const save = () => { setError(null); papers.save(m.id).then(setSaved, () => setError('It could not be saved there. Try another folder.')); };
  return (
    <Over onClose={onClose}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Kind name={m.file.name} size={56} />
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={{ color: c.ink, fontFamily: fonts.heavy, fontSize: 20, lineHeight: 26, letterSpacing: -0.3 }}>{titleOf(m.file.name)}</Text>
          <Body mute>{`From ${from}, ${dayIn(m.at, Date.now())} ${clock(m.at)}. ${mb(m.file.bytes)}`}</Body>
        </View>
      </View>
      <Lines>
        {Platform.OS === 'android' && <Line icon={P.get} title="Save to this phone" note={saved ? 'Saved' : undefined} onPress={save} />}
        {Platform.OS !== 'web' && <Line icon={P.share} title="Share" onPress={() => void share(m.id)} />}
        {!mine && <Line danger icon={P.flag} title="Report" onPress={() => setReport(true)} />}
      </Lines>
      <ErrorText>{error}</ErrorText>
      <Button title={Platform.OS === 'web' ? 'Download' : 'Open'} onPress={open} />
    </Over>
  );
}

// Asked once before it goes to everyone, or why it cannot go
export function SendPaper({ space, name, c: chosen, plus, own, re, onOther, onPhoto, onSent, onClose }: { space: string; name: string; c: Chosen & { why: Why | null }; plus: boolean; own: boolean; re?: string; onOther: () => void; onPhoto: () => void; onSent: () => void; onClose: () => void }) {
  const [why, setWhy] = useState(chosen.why), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  async function go() {
    setBusy(true); setError(null);
    try { const no = await sendPaper(space, chosen, plus, re); if (no) setWhy(no); else onSent(); } catch (e) { setError((e as Error).message.startsWith('Zia') ? (e as Error).message : 'This file can’t be read. Try another one.'); } finally { setBusy(false); }
  }
  const close = busy ? () => undefined : onClose;
  if (!why) return (
    <Over onClose={close}>
      <Title>{`Send to ${name}?`}</Title>
      <Lines><Line face={<Kind name={chosen.name} />} title={titleOf(chosen.name)} note={mb(chosen.bytes)} /></Lines>
      <ErrorText>{error}</ErrorText>
      <View style={{ flexDirection: 'row', gap: 10 }}><Button ghost grow={1} title="Cancel" disabled={busy} onPress={close} /><Button grow={1.6} busy={busy} title="Send" onPress={() => void go()} /></View>
    </Over>
  );
  const [title, text] = {
    big: ['This file is too large', `${titleOf(chosen.name)} is ${mb(chosen.bytes)}. A file here can be up to ${plus ? 100 : 20} MB.`],
    kind: ['This kind of file can’t be sent', 'Files that run by themselves can harm a phone, so Zia never passes them on.'],
    photo: ['Send this as a photo', 'Then it is shown in the chat, and where it was taken is removed.'],
    video: ['Send this as a video', 'Then it plays in the chat, and where it was taken is removed.'],
    empty: ['This file is empty', 'Try another one.'],
  }[why] as [string, string];
  return (
    <Over onClose={onClose}>
      <View style={{ gap: 4 }}><Title>{title}</Title><Body mute>{text}</Body></View>
      {why === 'photo' || why === 'video' ? <Button title={why === 'photo' ? 'Choose a photo' : 'Choose a video'} onPress={onPhoto} /> : <Button title="Choose another file" onPress={onOther} />}
      {why === 'big' && !plus && own && <Button ghost title="See Zia Plus" onPress={() => { onClose(); router.push('/account/plus'); }} />}
    </Over>
  );
}
