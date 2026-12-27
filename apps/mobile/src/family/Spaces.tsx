// The person's families: change to another one, join one, start one
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { PLUS, type Space } from '@zia/shared';
import { Over } from '../Over';
import { Count, Line, Lines } from '../parts';
import { P } from '../paths';
import { useUnread } from '../things/store';
import { useTheme } from '../theme';
import { Body, Tick, Title } from '../ui';
import { people } from './say';
import { pickSpace, useFamily, useSpace } from './store';

const COLOURS = ['#F6A9C9', '#9FDDB0', '#FFCF87', '#A9C8F5', '#CDB4F2', '#8FE0D4'];
const colourOf = (id: string) => COLOURS[[...id].reduce((n, x) => (n * 31 + x.charCodeAt(0)) >>> 0, 7) % COLOURS.length]!;
export function Mark({ space, size = 44 }: { space: Space; size?: number }) {
  const { fonts } = useTheme();
  const letter = [...space.name.replace(/^the\s+/i, '')][0]?.toUpperCase() ?? '?';
  return <View aria-hidden style={{ width: size, height: size, borderRadius: 14, backgroundColor: colourOf(space.id), alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#15161D', fontFamily: fonts.heavy, fontSize: 18 }}>{letter}</Text></View>;
}

export function SpacesSheet({ onClose }: { onClose: () => void }) {
  const { c } = useTheme();
  const { spaces } = useFamily();
  const now = useSpace(), unread = useUnread();
  const own = spaces.filter((s) => s.role === 'owner').length;
  const go = (to: string) => { onClose(); router.push(to); };
  return (
    <Over onClose={onClose}>
      <View style={{ gap: 2 }}><Title>Your spaces</Title><Body mute>Each has its own map, chat and plans.</Body></View>
      <Lines>
        {spaces.map((s) => {
          const n = unread[s.id] ?? 0;
          return <Line key={s.id} checked={s === now} face={<Mark space={s} />} title={s.name} note={`${people(s.members)}${n && s !== now ? `, ${n} new ${n === 1 ? 'message' : 'messages'}` : ''}`}
            end={s === now ? <Tick color={c.accentText} size={22} /> : <Count n={n} />} onPress={() => { pickSpace(s.id); onClose(); }} />;
        })}
      </Lines>
      <Lines>
        <Line icon={P.link} title="Join with a code" onPress={() => go('/family/new?join=1')} />
        {!own && <Line icon={P.plus} title="Start a space" note="Your first own space is free" onPress={() => go('/family/new')} />}
        {own > 0 && own < PLUS.most && <Line icon={P.plus} title="Start another space" note="With Zia Plus" onPress={() => go('/account/plus')} />}
      </Lines>
    </Over>
  );
}
