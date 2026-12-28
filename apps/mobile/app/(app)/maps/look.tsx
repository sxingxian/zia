import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { ChooseMap, LOOKS, useSuggested } from '../../../src/map/ChooseMap';
import { maps, useMaps } from '../../../src/maps/maps';
import { around, mb, needs, type Look } from '../../../src/maps/pack';

// Another map for this phone, once there is one
export default function ChangeMap() {
  const { prefs, countries } = useMaps();
  const now = prefs.look ?? 'full';
  const { suggested, test } = useSuggested();
  const [sizes, setSizes] = useState<Record<Look, number> | null>(null); // of what is always kept here: around each place
  useEffect(() => {
    void (async () => {
      const all = { full: 0, light: 0 };
      for (const [cc, k] of Object.entries(countries)) {
        const m = await maps.manifest(cc).catch(() => null);
        for (const a of m ? (k.all ? m.archives : around(m, k.places)) : []) { all.full += a.bytes; if (needs('light', a.lod)) all.light += a.bytes; }
      }
      setSizes(all.full ? all : null);
    })();
  }, []);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/maps'));
  const more = sizes && sizes.full - sizes.light;
  return (
    <View style={{ flex: 1 }}>
      {test}
      <ChooseMap label="Maps on this phone" suggested={suggested} sizes={sizes} now={now} onBack={back}
        action={(look) => (look === now ? `Keep ${LOOKS[look].name}` : look === 'full' && more ? `Download, ${mb(more)}` : `Use ${LOOKS[look].name}`)}
        onPick={(look) => { void maps.setLook(look); if (look === 'full' && now !== 'full') router.replace('/maps/progress'); else back(); }} />
    </View>
  );
}
