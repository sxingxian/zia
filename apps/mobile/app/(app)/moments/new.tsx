import { useState } from 'react';
import { Image, ScrollView, Text, TextInput, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { dayAt } from '@zia/shared';
import { clock } from '../../../src/family/say';
import { useFamily, useNow, useSpace } from '../../../src/family/store';
import { useKeyboard } from '../../../src/map/FindPlace';
import { files } from '../../../src/moments/files';
import { draft, share, useDraft, type Draft } from '../../../src/moments/store';
import { Over } from '../../../src/Over';
import { Head, Line, Lines } from '../../../src/parts';
import { P } from '../../../src/paths';
import { dayNamed } from '../../../src/plans/plans';
import { here } from '../../../src/plans/store';
import { useMaps } from '../../../src/maps/maps';
import { useTheme } from '../../../src/theme';
import { Button, Tick, Title } from '../../../src/ui';

const WHERE: Record<Draft['where'], string> = { here: 'Where you are', photo: 'From the photo', map: 'On the map', none: 'No place' };

export default function NewMoment() {
  const { c, fonts, radius } = useTheme();
  const d = useDraft(), space = useSpace(), f = useFamily(), now = useNow(), keyboard = useKeyboard(), bottom = useSafeAreaInsets().bottom, map = useMaps();
  const [choosing, setChoosing] = useState(false);
  const me = space && f.people[space.id]?.find((p) => p.id === f.me), at = f.here ?? me?.place ?? null;
  const leave = () => (router.canGoBack() ? router.back() : router.dismissTo('/moments'));
  if (!d || !space) return <Redirect href="/moments" />;
  const uri = files.find(d.id, 'big');
  const zone = here(), when = `${dayNamed(dayAt(d.taken, zone), dayAt(now, zone))}, ${clock(d.taken)}`;
  const tick = (on: boolean) => (on ? <Tick color={c.accentText} size={22} /> : null);
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingBottom: keyboard }}>
      <Head title="New moment" note={space.name} onBack={() => { leave(); draft.set(null); }} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 6, paddingBottom: 16, gap: 14, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        <View style={{ aspectRatio: Math.max(0.8, Math.min(1.8, d.w / d.h)), maxHeight: 380, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: c.line }}>{uri && <Image source={{ uri }} accessibilityLabel="Your photo" resizeMode="cover" style={{ width: '100%', height: '100%' }} />}</View>
        <TextInput value={d.text} onChangeText={(text) => draft.change({ text })} maxLength={200} placeholder="A few words" placeholderTextColor={c.mute} accessibilityLabel="A few words" returnKeyType="done"
          style={{ backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 18, paddingVertical: 15, color: c.ink, fontFamily: fonts.semibold, fontSize: 17, outlineColor: c.accent }} />
        <Lines>
          <Line icon={P.pin} title="Where" value={WHERE[d.where]} onPress={() => setChoosing(true)} />
          <Line icon={P.clock} title={when} />
        </Lines>
        <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13, paddingHorizontal: 4 }}>Only {space.name} can see it.</Text>
      </ScrollView>
      <View style={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: keyboard ? 10 : Math.max(bottom, 8) + 8, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        <Button title="Share" onPress={() => { share(space.id, d); router.dismissTo('/moments'); }} />
      </View>
      {choosing && (
        <Over onClose={() => setChoosing(false)}>
          <Title>Where was it?</Title>
          <Lines>
            {at && <Line icon={P.pin} title="Where you are" checked={d.where === 'here'} end={tick(d.where === 'here')} onPress={() => { draft.change({ at: { lon: at.lon, lat: at.lat }, where: 'here' }); setChoosing(false); }} />}
            {map.home && !map.broken && <Line icon={P.map} title="Show it on the map" checked={d.where === 'map'} end={tick(d.where === 'map')} onPress={() => { setChoosing(false); draft.change({ placing: true }); router.dismissTo('/map'); }} />}
            <Line icon={P.close} title="No place" checked={d.where === 'none'} end={tick(d.where === 'none')} onPress={() => { draft.change({ at: null, where: 'none' }); setChoosing(false); }} />
          </Lines>
        </Over>
      )}
    </View>
  );
}
