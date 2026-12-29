import { memo } from 'react';
import { Image, Linking, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { avatarOf } from '../family/avatars';
import { Face } from '../family/Face';
import { clock } from '../family/say';
import { isHere, useChatPicture } from '../moments/store';
import { PaperIn } from '../papers/Paper';
import { kindOf, mb, titleOf } from '../papers/papers';
import { P } from '../paths';
import { PlanIn } from '../plans/PlanIn';
import { Ic } from '../sos/parts';
import { useTheme } from '../theme';
import { length } from '../videos/cut';
import { useDone } from '../videos/store';
import { FilmIn } from '../videos/Film';
import type { Line, Message } from './chat';
import { pieces, type Spot } from './mentions';
import { PollIn } from './Poll';
import { Swipe } from './Swipe';
import { wide } from './wide';

export type Who = { id: string; name: string; avatar: string | null };
const FACE = 34;

export const Day = memo(function Day({ name }: { name: string }) {
  const { c, fonts } = useTheme();
  return <Text accessibilityRole="header" style={{ color: c.mute, fontFamily: fonts.semibold, fontSize: 13, textAlign: 'center', paddingTop: 14, paddingBottom: 6 }}>{name}</Text>;
});

// What happened, between the messages
export const Note = memo(function Note({ children, does, onPress }: { children: React.ReactNode; does?: string; onPress?: () => void }) {
  const { c, fonts } = useTheme();
  const text = <Text style={{ color: c.mute, fontFamily: fonts.medium, fontSize: 13, lineHeight: 18, textAlign: 'center', paddingHorizontal: 24, paddingVertical: 8 }}>{children}{does && <Text style={{ color: c.accentText, fontFamily: fonts.bold }}>{`\n${does}`}</Text>}</Text>;
  return onPress ? <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ minHeight: 44, opacity: pressed ? 0.6 : 1 })}>{text}</Pressable> : text;
});

