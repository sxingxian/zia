// The days to choose from: one week, or a whole month. A swipe goes on to the next one.
import { useMemo, useRef } from 'react';
import { Animated, PanResponder, Pressable, Text, View } from 'react-native';
import { daysBetween, plusDays } from '@zia/shared';
import { Round } from '../parts';
import { P } from '../paths';
import { useTheme } from '../theme';
import { TextButton } from '../ui';
import { dayNamed, monthOf, monthsOn, weekOf } from './plans';

const FAR = 36_525; // days: a hundred years are enough

// `at`: a day in the week or month on the screen. `chosen`: the full circle.
export function Days({ at, chosen, today, open, count, onChoose, onTurn }: { at: string; chosen: string; today: string; open: boolean; count?: (d: string) => number; onChoose: (d: string) => void; onTurn: (d: string) => void }) {
  const { c, fonts } = useTheme();
  const days = useMemo(() => (open ? monthOf(at) : weekOf(at)), [at, open]);
  const x = useRef(new Animated.Value(0)).current;
  const turn = useRef<(n: number) => void>(() => undefined);
  turn.current = (n) => {
    const to = open ? monthsOn(`${at.slice(0, 8)}01`, n) : plusDays(at, 7 * n);
    if (Math.abs(daysBetween(today, to)) > FAR) return;
    onTurn(to);
    x.setValue(n * 48);
    Animated.timing(x, { toValue: 0, duration: 180, useNativeDriver: true }).start();
  };
  const swipe = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > 1.5 * Math.abs(g.dy),
    onPanResponderRelease: (_, g) => { if (Math.abs(g.dx) > 40 || Math.abs(g.vx) > 0.4) turn.current(g.dx < 0 ? 1 : -1); },
  })).current;
  const names = useMemo(() => weekOf(today).map((d) => new Date(`${d}T12:00Z`).toLocaleDateString([], { weekday: 'narrow', timeZone: 'UTC' })), [today]);
  const what = open ? 'month' : 'week';
  return (
    <View>
      <View aria-hidden style={{ flexDirection: 'row' }}>
        {names.map((n, i) => <Text key={i} maxFontSizeMultiplier={1.3} style={{ flex: 1, textAlign: 'center', color: c.mute, fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18 }}>{n}</Text>)}
      </View>
      <View style={{ overflow: 'hidden' }} {...swipe.panHandlers}>
        <Animated.View style={{ flexDirection: 'row', flexWrap: 'wrap', transform: [{ translateX: x }] }}>
          {days.map((d) => {
            const on = d === chosen, now = d === today, n = count?.(d) ?? 0, other = open && d.slice(0, 7) !== at.slice(0, 7);
            return (
              <Pressable key={d} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`${dayNamed(d, today)}${n ? `, ${n} ${n === 1 ? 'plan' : 'plans'}` : ''}`} onPress={() => onChoose(d)}
                style={({ pressed }) => ({ width: `${100 / 7}%`, height: open ? 50 : 56, alignItems: 'center', paddingTop: 3, opacity: pressed ? 0.6 : 1 })}>
                <View style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', borderWidth: now && !on ? 2 : 0, borderColor: c.accent, backgroundColor: on ? c.accent : 'transparent' }}>
                  <Text maxFontSizeMultiplier={1.3} style={{ color: on ? c.accentInk : other ? c.mute : c.ink, opacity: other && !on ? 0.65 : 1, fontFamily: on || now ? fonts.bold : fonts.semibold, fontSize: 17, lineHeight: 22 }}>{Number(d.slice(8))}</Text>
                </View>
                <View style={{ flexDirection: 'row', gap: 3, marginTop: 2, height: 5 }}>{Array.from({ length: Math.min(n, 3) }, (_, i) => <View key={i} style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: c.accent, opacity: other ? 0.5 : 1 }} />)}</View>
              </Pressable>
            );
          })}
        </Animated.View>
      </View>
      {open && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 12 }}>
          <View style={{ flex: 1, alignItems: 'flex-start' }}>{(at.slice(0, 7) !== today.slice(0, 7) || chosen !== today) && <TextButton title="Today" onPress={() => { onTurn(today); onChoose(today); }} />}</View>
          <Round path={P.back} label={`Earlier ${what}`} onPress={() => turn.current(-1)} />
          <Round path={P.next} label={`Next ${what}`} onPress={() => turn.current(1)} />
        </View>
      )}
    </View>
  );
}
