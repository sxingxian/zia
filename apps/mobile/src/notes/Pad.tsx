// The paper under a finger. Only the line that is being drawn is drawn again with every move.
import { useMemo, useRef, useState } from 'react';
import { PanResponder, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { NOTE } from '@zia/shared';
import { add, full, pathOf, type Ink } from './notes';
import { Drawing, PENS } from './Paper';

export function Pad({ ink, pen, size, onInk }: { ink: Ink; pen: number; size: number; onInk: (ink: Ink) => void }) {
  const [live, setLive] = useState<number[]>([]);
  const now = useRef({ p: [] as number[], from: { x: 0, y: 0 }, ink, pen, size, onInk });
  Object.assign(now.current, { ink, pen, size, onInk });
  const touch = useMemo(() => {
    const n = now.current, to = (x: number, y: number) => { if (n.p.length < 3_990) setLive((n.p = add(n.p, (x / n.size) * NOTE.side, (y / n.size) * NOTE.side))); };
    const end = () => { if (n.p.length) n.onInk([...n.ink, { c: n.pen, p: n.p }]); setLive((n.p = [])); };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => !full(n.ink), onMoveShouldSetPanResponder: () => !full(n.ink), onPanResponderTerminationRequest: () => false, onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: (e) => { n.from = { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY }; n.p = []; to(n.from.x, n.from.y); },
      // measured from where the finger came down: on some phones the place inside the paper jumps while it moves
      onPanResponderMove: (_, g) => to(n.from.x + g.moveX - g.x0, n.from.y + g.moveY - g.y0),
      onPanResponderRelease: end, onPanResponderTerminate: end,
    });
  }, []);
  return (
    <View {...touch.panHandlers} accessible accessibilityLabel="Draw here with a finger" style={[{ width: size, height: size }, { touchAction: 'none', cursor: 'crosshair', userSelect: 'none' } as object]}>
      <View pointerEvents="none" style={{ position: 'absolute' }}><Drawing ink={ink} size={size} /></View>
      {live.length > 0 && <View pointerEvents="none" style={{ position: 'absolute' }}><Svg width={size} height={size} viewBox="0 0 1000 1000"><Path d={pathOf(live)} stroke={PENS[pen]} strokeWidth={13} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg></View>}
    </View>
  );
}
