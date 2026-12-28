// A question to the family: in the chat, and who chose what
import { Pressable, Text, useWindowDimensions, View } from 'react-native';
import { avatarOf } from '../family/avatars';
import { Face } from '../family/Face';
import { Over } from '../Over';
import { Above, Line, Lines } from '../parts';
import { useTheme } from '../theme';
import { Body, Button, Tick, Title } from '../ui';
import type { Who } from './Bubble';
import { wide } from './wide';
import type { Asked, Message } from './chat';
import { chat } from './store';

const FACES = 3, MANY = 'Choose any';
const how = (p: Asked) => (p.over ? 'Closed' : p.many ? MANY : 'Choose one');

// It looks the same from everyone, so that the bars are read alike
export function PollIn({ space, m, p, of, who, onHold }: { space: string; m: Message; p: Asked; of: number; who: (id: string) => Who; onHold?: () => void }) {
  const { c, fonts } = useTheme();
  const most = Math.max(1, p.voted), off = p.over || m.state !== 'sent';
  return (
    <View style={{ width: Math.min(264, wide(useWindowDimensions().width) - 30), gap: 4 }}>
      <Text style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 17, lineHeight: 23 }}>{m.text}</Text>
      <Text style={{ color: c.mute, fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 }}>{`${how(p)}. ${p.voted ? `${p.voted} of ${Math.max(of, p.voted)} voted` : 'No votes yet'}`}</Text>
      {p.of.map((x) => {
        const on = p.mine.includes(x.k);
        return (
          <Pressable key={x.k} accessibilityRole={p.many ? 'checkbox' : 'radio'} accessibilityState={{ checked: on, disabled: off }} accessibilityLabel={`${x.t}, ${x.by.length === 1 ? '1 vote' : `${x.by.length} votes`}`} disabled={off} delayLongPress={280} onLongPress={onHold}
            onPress={() => chat.vote(space, m, x.k)} style={({ pressed }) => ({ flexDirection: 'row', gap: 10, minHeight: 48, alignItems: 'center', opacity: pressed ? 0.6 : 1 })}>
            <View style={{ width: 24, height: 24, borderRadius: p.many ? 8 : 12, borderWidth: 2, borderColor: on ? c.accent : c.mute, backgroundColor: on ? c.accent : 'transparent', opacity: off && !on ? 0.4 : 1, alignItems: 'center', justifyContent: 'center' }}>{on && <Tick color={c.accentInk} size={13} />}</View>
            <View style={{ flex: 1, gap: 5 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ flex: 1, color: c.ink, fontFamily: on ? fonts.bold : fonts.semibold, fontSize: 15, lineHeight: 20 }}>{x.t}</Text>
                <View style={{ flexDirection: 'row' }}>{x.by.slice(0, FACES).map((id, i) => <View key={id} style={{ marginLeft: i ? -7 : 0, borderRadius: 11, borderWidth: 1, borderColor: c.card }}><Face id={avatarOf(who(id))} size={20} /></View>)}</View>
                <Text style={{ minWidth: 12, textAlign: 'right', color: c.ink, fontFamily: fonts.bold, fontSize: 14 }}>{x.by.length}</Text>
              </View>
              <View style={{ height: 6, borderRadius: 3, backgroundColor: c.line, overflow: 'hidden' }}><View style={{ width: `${(100 * x.by.length) / most}%`, height: 6, borderRadius: 3, backgroundColor: c.accent }} /></View>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

export function PollSheet({ space, m, p, me, who, onClose }: { space: string; m: Message; p: Asked; me: string | null; who: (id: string) => Who; onClose: () => void }) {
  const some = p.of.filter((x) => x.by.length);
  return (
    <Over onClose={onClose}>
      <View style={{ gap: 4 }}><Title>{m.text}</Title><Body mute>{some.length ? how(p) : `${how(p)}. No votes yet`}</Body></View>
      {some.map((x) => (
        <View key={x.k} style={{ gap: 10 }}>
          <Above>{`${x.t}, ${x.by.length}`}</Above>
          <Lines>{x.by.map((id) => <Line key={id} face={<Face id={avatarOf(who(id))} size={40} />} title={id === me ? 'You' : who(id).name} />)}</Lines>
        </View>
      ))}
      {m.by === me && m.state === 'sent' && <Button ghost title={p.over ? 'Open it again' : 'Close the poll'} onPress={() => { chat.close(space, m, !p.over); onClose(); }} />}
    </Over>
  );
}
