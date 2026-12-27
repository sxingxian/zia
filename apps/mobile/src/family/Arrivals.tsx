import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { noticing, useNoticed } from '../bus/noticing';
import { arrivals, useArrivals } from '../bus/rider';
import { useBus } from '../bus/store';
import { useTheme } from '../theme';
import { Button, TextButton } from '../ui';
import { avatarOf } from './avatars';
import { Face } from './Face';
import { byBus, clock } from './say';
import { useFamily } from './store';

// What Zia has to say over whatever is open, until it is closed: "Lena has arrived" for those who asked to be told, and
// what it noticed about this person's own ride. On the map the question has its own sheet.
export function Arrivals({ me }: { me: string }) {
  const all = useArrivals();
  const { found, began } = useNoticed();
  const { stops } = useBus();
  const { people } = useFamily();
  const path = usePathname(), onMap = path === '/map';
  const top = useSafeAreaInsets().top + 12;
  const mine = Object.values(people).flat().find((p) => p.id === me);
  const own = avatarOf({ id: me, avatar: mine?.avatar ?? null });
  const map = () => router.dismissTo('/map');
  const ask = onMap ? null : found;
  if (path === '/sos') return null; // nothing covers an SOS; it is said afterwards
  if (!all.length && !ask && !began) return null;
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top, left: 0, right: 0, paddingHorizontal: 16, gap: 8 }}>
      {ask && (
        <Note face={own} title={`Are you on ${byBus(ask.way.no)}?`} note="Your phone is moving with it. Your family sees nothing yet." onOpen={map}>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button ghost grow={1} title="Not on it" onPress={noticing.no} />
            <Button grow={1.4} title="Yes, share ride" onPress={() => noticing.yes(ask)} />
          </View>
        </Note>
      )}
      {began && (
        <Note face={own} title={`Your family sees you on ${byBus(began.way.no)}`} note="It ends by itself when you get off." onOpen={() => { noticing.seen(); map(); }} onClose={noticing.seen}>
          <Button ghost grow={1} title="Not on it" onPress={noticing.no} />
        </Note>
      )}
      {all.map((a) => {
        const stop = stops.find((s) => s.code === a.ride?.next)?.name;
        return <Note key={a.person} face={avatarOf({ id: a.person, avatar: a.avatar })} title={a.ride ? `${a.name} has arrived` : `${a.name}’s bus ride has ended`}
          note={a.ride ? `${stop ? `At ${stop}, ` : ''}${clock(a.ride.offAt ?? a.ride.at)}` : 'Zia did not see them reach their stop.'}
          onOpen={() => { arrivals.close(a); map(); }} onClose={() => arrivals.close(a)} />;
      })}
    </View>
  );
}

function Note({ face, title, note, onOpen, onClose, children }: { face: string; title: string; note: string; onOpen: () => void; onClose?: () => void; children?: ReactNode }) {
  const { c, fonts, radius } = useTheme();
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="assertive"
      style={{ gap: 10, padding: 10, maxWidth: 480, width: '100%', alignSelf: 'center', backgroundColor: c.card, borderColor: c.accent, borderWidth: 2, borderRadius: radius.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingRight: 6 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Open the map" onPress={onOpen} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Face id={face} size={46} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 16 }}>{title}</Text>
            <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 }}>{note}</Text>
          </View>
        </Pressable>
        {onClose && <TextButton title="Close" onPress={onClose} />}
      </View>
      {children}
    </View>
  );
}
