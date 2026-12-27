// The card itself: what is on the screen is what is sent
import type { Ref } from 'react';
import Svg, { Defs, Image, LinearGradient, Rect, Stop, Text } from 'react-native-svg';
import { useTheme } from '../theme';

export const SIDE = 1024; // dots
const short = (name: string) => { const l = [...name]; return l.length > 24 ? `${l.slice(0, 23).join('').trimEnd()}…` : name; };

export function Card({ map, name, size, onReady, ref }: { map: string; name: string; size: number; onReady: () => void; ref?: Ref<Svg> }) {
  const { fonts } = useTheme();
  return (
    <Svg ref={ref} width={size} height={size} viewBox={`0 0 ${SIDE} ${SIDE}`}>
      <Defs>
        <LinearGradient id="shade" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#0B1522" stopOpacity={0} /><Stop offset="1" stopColor="#0B1522" stopOpacity={0.86} />
        </LinearGradient>
      </Defs>
      <Image href={{ uri: map }} width={SIDE} height={SIDE} preserveAspectRatio="xMidYMid slice" onLoad={onReady} />
      <Rect y={SIDE * 0.5} width={SIDE} height={SIDE * 0.5} fill="url(#shade)" />
      <Rect x={48} y={48} width={204} height={96} rx={48} fill="#FFFFFF" />
      <Image href={require('../../assets/mark.png')} x={68} y={62} width={68} height={68} />
      <Text x={146} y={111} fill="#15161D" fontFamily={fonts.heavy} fontSize={44}>Zia</Text>
      <Text x={56} y={900} fill="#FFFFFF" fontFamily={fonts.heavy} fontSize={76} letterSpacing={-1.5}>Your family is on Zia</Text>
      <Text x={58} y={962} fill="#FFFFFF" fillOpacity={0.9} fontFamily={fonts.medium} fontSize={40}>{`${short(name)}, live on a 3D map`}</Text>
    </Svg>
  );
}
