// Which map this phone shows. Zia tries the phone and suggests one; everyone chooses for themselves
import { lazy, Suspense, useState, type ReactNode } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { totalMemory } from 'expo-device';
import { useMaps } from '../maps/maps';
import { suggest } from '../maps/fit';
import { mb, type Look } from '../maps/pack';
import { useTheme } from '../theme';
import { Body, Button, ErrorText, Label, Screen, Title } from '../ui';

// three.js is big, so it loads only where it is needed
const TryMap = lazy(() => import('./TryMap'));
const memory = Platform.OS === 'android' ? totalMemory : null;

export const LOOKS: Record<Look, { name: string; note: string; day: number; night: number }> = {
  full: { name: '3D', note: 'Trees, shadows and every small detail.', day: require('../../assets/map/look-full.webp') as number, night: require('../../assets/map/look-full-night.webp') as number },
  light: { name: 'Light 3D', note: 'The same city, without the small details.', day: require('../../assets/map/look-light.webp') as number, night: require('../../assets/map/look-light-night.webp') as number },
  flat: { name: '2D', note: 'A clear street map. The fastest, and the smallest.', day: require('../../assets/map/look-flat.webp') as number, night: require('../../assets/map/look-flat-night.webp') as number },
};

// What suits this phone, with or without a 2D map to choose; null while it is being tried. `test` goes under a screen that hides it
export function useSuggested(): { suggested: (flat: boolean) => Look | null; test: ReactNode } {
  const { fit } = useMaps();
  const [trying, setTrying] = useState(() => suggest(memory, fit) === null);
  return {
    suggested: (flat) => (trying ? null : suggest(memory, fit, flat)),
    test: trying && <Suspense fallback={null}><View style={StyleSheet.absoluteFill}><TryMap onDone={() => setTrying(false)} /></View></Suspense>,
  };
}
export const suggestedNow = (fit: ReturnType<typeof useMaps>['fit'], flat: boolean) => suggest(memory, fit, flat);

const ORDER: Look[] = ['full', 'light', 'flat']; // the later, the lighter
type Props = { label: string; suggested: Look | null; sizes: Partial<Record<Look, number>> | null; // without a size for `flat` there is no 2D map
  now?: Look; action: (look: Look) => string; busy?: boolean; error?: string | null; onBack: () => void; onPick: (look: Look) => void };

export function ChooseMap({ label, suggested, sizes, now, action, busy, error, onBack, onPick }: Props) {
  const { c } = useTheme();
  const [picked, setPicked] = useState<Look | null>(now ?? null);
  const look = picked ?? suggested;
  return (
    <Screen footer={<>
      <Button ghost grow={1} title="Back" onPress={onBack} />
      <Button grow={2} title={look ? action(look) : 'Download'} disabled={!look} busy={busy} onPress={() => look && onPick(look)} />
    </>}>
      <Label>{label}</Label>
      <Title>{suggested ? `${LOOKS[suggested].name} suits this phone` : 'Trying the map on this phone'}</Title>
      {suggested ? <Body mute>You can change it at any time.</Body>
        : <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><ActivityIndicator color={c.accent} /><Body mute>This takes a few seconds.</Body></View>}
      <ErrorText>{error}</ErrorText>
      <View accessibilityRole="radiogroup" style={{ gap: 10 }}>
        {(['full', 'light', ...(sizes?.flat ? ['flat'] : [])] as Look[]).map((k) => (
          <Option key={k} look={k} on={k === look} suggested={k === suggested} slow={!!suggested && ORDER.indexOf(k) < ORDER.indexOf(suggested)} size={sizes?.[k]} onPress={() => setPicked(k)} />
        ))}
      </View>
    </Screen>
  );
}

function Option({ look, on, suggested, slow, size, onPress }: { look: Look; on: boolean; suggested: boolean; slow: boolean; size?: number; onPress: () => void }) {
  const { c, fonts, radius } = useTheme();
  const { name, note, day } = LOOKS[look];
  const says = `${note}${slow ? ' May be slow here.' : ''}`;
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={[name, suggested && 'suggested', says, size && mb(size)].filter(Boolean).join(', ')} onPress={onPress}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, padding: on ? 11 : 12, borderRadius: radius.md, borderWidth: on ? 2 : 1, borderColor: on ? c.accent : c.line, backgroundColor: c.card, opacity: pressed ? 0.7 : 1 })}>
      <Image source={day} style={{ width: 92, height: 104, borderRadius: 12 }} />
      <View style={{ flex: 1, gap: 4 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <Text style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 18 }}>{name}</Text>
          {suggested && <Text style={{ color: c.accentInk, backgroundColor: c.accent, fontFamily: fonts.bold, fontSize: 12, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 10, overflow: 'hidden' }}>Suggested</Text>}
        </View>
        <Text style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 14, lineHeight: 19 }}>{says}</Text>
        {!!size && <Text style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 14 }}>{mb(size)}</Text>}
      </View>
      <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: on ? c.accent : c.mute, alignItems: 'center', justifyContent: 'center' }}>
        {on && <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: c.accent }} />}
      </View>
    </Pressable>
  );
}
