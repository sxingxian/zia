import { memo } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { avatarOf } from '../family/avatars';
import { Face } from '../family/Face';
import { clock } from '../family/say';
import { P } from '../paths';
import { Ic } from '../sos/parts';
import { useTheme } from '../theme';
import type { Line, Message } from './chat';

export type Who = { id: string; name: string; avatar: string | null };
const FACE = 34;

export const Day = memo(function Day({ name }: { name: string }) {
  const { c, fonts } = useTheme();
  return <Text accessibilityRole="header" style={{ color: c.mute, fontFamily: fonts.semibold, fontSize: 13, textAlign: 'center', paddingTop: 14, paddingBottom: 6 }}>{name}</Text>;
});

export function Words({ text, color, link }: { text: string; color: string; link: string }) {
  const { fonts } = useTheme();
  return (
    <Text style={{ color, fontFamily: fonts.medium, fontSize: 16, lineHeight: 22 }}>
      {text.split(/(https?:\/\/[^\s<>"]+)/g).map((part, i) => (i % 2 ? <Text key={i} accessibilityRole="link" onPress={() => void Linking.openURL(part).catch(() => undefined)} style={{ color: link, textDecorationLine: 'underline' }}>{part}</Text> : part))}
    </Text>
  );
}

// What was written: the bubble alone, also shown above the choices when it is held
export function Said({ m, mine, who }: { m: Message; mine: boolean; who: (id: string) => Who }) {
  const { c, fonts } = useTheme();
  const ink = mine ? c.accentInk : c.ink;
  return (
    <View style={{ backgroundColor: mine ? c.accent : c.card, borderWidth: 1, borderColor: mine ? c.accent : c.line, borderRadius: 18, borderBottomRightRadius: mine ? 6 : 18, borderBottomLeftRadius: mine ? 18 : 6, paddingHorizontal: 14, paddingVertical: 9, gap: 6, opacity: m.state === 'waiting' ? 0.65 : 1 }}>
      {m.re && (
        <View style={{ borderLeftWidth: 3, borderColor: mine ? c.accentInk : c.accent, paddingLeft: 9, opacity: 0.85 }}>
          {m.re.by ? <><Text style={{ color: ink, fontFamily: fonts.bold, fontSize: 13 }}>{who(m.re.by).name}</Text><Text numberOfLines={2} style={{ color: ink, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 }}>{m.re.text}</Text></>
            : <Text style={{ color: ink, fontFamily: fonts.regular, fontSize: 13 }}>An earlier message</Text>}
        </View>
      )}
      <Words text={m.text} color={ink} link={mine ? c.accentInk : c.accentText} />
    </View>
  );
}

export const Bubble = memo(function Bubble({ line, mine, who, seen, of, onHold, onAgain }: { line: Extract<Line, { m: Message }>; mine: boolean; who: (id: string) => Who; seen: number; of: number; onHold: (m: Message) => void; onAgain: () => void }) {
  const { c, fonts } = useTheme();
  const { m } = line, by = who(m.by);
  const small = { color: c.mute, fontFamily: fonts.medium, fontSize: 12, lineHeight: 16 } as const;
  const foot = [clock(m.at), seen > 0 && (seen === of ? 'Seen by all' : `Seen by ${seen}`)].filter(Boolean).join(', ');
  const marks = m.reactions.map((r) => `${r.e}${r.by.length > 1 ? ` ${r.by.length}` : ''}`);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: mine ? 'flex-end' : 'flex-start', gap: 8, paddingTop: line.name ? 8 : 3 }}>
      {!mine && <View style={{ width: FACE, alignSelf: 'flex-end', marginBottom: line.foot ? 20 : 0 }}>{line.face && <Face id={avatarOf(by)} size={FACE} />}</View>}
      <View style={{ maxWidth: '80%', alignItems: mine ? 'flex-end' : 'flex-start' }}>
        {line.name && <Text numberOfLines={1} style={{ ...small, fontFamily: fonts.semibold, fontSize: 13, paddingLeft: 4, paddingBottom: 3 }}>{by.name}</Text>}
        <Pressable accessibilityRole="button" accessibilityLabel={`${mine ? 'You' : by.name}: ${m.text}. ${foot}${marks.length ? `. Reactions: ${marks.join(', ')}` : ''}`} accessibilityHint="Hold for choices" delayLongPress={280} onLongPress={() => onHold(m)}
          accessibilityActions={[{ name: 'longpress', label: 'Choices' }]} onAccessibilityAction={() => onHold(m)} onPress={m.state === 'failed' ? onAgain : undefined}
          style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1 })}>
          <Said m={m} mine={mine} who={who} />
        </Pressable>
        {marks.length > 0 && (
          <View style={{ flexDirection: 'row', gap: 4, marginTop: -7, marginRight: mine ? 10 : 0, marginLeft: mine ? 0 : 10 }}>
            {marks.map((r) => <Text key={r} style={{ color: c.ink, fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18, backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: 12, overflow: 'hidden', paddingHorizontal: 7, paddingVertical: 2 }}>{r}</Text>)}
          </View>
        )}
        {line.foot && (m.state === 'sent' ? <Text style={{ ...small, paddingHorizontal: 4, paddingTop: 4 }}>{foot}</Text>
          : <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 4, paddingTop: 4 }}>
              <Ic path={m.state === 'failed' ? P.flag : P.clock} color={m.state === 'failed' ? c.dangerText : c.mute} size={13} />
              <Text style={{ ...small, color: m.state === 'failed' ? c.dangerText : c.mute }}>{m.state === 'failed' ? 'Not sent. Tap to try again' : 'Waiting to be sent'}</Text>
            </View>)}
      </View>
    </View>
  );
});
