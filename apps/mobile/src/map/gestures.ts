import { PanResponder, type GestureResponderEvent } from 'react-native';
import type { MapScene } from './scene';

const HOLD = 550, BEAT = 50; // ms

// As in Zorix: one finger looks around, two fingers move and zoom in on the point between them. A flick lets the map
// glide on, a tap picks, holding still asks for the way there. `slide`: one finger moves instead, for a mouse with Shift held.
export function gestures(scene: () => Pick<MapScene, 'pan' | 'pinch' | 'look' | 'fling' | 'swing'> | null, size: () => { width: number; height: number }, onTap: (x: number, y: number) => void, onMoved: () => void, slide: () => boolean, onHold: (x: number, y: number) => void) {
  let began = { t: 0, x: 0, y: 0, still: false }; // to tell a tap from a move
  let hold: ReturnType<typeof setInterval> | undefined; // a finger that stays where it is for a moment
  let count = 0, x = 0, y = 0, span = 1;
  let lifted = -1_000; // when the second finger went: the last one leaves a little later, and must not turn the map
  let trail: { t: number; x: number; y: number }[] = [];
  const read = (e: GestureResponderEvent) => {
    const [a, b] = e.nativeEvent.touches;
    if (!a) return { n: 0, x: 0, y: 0, span: 1 };
    if (!b) return { n: 1, x: a.pageX, y: a.pageY, span: 1 };
    const [dx, dy] = [b.pageX - a.pageX, b.pageY - a.pageY];
    return { n: 2, x: (a.pageX + b.pageX) / 2, y: (a.pageY + b.pageY) / 2, span: Math.hypot(dx, dy) || 1 };
  };
  const move = (e: GestureResponderEvent) => {
    const p = read(e);
    const t = e.nativeEvent.timestamp;
    if (p.n > 1 || Math.hypot(p.x - began.x, p.y - began.y) > 8) { began.still = false; clearInterval(hold); }
    // a finger was added or lifted: start again from here, so the map never jumps
    if (p.n && p.n === count) {
      if (p.n === 2) {
        const { width, height } = size();
        scene()?.pan(p.x - x, p.y - y);
        scene()?.pinch(p.span / span, p.x - width / 2, p.y - height / 2);
        onMoved();
      } else if (slide()) scene()?.pan(p.x - x, p.y - y);
      else if (t - lifted > 120) scene()?.look(p.x - x, p.y - y);
    } else {
      if (count === 2 && p.n === 1) { lifted = t; glide(t, (vx, vy) => scene()?.fling(vx, vy)); }
      trail = [];
    }
    trail = [...trail.filter((q) => t - q.t < 90), { t, x: p.x, y: p.y }];
    count = p.n; x = p.x; y = p.y; span = p.span;
  };
  // how fast the fingers were going when they left, points a ms
  function glide(t: number, then: (vx: number, vy: number) => void) {
    const [first, latest] = [trail[0], trail.at(-1)];
    if (!first || !latest || latest.t - first.t <= 15 || t - latest.t >= 40) return;
    const [vx, vy] = [latest.x - first.x, latest.y - first.y].map((d) => d / (latest.t - first.t)) as [number, number];
    if (Math.hypot(vx, vy) > 0.15) then(vx, vy);
  }
  const up = (e: GestureResponderEvent) => {
    clearInterval(hold);
    const t = e.nativeEvent.timestamp, left = e.nativeEvent.changedTouches[0];
    if (left && Math.hypot(left.pageX - began.x, left.pageY - began.y) > 8) began.still = false; // its moves were skipped
    if (began.still && t - began.t < 400) onTap(began.x, began.y);
    else if (began.still && t - began.t >= HOLD) onHold(began.x, began.y);
    const one = count === 1 && t - lifted > 120;
    const go = (dx: number, dy: number) => (slide() ? scene()?.pan(dx, dy) : scene()?.look(dx, dy));
    // a busy phone skips the last moves, so go to where the finger left the screen
    if (one && left) go(left.pageX - x, left.pageY - y);
    if (one) glide(t, (vx, vy) => (slide() ? scene()?.fling(vx, vy) : scene()?.swing(vx, vy)));
    if (count === 2) glide(t, (vx, vy) => scene()?.fling(vx, vy)); // both left at once
    count = 0; trail = [];
  };
  return PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: (e) => {
      const { pageX: x0, pageY: y0, timestamp: t } = e.nativeEvent;
      began = { t, x: x0, y: y0, still: true };
      count = 0; trail = [];
      clearInterval(hold);
      // in short beats: a busy phone tells late that the finger moved or left, and one long wait would be over before that
      let beats = 0;
      hold = setInterval(() => { if (++beats * BEAT < HOLD) return; clearInterval(hold); if (began.still) { began.still = false; onHold(x0, y0); } }, BEAT);
      move(e);
    },
    onPanResponderStart: move,
    onPanResponderMove: move,
    onPanResponderEnd: (e) => { if (e.nativeEvent.touches.length) move(e); },
    onPanResponderRelease: up,
    onPanResponderTerminationRequest: () => false,
  });
}
