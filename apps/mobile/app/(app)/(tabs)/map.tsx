import { Suspense, lazy, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { AlarmPage } from '../../../src/sos/Alarm';
import { useAlarms } from '../../../src/sos/store';
import { Everyone } from '../../../src/family/Everyone';
import { Ended } from '../../../src/events/Event';
import { useOver } from '../../../src/events/store';
import { NoLine } from '../../../src/family/NoLine';
import { shown } from '../../../src/family/say';
import { SpacesSheet } from '../../../src/family/Spaces';
import { useFamily, useNow, useSpace } from '../../../src/family/store';
import { useMaps } from '../../../src/maps/maps';
import { amount } from '../../../src/maps/pack';
import { Head, Lines, Line } from '../../../src/parts';
import { P } from '../../../src/paths';
import { Button, Card } from '../../../src/ui';
import { OnBar, useBar } from '../../../src/TabBar';
import { useTheme } from '../../../src/theme';

// three.js is big, so it loads with the first look at the map
const FamilyMap = lazy(() => import('../../../src/map/FamilyMap'));

export default function Home() {
  const { ready, broken, home, prefs } = useMaps();
  const all = useAlarms(), who = useLocalSearchParams<{ sos?: string }>().sos, space = useSpace(), over = useOver(space);
  const alarm = all.find((a) => a.person.id === who) ?? all[0];
  if (!ready && !broken) return null;
  if (!broken && home) return (
    <View style={{ flex: 1 }}>
      <Suspense fallback={null}><FamilyMap key={prefs.look === 'light' ? 'light' : 'full'} /></Suspense>
      {over && !alarm && <View style={StyleSheet.absoluteFill}><OnBar><Ended space={space!} /></OnBar></View>}
    </View>
  );
  if (over && !alarm) return <OnBar><Ended space={space!} /></OnBar>;
  return alarm ? <OnBar><AlarmPage alarm={alarm} /></OnBar> : <NoMap />; // where is said in words, and the way there opens in the phone's map app
}

// No map on this phone yet: everyone in words, and the map one tap away
function NoMap() {
  const { c, fonts } = useTheme(), bar = useBar();
  const f = useFamily(), space = useSpace(), now = useNow(), map = useMaps();
  const [spaces, setSpaces] = useState(false);
  const me = space && f.people[space.id]?.find((p) => p.id === f.me);
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Head title={space?.name ?? 'Zia'} note={shown(me, now, !!space?.ends)} onTitle={space && (() => setSpaces(true))} label={`${space?.name}. Change space`} />
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 8, paddingBottom: bar + 10, gap: 14, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        <Card>
          <Text style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 19 }}>{map.broken ? 'The map needs your help' : map.total ? 'Your map is on its way' : 'See everyone on a 3D map'}</Text>
          <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 }}>{map.broken ? 'Something is wrong with the maps on this phone.' : map.total ? amount(map.got, map.total) : 'It is kept on this phone, so it also works without internet.'}</Text>
          <Button title={map.broken ? 'See your maps' : 'Get the map'} onPress={() => router.push(map.broken ? '/maps' : '/maps/start')} />
        </Card>
        {space ? <Everyone space={space} /> : <NoLine />}
        <Lines><Line icon={P.shield} title="Your account" onPress={() => router.push('/account')} /></Lines>
      </ScrollView>
      {spaces && <SpacesSheet onClose={() => setSpaces(false)} />}
    </View>
  );
}
