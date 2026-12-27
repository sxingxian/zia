// In Moments, in December and January: the film of the year waits here
import { Image, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { Space } from '@zia/shared';
import type { Shot } from '../moments/moments';
import { usePicture } from '../moments/store';
import { P } from '../paths';
import { Ic } from '../sos/parts';
import { useTheme } from '../theme';
import { LEAST, pick } from './film';
import { useYear } from './store';

export function YearTile({ space, all }: { space: Space; all: Shot[] }) {
  const { fonts, radius } = useTheme(), { year, shots } = useYear(space, all);
  if (!year || shots.length < LEAST) return null;
  const three = pick(shots, 3);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Your ${year}, from above. Make a 30 second film of your moments`} onPress={() => router.push(`/moments/year?space=${space.id}`)}
      style={({ pressed }) => ({ marginTop: 6, height: 156, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: '#12313A', opacity: pressed ? 0.85 : 1 })}>
      <View style={{ position: 'absolute', right: 18, top: 0, bottom: 0, width: 150 }}>
        {three.map((id, i) => <Print key={id} space={space.id} id={id} style={{ left: [52, 0, 70][i]!, top: [14, 44, 70][i]!, transform: [{ rotate: `${[5, -8, 9][i]}deg` }] }} />)}
      </View>
      <View style={{ position: 'absolute', left: 18, top: 18, bottom: 16, right: 172, justifyContent: 'space-between' }}>
        <Text style={{ color: '#FFFFFF', fontFamily: fonts.heavy, fontSize: 24, lineHeight: 28, letterSpacing: -0.5 }}>{`Your ${year},\nfrom above`}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', paddingLeft: 2 }}><Ic path={P.play} color="#15161D" size={18} /></View>
          <Text style={{ color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 15 }}>Make the film</Text>
        </View>
      </View>
    </Pressable>
  );
}
function Print({ space, id, style }: { space: string; id: string; style: object }) {
  const uri = usePicture(space, id, 'small');
  return <View style={{ position: 'absolute', width: 72, height: 72, borderRadius: 14, borderWidth: 3, borderColor: '#FFFFFF', backgroundColor: '#2A4A54', overflow: 'hidden', ...style }}>{uri && <Image source={{ uri }} style={{ width: 66, height: 66 }} />}</View>;
}
