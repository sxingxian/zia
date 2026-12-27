// A code for cameras. Always black on white, also in the dark: some cameras read nothing else
import { memo } from 'react';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { encode } from 'uqr';

export const Qr = memo(function Qr({ text, size }: { text: string; size: number }) {
  const { data, size: n } = encode(text, { ecc: 'M', border: 0 });
  const path = data.map((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : '')).join('')).join('');
  return (
    <View accessible accessibilityRole="image" accessibilityLabel="QR code to join" style={{ backgroundColor: '#FFFFFF', padding: size / 12, borderRadius: 24, alignSelf: 'center' }}>
      <Svg width={size} height={size} viewBox={`0 0 ${n} ${n}`}><Path d={path} fill="#15161D" /></Svg>
    </View>
  );
});