// plain: on one's own bubble a mention has the colour of the words, so it is underlined
export function Words({ text, names = [], color, link, plain }: { text: string; names?: Spot[]; color: string; link: string; plain?: boolean }) {
  const { c, fonts } = useTheme();
  return (
    <Text style={{ color, fontFamily: fonts.medium, fontSize: 16, lineHeight: 22 }}>
      {pieces(text, names).map(({ t, spot }, k) => (spot ? <Text key={k} style={{ color: link, fontFamily: fonts.bold, ...(plain && { textDecorationLine: 'underline' }), ...(spot.you && { backgroundColor: `${c.accent}26` }) }}>{t}</Text> : t.split(/(https?:\/\/[^\s<>"]+)/g).map((part, i) => (i % 2 ? <Text key={`${k} ${i}`} accessibilityRole="link" onPress={() => void Linking.openURL(part).catch(() => undefined)} style={{ color: link, textDecorationLine: 'underline' }}>{part}</Text> : part))))}
    </Text>
  );
}

// What was written: the bubble alone, also shown above the choices when it is held
export function Said({ m, mine: own, who, space, of = 0, onHold }: { m: Message; mine: boolean; who: (id: string) => Who; space: string; of?: number; onHold?: () => void }) {
  const { c, fonts } = useTheme(), mine = own && !m.poll && !m.plan;
  const ink = mine ? c.accentInk : c.ink;
  if (m.video?.round && !m.re) return <FilmIn m={m} v={m.video} from={own ? null : who(m.by).name} />; // it has no bubble around it
  return (
    <View style={{ backgroundColor: mine ? c.accent : c.card, borderWidth: 1, borderColor: mine ? c.accent : c.line, borderRadius: 18, borderBottomRightRadius: own ? 6 : 18, borderBottomLeftRadius: own ? 18 : 6, paddingHorizontal: m.pic ? 4 : m.file ? 12 : 14, paddingVertical: m.pic ? 4 : m.file ? 12 : 9, gap: 6, opacity: m.state === 'waiting' ? 0.65 : 1 }}>
      {m.re && (
        <View style={{ borderLeftWidth: 3, borderColor: mine ? c.accentInk : c.accent, paddingLeft: 9, opacity: 0.85, ...(m.pic && { marginLeft: 10, marginTop: 6 }) }}>
          {m.re.by ? <><Text style={{ color: ink, fontFamily: fonts.bold, fontSize: 13 }}>{who(m.re.by).name}</Text><Text numberOfLines={2} style={{ color: ink, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 }}>{m.re.text}</Text></>
            : <Text style={{ color: ink, fontFamily: fonts.regular, fontSize: 13 }}>An earlier message</Text>}
        </View>
      )}
      {m.video ? <FilmIn m={m} v={m.video} from={mine ? null : who(m.by).name} /> : m.pic && <Photo m={m} ink={ink} from={mine ? null : who(m.by).name} />}
      {m.file && <PaperIn m={m} f={m.file} mine={mine} from={who(m.by).name} />}
      {m.poll && <PollIn space={space} m={m} p={m.poll} of={of} who={who} onHold={onHold} />}
      {m.plan && <PlanIn space={space} plan={m.plan} text={m.text} />}
      {!!m.text && !m.poll && !m.plan && <View style={m.pic && { paddingHorizontal: 10, paddingBottom: 5 }}><Words text={m.text} names={m.names} plain={mine} color={ink} link={mine ? c.accentInk : c.accentText} /></View>}
    </View>
  );
}

function Made({ id }: { id: string }) { return `Sending, ${Math.round((useDone(id) ?? 0) * 100)}%`; }

// As wide as a bubble may be, and not taller than half a screen
const WIDE = 244;
function Photo({ m, ink, from }: { m: Message; ink: string; from: string | null }) {
  const { c, fonts } = useTheme();
  const { uri, waits } = useChatPicture(m.id), { w, h } = m.pic!, width = Math.min(WIDE, wide(useWindowDimensions().width) - 10);
  if (waits) return <View style={{ width, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10, paddingVertical: 10 }}><Ic path={P.photo} color={ink} size={22} /><Text style={{ flex: 1, color: ink, fontFamily: fonts.medium, fontSize: 15, lineHeight: 20 }}>{from ? `Waiting for ${from}’s phone` : 'Waiting for a phone that has it'}</Text></View>;
  return <View style={{ width, aspectRatio: Math.max(0.75, Math.min(1.9, w / h)), borderRadius: 14, overflow: 'hidden', backgroundColor: c.line }}>{uri && <Image source={{ uri }} resizeMode="cover" fadeDuration={150} style={{ width: '100%', height: '100%' }} />}</View>;
}

export const Bubble = memo(function Bubble({ space, line, mine, who, seen, of, onHold, onReply, onAgain, onOpen }: { space: string; line: Extract<Line, { m: Message }>; mine: boolean; who: (id: string) => Who; seen: number; of: number; onHold: (m: Message) => void; onReply?: (m: Message) => void; onAgain: () => void; onOpen: (m: Message) => void }) {
  const { c, fonts } = useTheme();
  const { m } = line, by = who(m.by), failed = m.state === 'failed' || m.state === 'full';
  const small = { color: c.mute, fontFamily: fonts.medium, fontSize: 12, lineHeight: 16 } as const;
  const foot = [clock(m.at), seen > 0 && (seen === of ? 'Seen by all' : `Seen by ${seen}`)].filter(Boolean).join(', ');
  const marks = m.reactions.map((r) => `${r.e}${r.by.length > 1 ? ` ${r.by.length}` : ''}`);
  const reply = onReply && m.state === 'sent' ? () => onReply(m) : undefined;
  return (
    <Swipe onReply={reply}><View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: mine ? 'flex-end' : 'flex-start', gap: 8, paddingTop: line.name ? 8 : 3 }}>
      {!mine && <View style={{ width: FACE, alignSelf: 'flex-end', marginBottom: line.foot ? 20 : 0 }}>{line.face && <Face id={avatarOf(by)} size={FACE} />}</View>}
      <View style={{ maxWidth: '80%', alignItems: mine ? 'flex-end' : 'flex-start' }}>
        {line.name && <Text numberOfLines={1} style={{ ...small, fontFamily: fonts.semibold, fontSize: 13, paddingLeft: 4, paddingBottom: 3 }}>{by.name}</Text>}
        <Pressable accessible={!m.poll} accessibilityRole="button" accessibilityLabel={`${mine ? 'You' : by.name}: ${m.video ? `${m.video.round ? 'Video note' : 'Video'}, ${length(m.video.ms)}. ${m.text}` : m.pic ? `Photo. ${m.text}` : m.poll ? `Poll: ${m.text}` : m.plan ? `Plan: ${m.text}` : m.file ? `File ${titleOf(m.file.name)}, ${kindOf(m.file.name)}, ${mb(m.file.bytes)}` : m.text}. ${foot}${marks.length ? `. Reactions: ${marks.join(', ')}` : ''}`} accessibilityHint="Hold for choices" delayLongPress={280} onLongPress={() => onHold(m)}
          accessibilityActions={[{ name: 'longpress', label: 'Choices' }, ...(reply ? [{ name: 'reply', label: 'Reply' }] : [])]} onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === 'reply') reply?.(); else onHold(m); }} onPress={failed ? onAgain : m.video ? () => onOpen(m) : m.pic ? () => { if (isHere(m.id)) onOpen(m); } : m.file || m.poll || m.plan ? () => onOpen(m) : undefined}
          style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1 })}>
          <Said space={space} m={m} mine={mine} who={who} of={of + 1} onHold={() => onHold(m)} />
        </Pressable>
        {marks.length > 0 && (
          <View style={{ flexDirection: 'row', gap: 4, marginTop: -7, marginRight: mine ? 10 : 0, marginLeft: mine ? 0 : 10 }}>
            {marks.map((r) => <Text key={r} style={{ color: c.ink, fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18, backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: 12, overflow: 'hidden', paddingHorizontal: 7, paddingVertical: 2 }}>{r}</Text>)}
          </View>
        )}
        {line.foot && (m.state === 'sent' ? <Text style={{ ...small, paddingHorizontal: 4, paddingTop: 4 }}>{foot}</Text>
          : <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 4, paddingTop: 4 }}>
              <Ic path={failed ? P.flag : P.clock} color={failed ? c.dangerText : c.mute} size={13} />
              <Text style={{ ...small, color: failed ? c.dangerText : c.mute }}>{m.state === 'full' ? 'Not sent: no room for more photos' : failed ? 'Not sent. Tap to try again' : m.state === 'making' ? <Made id={m.id} /> : 'Waiting to be sent'}</Text>
            </View>)}
      </View>
    </View></Swipe>
  );
});
