import { PanResponder, type GestureResponderEvent } from 'react-native';
import type { Scene } from './scene';

// One finger pans, two fingers zoom and turn around the point between them. A flick lets the map glide on, a tap picks.
export function gestures(scene: () => Scene | null, size: () => { width: number; height: number }, onTap: (x: number, y: number) => void) {
  let began = { t: 0, x: 0, y: 0, still: false }; // to tell a tap from a move
  let count = 0, x = 0, y = 0, span = 1, angle = 0;
  let trail: { t: number; x: number; y: number }[] = [];
  const read = (e: GestureResponderEvent) => {
    const [a, b] = e.nativeEvent.touches;
    if (!a) return { n: 0, x: 0, y: 0, span: 1, angle: 0 };
    if (!b) return { n: 1, x: a.pageX, y: a.pageY, span: 1, angle: 0 };
    const [dx, dy] = [b.pageX - a.pageX, b.pageY - a.pageY];
    return { n: 2, x: (a.pageX + b.pageX) / 2, y: (a.pageY + b.pageY) / 2, span: Math.hypot(dx, dy) || 1, angle: Math.atan2(dy, dx) };
  };
  const move = (e: GestureResponderEvent) => {
    const p = read(e);
    const t = e.nativeEvent.timestamp;
    if (p.n > 1 || Math.hypot(p.x - began.x, p.y - began.y) > 8) began.still = false;
    // a finger was added or lifted: start again from here, so the map never jumps
    if (p.n && p.n === count) {
      scene()?.pan(p.x - x, p.y - y);
      const { width, height } = size();
      if (p.n === 2) scene()?.pinch(p.span / span, Math.atan2(Math.sin(p.angle - angle), Math.cos(p.angle - angle)), p.x - width / 2, p.y - height / 2);
    } else trail = [];
    trail = [...trail.filter((q) => t - q.t < 90), { t, x: p.x, y: p.y }];
    count = p.n; x = p.x; y = p.y; span = p.span; angle = p.angle;
  };
  const up = (e: GestureResponderEvent) => {
    if (began.still && e.nativeEvent.timestamp - began.t < 400) onTap(began.x, began.y);
    const [first, latest] = [trail[0], trail.at(-1)];
    const t = e.nativeEvent.timestamp;
    // a busy phone skips the last moves, so go to where the finger left the screen
    const end = e.nativeEvent.changedTouches[0];
    if (count === 1 && end) scene()?.pan(end.pageX - x, end.pageY - y);
    if (count === 1 && first && latest && latest.t - first.t > 15 && t - latest.t < 40) {
      const [vx, vy] = [latest.x - first.x, latest.y - first.y].map((d) => d / (latest.t - first.t)) as [number, number];
      if (Math.hypot(vx, vy) > 0.15) scene()?.fling(vx, vy);
    }
    count = 0; trail = [];
  };
  return PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: (e) => {
      const { pageX: x0, pageY: y0, timestamp: t } = e.nativeEvent;
      began = { t, x: x0, y: y0, still: true };
      count = 0; trail = [];
      move(e);
    },
    onPanResponderStart: move,
    onPanResponderMove: move,
    onPanResponderEnd: (e) => { if (e.nativeEvent.touches.length) move(e); },
    onPanResponderRelease: up,
    onPanResponderTerminationRequest: () => false,
  });
}
