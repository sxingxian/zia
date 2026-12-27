// The words of the film as pictures. They stand on the screen under a cover (Make.tsx), only to be asked for: Android draws nothing that is see-through, and has no picture then
import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import Svg, { Image, Rect, Text } from 'react-native-svg';
import { useTheme } from '../theme';
import { FILM } from './film';
import { lines, short } from './words';

const LOGO = 3_000; // ms. Android tells nothing (no onLoad) when the logo is in its memory already, as after an invitation: then it stands there from the start
const W = FILM.wide, HIGH = { title: 700, words: 420, end: 1_000 } as const;
export type Said = { family: string; year: number; count: number; stops: { month: string; text?: string }[] };

export function Words({ said, onMade }: { said: Said; onMade: (png: { title: string; end: string; words: string[] }) => void }) {
  const { fonts } = useTheme(), refs = useRef<(Svg | null)[]>([]), icon = useRef(false), begun = useRef(false);
  const all: { high: number; body: React.ReactNode }[] = [];
  const line = (y: number, size: number, text: string, font: string = fonts.semibold, tight = 0) => <Text key={y} x={W / 2} y={y} textAnchor="middle" fill="#FFFFFF" fontFamily={font} fontSize={size} letterSpacing={tight}>{text}</Text>;
  all.push({ high: HIGH.title, body: [line(120, 54, short(said.family, 30)), line(430, 340, String(said.year), fonts.heavy, -14), line(560, 54, 'Our year, from above')] });
  all.push({ high: HIGH.end, body: [
    line(230, 230, String(said.count), fonts.heavy, -9), line(315, 58, `moments in ${said.year}`), line(440, 58, short(said.family, 28)),
    <Rect key="r" x={W / 2 - 190} y={686} width={380} height={148} rx={74} fill="#FFFFFF" />,
    <Image key="i" href={require('../../assets/mark.png')} x={W / 2 - 150} y={708} width={104} height={104} onLoad={() => { icon.current = true; go(); }} />,
    <Text key="z" x={W / 2 - 28} y={787} fill="#15161D" fontFamily={fonts.heavy} fontSize={76}>Zia</Text>, line(905, 42, 'Your family, live on a 3D map')] });
  for (const s of said.stops) all.push({ high: HIGH.words, body: [line(190, 150, s.month, fonts.heavy, -5), ...lines(s.text ?? '').filter(Boolean).map((l, i) => line(280 + i * 66, 54, l))] });

  function go() {
    if (begun.current || !icon.current || refs.current.filter(Boolean).length < all.length) return;
    begun.current = true;
    void Promise.all(all.map(({ high }, i) => new Promise<string>((done) => { refs.current[i]!.toDataURL((b) => done(b.replace(/\s/g, '')), { width: W, height: high }); })))
      .then(([title, end, ...words]) => onMade({ title: title!, end: end!, words }));
  }
  useEffect(() => {
    const there = setTimeout(() => { icon.current = true; go(); }, LOGO);
    return () => clearTimeout(there);
  }, []);
  return (
    <View pointerEvents="none" aria-hidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', left: 0, top: 0 }}>
      {all.map((a, i) => <Svg key={i} style={{ position: 'absolute', left: 0, top: 0 }} ref={(r) => { refs.current[i] = r; }} width={108} height={a.high / 10} viewBox={`0 0 ${W} ${a.high}`}>{a.body}</Svg>)}
    </View>
  );
}
