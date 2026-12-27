// A clock to turn: hours and minutes, the same on every phone
import { useEffect, useRef } from 'react';
import { Platform, ScrollView, Text, View, type ScrollViewInstance } from 'react-native';
import { useTheme } from '../theme';

const HIGH = 44, AROUND = 2, TURNS = 5; // the numbers come again and again, so that 23 is next to 0
const two = (n: number) => String(n).padStart(2, '0');

function Wheel({ label, size, step, value, onChange, say }: { label: string; size: number; step: number; value: number; onChange: (n: number) => void; say: (n: number) => string }) {
  const { c, fonts } = useTheme();
  const list = useRef<ScrollViewInstance>(null), at = useRef(-1), rest = useRef<ReturnType<typeof setTimeout>>(undefined);
  const middle = size * Math.floor(TURNS / 2), now = Math.round(value / step) % size;
  const to = (row: number, animated: boolean) => { at.current = row; list.current?.scrollTo({ y: row * HIGH, animated }); };
  useEffect(() => { if (((at.current % size) + size) % size !== now || at.current < 0) requestAnimationFrame(() => to(middle + now, false)); }, [now]);
  useEffect(() => () => clearTimeout(rest.current), []);
  const settle = (y: number) => {
    const row = Math.max(0, Math.min(size * TURNS - 1, Math.round(y / HIGH)));
    to(middle + (row % size), false);
    if (row % size !== now) onChange((row % size) * step);
  };
  const move = (n: number) => onChange((((now + n) % size + size) % size) * step);
  return (
    <View accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text: say(value) }} accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => move(e.nativeEvent.actionName === 'increment' ? 1 : -1)} style={{ width: 96, height: HIGH * (AROUND * 2 + 1) }}>
      <ScrollView ref={list} showsVerticalScrollIndicator={false} nestedScrollEnabled snapToInterval={HIGH} decelerationRate="fast" scrollEventThrottle={32} contentOffset={{ x: 0, y: (middle + now) * HIGH }}
        contentContainerStyle={{ paddingVertical: HIGH * AROUND }}
        onMomentumScrollEnd={(e) => { clearTimeout(rest.current); settle(e.nativeEvent.contentOffset.y); }}
        onScrollEndDrag={(e) => { const y = e.nativeEvent.contentOffset.y; clearTimeout(rest.current); rest.current = setTimeout(() => settle(y), 120); }}
        onMomentumScrollBegin={() => clearTimeout(rest.current)}
        onScroll={Platform.OS === 'web' ? (e) => { const y = e.nativeEvent.contentOffset.y; clearTimeout(rest.current); rest.current = setTimeout(() => settle(y), 160); } : undefined}>
        {Array.from({ length: size * TURNS }, (_, i) => {
          const on = i % size === now;
          return <Text key={i} onPress={() => { to(i, true); onChange((i % size) * step); }} allowFontScaling={false} style={{ height: HIGH, lineHeight: HIGH, textAlign: 'center', color: on ? c.ink : c.mute, fontFamily: on ? fonts.heavy : fonts.semibold, fontSize: on ? 24 : 20 }}>{say((i % size) * step)}</Text>;
        })}
      </ScrollView>
    </View>
  );
}

export function Clock({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { c, radius } = useTheme();
  const [h, m] = value.split(':').map(Number) as [number, number];
  return (
    <View style={{ backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 6 }}>
      <View aria-hidden style={{ position: 'absolute', left: 14, right: 14, top: 6 + HIGH * AROUND, height: HIGH, borderRadius: 12, backgroundColor: `${c.accent}22` }} />
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 24 }}>
        <Wheel label="Hour" size={24} step={1} value={h} say={two} onChange={(n) => onChange(`${two(n)}:${two(m)}`)} />
        <Wheel label="Minutes" size={12} step={5} value={m} say={two} onChange={(n) => onChange(`${two(h)}:${two(n)}`)} />
      </View>
    </View>
  );
}
