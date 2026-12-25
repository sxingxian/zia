import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { arrivals, useArrivals } from '../bus/rider';
import { useBus } from '../bus/store';
import { useTheme } from '../theme';
import { TextButton } from '../ui';
import { avatarOf } from './avatars';
import { Face } from './Face';
import { clock } from './say';

// "Lena has arrived", over whatever is open, until it is closed. For those who asked to be told.
export function Arrivals() {
  const all = useArrivals();
  const { stops } = useBus();
  const { c, fonts, radius } = useTheme();
  const top = useSafeAreaInsets().top + 12;
  if (!all.length) return null;
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top, left: 0, right: 0, paddingHorizontal: 16, gap: 8 }}>
      {all.map((a) => {
        const stop = stops.find((s) => s.code === a.ride?.next)?.name;
        return (
          <View key={a.person} accessibilityRole="alert" accessibilityLiveRegion="assertive"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 72, padding: 10, paddingRight: 16, maxWidth: 480, width: '100%', alignSelf: 'center', backgroundColor: c.card, borderColor: c.accent, borderWidth: 2, borderRadius: radius.md }}>
            <Pressable accessibilityRole="button" accessibilityLabel="Open the map" onPress={() => { arrivals.close(a); router.navigate('/map'); }} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Face id={avatarOf({ id: a.person, avatar: a.avatar })} size={46} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 16 }}>{a.ride ? `${a.name} has arrived` : `${a.name}’s bus ride has ended`}</Text>
                <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 }}>{a.ride ? `${stop ? `At ${stop}, ` : ''}${clock(a.ride.offAt ?? a.ride.at)}` : 'Zia did not see them reach their stop.'}</Text>
              </View>
            </Pressable>
            <TextButton title="Close" onPress={() => arrivals.close(a)} />
          </View>
        );
      })}
    </View>
  );
}
