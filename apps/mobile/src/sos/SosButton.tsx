// One press, held for a second, and the family is told. Letting go sooner does nothing. While an SOS is on, a tap opens it.
import { useEffect, useRef, useState } from 'react';
import { Animated, Platform, Pressable, Text, Vibration, View, type GestureResponderEvent, type ViewStyle } from 'react-native';
import { router } from 'expo-router';
import Svg, { Circle } from 'react-native-svg';
import { families } from '../events/events';
import { useFamily } from '../family/store';
import { useTheme } from '../theme';
import { TRIAL } from '../trial';
import { SOS_SIZE } from '../map/arrange';
import { Hold } from './sos';
import { own, useOwn } from './store';

const FULL = 76, BIG = 140, R = 62, ROUND = 2 * Math.PI * R;
const Ring = Animated.createAnimatedComponent(Circle);

// On the map it is as wide as the buttons above it; in the head of a screen, as high as the head (`head`). Held, it grows to
// the same size everywhere. big: alone on its page (press.tsx), in the middle
export function SosButton({ head, big = false }: { head?: number; big?: boolean }) {
  const SIZE = big ? FULL : head ?? SOS_SIZE;
  const { c, fonts } = useTheme();
  const { mine } = useOwn();
  const f = useFamily();
  const [held] = useState(() => new Animated.Value(0));
  const [holding, setHolding] = useState(false);
  const [short, setShort] = useState(false); // let go too soon
  const now = useRef<{ hold: Hold; frame: number } | null>(null); // the press that is going on
  const on = !!mine && !mine.ending;
  useEffect(() => { if (!short) return; const t = setTimeout(() => setShort(false), 3_000); return () => clearTimeout(t); }, [short]);
  // a browser fetches each screen when it is first opened, which would be too late without internet
  useEffect(() => { if (Platform.OS === 'web') void Promise.all([import('../../app/(app)/sos'), import('../../app/(app)/numbers')]).catch(() => undefined); }, []);
  useEffect(() => () => { if (now.current) cancelAnimationFrame(now.current.frame); now.current = null; }, []);
  // nobody to tell (people at an event hear no SOS): known only once the list of families has come
  if (!on && f.ready && !families(f.spaces).length) return null;

  function press(e: GestureResponderEvent) {
    if (on || now.current) return;
    const mine = { hold: new Hold(e.nativeEvent.timestamp), frame: 0 };
    now.current = mine;
    if (TRIAL) console.log('trial: button pressed', e.nativeEvent.timestamp);
    setShort(false); setHolding(true);
    held.setValue(0);
    const step = (at: number) => {
      if (now.current !== mine) return;
      const part = mine.hold.step(at);
      held.setValue(part);
      if (part >= 1) send(); else mine.frame = requestAnimationFrame(step);
    };
    mine.frame = requestAnimationFrame(step);
  }
  function release(e: GestureResponderEvent) {
    if (TRIAL) console.log(`trial: button let go, ${now.current ? 'held' : 'nothing held'}`, e.nativeEvent.timestamp);
    if (!now.current) return;
    if (now.current.hold.enough(e.nativeEvent.timestamp)) { send(); return; }
    stop(); setShort(true);
  }
  function stop() {
    if (now.current) cancelAnimationFrame(now.current.frame);
    now.current = null;
    setHolding(false);
  }
  function send() {
    stop();
    Vibration.vibrate(120); // it is felt, not heard
    void own.start();
    if (!big) router.push('/sos'); // press.tsx goes there by itself
  }
  const note = holding ? ['Keep holding', 'Let go now and nothing is sent.'] : short ? ['Nothing was sent', 'Hold it for one second to send an SOS.'] : null;
  
  const down = holding && head ? 32 : 0; // so that the ring stays on the screen
  const round: ViewStyle = { width: SIZE, height: SIZE, borderRadius: SIZE / 2, backgroundColor: on ? c.danger : c.sos, alignItems: 'center', justifyContent: 'center', transform: [{ translateX: holding && !big ? SIZE / 2 - 64 : 0 }, { translateY: holding ? down : 0 }, { scale: holding ? (1.42 * FULL) / SIZE : 1 }], boxShadow: holding || head ? undefined : '0 4px 12px rgba(0,0,0,0.3)' };
  const word = <Text style={{ color: '#FFFFFF', fontFamily: fonts.heavy, fontSize: big ? 21 : on ? 13 : 15, letterSpacing: 0.3, textAlign: 'center', lineHeight: big ? 26 : on ? 15 : 19 }}>{on ? 'SOS\non' : 'SOS'}</Text>;
  return (
    <View pointerEvents="box-none" style={big ? { width: BIG, height: SIZE, alignSelf: 'center', alignItems: 'center', marginVertical: BIG, transform: [{ scale: 1.9 }] } : { height: SIZE, alignSelf: 'stretch', alignItems: 'flex-end', zIndex: 5 }}>
      {note && !big && (
        <View pointerEvents="none" accessibilityLiveRegion="assertive" style={{ position: 'absolute', left: 0, right: holding ? BIG + 2 : SIZE + 12, top: down, height: SIZE, justifyContent: 'center' }}>
          <View style={{ backgroundColor: c.danger, borderRadius: 20, paddingVertical: 11, paddingHorizontal: 16, alignSelf: 'flex-end', maxWidth: 320 }}>
            <Text style={{ color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 17 }}>{note[0]}</Text>
            <Text style={{ color: '#FFFFFF', fontFamily: fonts.medium, fontSize: 14, lineHeight: 19 }}>{note[1]}</Text>
          </View>
        </View>
      )}
      {holding && (
        <View pointerEvents="none" style={{ position: 'absolute', right: big ? 0 : -6, top: (SIZE - BIG) / 2 + down, width: BIG, height: BIG, borderRadius: BIG / 2, backgroundColor: '#FFFFFF' }}>
          <Svg width={BIG} height={BIG} style={{ transform: [{ rotate: '-90deg' }] }}>
            <Circle cx={BIG / 2} cy={BIG / 2} r={R} stroke="#F3D6D6" strokeWidth={11} fill="none" />
            <Ring cx={BIG / 2} cy={BIG / 2} r={R} stroke={c.sos} strokeWidth={11} strokeLinecap="round" fill="none" strokeDasharray={[ROUND, ROUND]} strokeDashoffset={held.interpolate({ inputRange: [0, 1], outputRange: [ROUND, 0] })} />
          </Svg>
        </View>
      )}
      {on ? <Pressable accessibilityRole="button" accessibilityLabel="Your SOS is on. Open it" onPress={() => router.push('/sos')} hitSlop={6} style={round}>{word}</Pressable>
        // not a Pressable: a finger that shakes or slides must neither scroll the page nor end the press. Only letting go does.
        : <View accessible accessibilityRole="button" accessibilityLabel="SOS" accessibilityHint="Hold for one second to tell your family that you need help" hitSlop={6} style={round}
            onStartShouldSetResponder={() => true} onResponderGrant={(e) => { press(e); return true; }} onResponderTerminationRequest={() => false} onResponderRelease={release} onResponderTerminate={stop}>{word}</View>}
    </View>
  );
}
