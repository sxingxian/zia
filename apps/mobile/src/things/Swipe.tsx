// A message pulled to the left is answered, as in Telegram. The arrow behind it fills once letting go will do it.
import { useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, PanResponder, Platform, Vibration, View } from 'react-native';
import { P } from '../paths';
import { Ic } from '../sos/parts';
import { useTheme } from '../theme';
import { FAR, pulled, sideways } from './pull';

export function Swipe({ onReply, children }: { onReply?: () => void; children: ReactNode }) {
  const { c } = useTheme();
  const [x] = useState(() => new Animated.Value(0));
  const [state, setState] = useState<'rests' | 'pulled' | 'ready'>('rests');
  const now = useRef({ onReply, ready: false });
  now.current.onReply = onReply;
  const [hand] = useState(() => {
    const back = () => { now.current.ready = false; Animated.timing(x, { toValue: 0, duration: 180, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(({ finished }) => { if (finished) setState('rests'); }); };
    return PanResponder.create({
      // taken from the list and from the bubble only once it is clearly this
      onMoveShouldSetPanResponderCapture: (_, g) => !!now.current.onReply && g.numberActiveTouches === 1 && sideways(g.dx, g.dy),
      onPanResponderGrant: () => { x.stopAnimation(); setState('pulled'); },
      onPanResponderMove: (_, g) => {
        x.setValue(pulled(g.dx));
        const ready = -g.dx >= FAR;
        if (ready === now.current.ready) return;
        now.current.ready = ready;
        setState(ready ? 'ready' : 'pulled');
        if (ready && Platform.OS === 'android') Vibration.vibrate(12); // on an iPhone it would be far too long
      },
      onPanResponderRelease: () => { const { ready, onReply: reply } = now.current; back(); if (ready) reply?.(); },
      onPanResponderTerminate: back,
      onPanResponderTerminationRequest: () => false,
    });
  });
  const ready = state === 'ready';
  return (
    <View {...hand.panHandlers}>
      {state !== 'rests' && (
        <Animated.View pointerEvents="none" style={{ position: 'absolute', right: 0, top: 0, bottom: 0, justifyContent: 'center', opacity: x.interpolate({ inputRange: [-40, -12], outputRange: [1, 0], extrapolate: 'clamp' }), transform: [{ scale: x.interpolate({ inputRange: [-48, -12], outputRange: [1, 0.6], extrapolate: 'clamp' }) }] }}>
          <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: ready ? c.accent : c.line, backgroundColor: ready ? c.accent : c.card }}><Ic path={P.reply} color={ready ? c.accentInk : c.mute} size={20} /></View>
        </Animated.View>
      )}
      <Animated.View style={{ transform: [{ translateX: x }] }}>{children}</Animated.View>
    </View>
  );
}
