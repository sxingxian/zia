// One press, held for a second, and the family is told. Letting go sooner does nothing. While an SOS is on, a tap opens it.
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, Text, Vibration, View } from 'react-native';
import { router } from 'expo-router';
import Svg, { Circle } from 'react-native-svg';
import { useFamily } from '../family/store';
import { useTheme } from '../theme';
import { own, useOwn } from './store';

export const HOLD = 1_000;
const SIZE = 76, BIG = 140, R = 62, ROUND = 2 * Math.PI * R;
const Ring = Animated.createAnimatedComponent(Circle);

export function SosButton() {
  const { c, fonts } = useTheme();
  const { mine } = useOwn();
  const f = useFamily();
  const [held] = useState(() => new Animated.Value(0));
  const [holding, setHolding] = useState(false);
  const [short, setShort] = useState(false); // let go too soon
  const done = useRef(false);
  const on = !!mine && !mine.ending;
  useEffect(() => { if (!short) return; const t = setTimeout(() => setShort(false), 3_000); return () => clearTimeout(t); }, [short]);
  // a browser fetches each screen when it is first opened, which would be too late without internet
  useEffect(() => { if (Platform.OS === 'web') void Promise.all([import('../../app/(app)/sos'), import('../../app/(app)/numbers')]).catch(() => undefined); }, []);
  // nobody to tell: known only once the list of families has come
  if (!on && f.ready && !f.spaces.length) return null;

  function press() {
    if (on) return;
    done.current = false;
    setShort(false); setHolding(true);
    held.setValue(0);
    Animated.timing(held, { toValue: 1, duration: HOLD, easing: Easing.linear, useNativeDriver: false }).start(({ finished }) => {
      if (!finished) return;
      done.current = true;
      setHolding(false);
      Vibration.vibrate(120); // it is felt, not heard
      void own.start();
      router.push('/sos');
    });
  }
  function release() {
    if (!holding) return;
    held.stopAnimation();
    setHolding(false);
    if (!done.current) setShort(true);
  }
  const note = holding ? ['Keep holding', 'Let go now and nothing is sent.'] : short ? ['Nothing was sent', 'Hold it for one second to send an SOS.'] : null;
  return (
    <View pointerEvents="box-none" style={{ height: SIZE, alignSelf: 'stretch', alignItems: 'flex-end', zIndex: 5 }}>
      {note && (
        <View pointerEvents="none" accessibilityLiveRegion="assertive" style={{ position: 'absolute', left: 0, right: holding ? BIG + 2 : SIZE + 12, top: 0, bottom: 0, justifyContent: 'center' }}>
          <View style={{ backgroundColor: c.danger, borderRadius: 20, paddingVertical: 11, paddingHorizontal: 16, alignSelf: 'flex-end', maxWidth: 320 }}>
            <Text style={{ color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 17 }}>{note[0]}</Text>
            <Text style={{ color: '#FFFFFF', fontFamily: fonts.medium, fontSize: 14, lineHeight: 19 }}>{note[1]}</Text>
          </View>
        </View>
      )}
      {holding && (
        <View pointerEvents="none" style={{ position: 'absolute', right: -6, top: (SIZE - BIG) / 2, width: BIG, height: BIG, borderRadius: BIG / 2, backgroundColor: '#FFFFFF' }}>
          <Svg width={BIG} height={BIG} style={{ transform: [{ rotate: '-90deg' }] }}>
            <Circle cx={BIG / 2} cy={BIG / 2} r={R} stroke="#F3D6D6" strokeWidth={11} fill="none" />
            <Ring cx={BIG / 2} cy={BIG / 2} r={R} stroke={c.sos} strokeWidth={11} strokeLinecap="round" fill="none" strokeDasharray={[ROUND, ROUND]} strokeDashoffset={held.interpolate({ inputRange: [0, 1], outputRange: [ROUND, 0] })} />
          </Svg>
        </View>
      )}
      <Pressable accessibilityRole="button" accessibilityLabel={on ? 'Your SOS is on. Open it' : 'SOS'} accessibilityHint={on ? undefined : 'Hold for one second to tell your family that you need help'}
        onPressIn={press} onPressOut={release} onPress={() => { if (on) router.push('/sos'); }} pressRetentionOffset={60} hitSlop={6}
        style={{ width: SIZE, height: SIZE, borderRadius: SIZE / 2, backgroundColor: on ? c.danger : c.sos, borderWidth: 3, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', transform: [{ translateX: holding ? -26 : 0 }, { scale: holding ? 1.42 : 1 }], boxShadow: holding ? undefined : '0 6px 18px rgba(0,0,0,0.33)' }}>
        <Text style={{ color: '#FFFFFF', fontFamily: fonts.heavy, fontSize: on ? 16 : 21, letterSpacing: 0.3, textAlign: 'center', lineHeight: on ? 19 : 26 }}>{on ? 'SOS\nis on' : 'SOS'}</Text>
      </Pressable>
    </View>
  );
}
