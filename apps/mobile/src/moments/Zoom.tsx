// A photo to look at closely: two fingers make it larger, one moves it, two taps go there and back. It is laid out larger
// than the screen and shown smaller, because Android only opens as much of a photo as it is laid out for.
import { useRef, useState } from 'react';
import { Animated, Image, PanResponder, View, type GestureResponderEvent } from 'react-native';
import { held, spread, type Look } from './zoom.ts';

const LAID = 2.5, TWICE = 280;

export function Zoom({ uri, label, width, height, w, h }: { uri: string | null; label: string; width: number; height: number; w: number; h: number }) {
  const k = Math.min(width / w, height / h), box = { w: w * k, h: h * k };
  const { scale, x, y } = useState(() => ({ scale: new Animated.Value(1), x: new Animated.Value(0), y: new Animated.Value(0) }))[0];
  const now = useRef<Look>({ s: 1, x: 0, y: 0 }), from = useRef<{ look: Look; d: number; cx: number; cy: number } | null>(null), tap = useRef({ at: 0, moved: false });
  const size = useRef({ box, width, height });
  size.current = { box, width, height };
  const show = (l: Look, slowly = false) => {
    now.current = l;
    if (!slowly) { scale.setValue(l.s); x.setValue(l.x); y.setValue(l.y); return; }
    Animated.parallel([[scale, l.s], [x, l.x], [y, l.y]].map(([v, to]) => Animated.spring(v as Animated.Value, { toValue: to as number, useNativeDriver: true, bounciness: 0, speed: 20 }))).start();
  };
  const touch = (e: GestureResponderEvent) => { const { width: W, height: H } = size.current; return spread(e.nativeEvent.touches.map((t) => ({ x: t.pageX - W / 2, y: t.pageY - H / 2 }))); };
  const hands = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true, onMoveShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => { from.current = null; tap.current.moved = false; },
    onPanResponderMove: (e, g) => {
      const t = touch(e);
      if (!t) return;
      if (Math.abs(g.dx) + Math.abs(g.dy) > 8 || t.d) tap.current.moved = true;
      const f = from.current;
      if (!f || !!f.d !== !!t.d) { from.current = { look: now.current, ...t }; return; } // a finger came or went
      const s = f.d ? f.look.s * (t.d / f.d) : f.look.s;
      show(held({ s, x: t.cx - (f.cx - f.look.x) * (s / f.look.s), y: t.cy - (f.cy - f.look.y) * (s / f.look.s) }, size.current));
    },
    onPanResponderRelease: (e) => {
      from.current = null;
      if (tap.current.moved) return;
      const at = Date.now();
      if (at - tap.current.at > TWICE) { tap.current.at = at; return; }
      tap.current.at = 0;
      const { width: W, height: H } = size.current, s = 2.5;
      show(now.current.s > 1 ? { s: 1, x: 0, y: 0 } : held({ s, x: -(e.nativeEvent.pageX - W / 2) * (s - 1), y: -(e.nativeEvent.pageY - H / 2) * (s - 1) }, size.current), true);
    },
  })).current;
  return (
    <View {...hands.panHandlers} style={{ width, height, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', touchAction: 'none' } as never}>
      {uri && <Animated.View style={{ width: box.w * LAID, height: box.h * LAID, transform: [{ translateX: x }, { translateY: y }, { scale: Animated.multiply(scale, 1 / LAID) }] }}>
        <Image source={{ uri }} accessibilityLabel={label} resizeMode="contain" fadeDuration={0} style={{ width: '100%', height: '100%' }} />
      </Animated.View>}
    </View>
  );
}
