// A video in its message: the first picture, how long it is, and whether it is here
import { useSyncExternalStore } from 'react';
import { Image, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import type { Video } from '@zia/shared';
import { useChatPicture } from '../moments/store';
import { papers } from '../papers/disk';
import { alone, filmOf, mb } from '../papers/papers';
import { tap, usePaper } from '../papers/store';
import { P } from '../paths';
import { Ic } from '../sos/parts';
import { wide } from '../things/Bubble';
import type { Message } from '../things/chat';
import { useTheme } from '../theme';
import { length } from './cut';
import { Player } from './Player';
import { useDone } from './store';

const OVER = 'rgba(11,12,18,0.66)', PLAY = 'M9 6.500l9 5.500-9 5.500z', ROUND = 184, WIDE = 244;
// A round note plays where it is, one at a time
let playing: string | null = null; const told = new Set<() => void>();
export const play = (id: string | null) => { playing = id; for (const f of told) f(); };
const usePlaying = (id: string) => useSyncExternalStore((f) => { told.add(f); return () => void told.delete(f); }, () => playing === id, () => false);

// True: it is here and wants the whole screen
export function touch(space: string, m: Message): boolean {
  if (!tap(space, { id: m.id, by: m.by, file: filmOf(m.video!) })) return false;
  if (!m.video!.round) return true;
  play(playing === m.id ? null : m.id);
  return false;
}
export const kindOf = (v: Video) => (v.round ? 'video note' : 'video');

export function Ring({ size, done, color, back, width = 4 }: { size: number; done: number; color: string; back: string; width?: number }) {
  const r = (size - width) / 2, all = 2 * Math.PI * r;
  return (
    <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
      <Circle cx={size / 2} cy={size / 2} r={r} stroke={back} strokeWidth={width} fill="none" />
      <Circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={width} strokeLinecap="round" fill="none" strokeDasharray={[all, all]} strokeDashoffset={all * (1 - Math.max(0, Math.min(1, done)))} />
    </Svg>
  );
}

export function FilmIn({ m, v, from }: { m: Message; v: Video; from: string | null }) {
  const { c, fonts } = useTheme(), f = filmOf(v);
  const { uri } = useChatPicture(m.id), { is, bytes } = usePaper(m.id, f), done = useDone(m.id), on = usePlaying(m.id);
  const [w, h] = [m.pic!.w, m.pic!.h], room = Math.min(WIDE, wide(useWindowDimensions().width) - 10), width = v.round ? Math.min(ROUND, room) : room, making = done !== null && m.state !== 'failed';
  const act = making || (is === 'coming' && !alone(f)) ? P.close : is === 'ask' || is === 'tight' ? P.get : is === 'here' ? PLAY : null;
  const part = making ? done : is === 'coming' ? bytes / f.bytes : null, path = on && is === 'here' ? papers.find(m.id) : null;
  const words = m.state === 'failed' ? null : is === 'waits' && !making ? (from ? `Waiting for ${from}’s phone` : 'Waiting for a phone that has it') : is === 'tight' ? 'This phone is too full' : null;
  const chip = [length(v.ms), !alone(f) && is !== 'here' && !making && mb(f.bytes)].filter(Boolean).join(', ');
  return (
    <View style={{ width, height: v.round ? width : width / Math.max(0.75, Math.min(1.9, w / h)), borderRadius: v.round ? width / 2 : 14, overflow: 'hidden', backgroundColor: c.line, alignItems: 'center', justifyContent: 'center' }}>
      {path ? <View pointerEvents="none" style={{ width: '100%', height: '100%' }}><Player uri={path} bare onEnd={() => play(null)} label="Video note" /></View> : <>
        {uri && <Image source={{ uri }} resizeMode="cover" fadeDuration={150} style={{ position: 'absolute', width: '100%', height: '100%' }} />}
        {act && <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: OVER, alignItems: 'center', justifyContent: 'center' }}>
          {part !== null && <Ring size={56} done={Math.max(0.03, part)} color="#FFFFFF" back="transparent" />}
          <Ic path={act} color="#FFFFFF" size={24} width={2.2} />
        </View>}
        <View style={{ position: 'absolute', bottom: v.round ? 14 : 8, left: v.round ? 0 : 8, right: v.round ? 0 : 8, alignItems: v.round ? 'center' : 'flex-start' }}>
          <Text numberOfLines={2} maxFontSizeMultiplier={1.3} style={{ color: '#FFFFFF', backgroundColor: OVER, borderRadius: 10, overflow: 'hidden', paddingHorizontal: 9, paddingVertical: 3, fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18, textAlign: 'center', maxWidth: v.round ? '76%' : '100%' }}>{words ?? chip}</Text>
        </View>
      </>}
    </View>
  );
}
