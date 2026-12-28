import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { ChooseMap, LOOKS, useSuggested } from '../../../src/map/ChooseMap';
import { maps, useMaps } from '../../../src/maps/maps';
import { around, everything, mb, needs, type Look } from '../../../src/maps/pack';

const LOOK = ['full', 'light', 'flat'] as const;

// Another map for this phone, once there is one
export default function ChangeMap() {
  const { prefs, countries } = useMaps();
  const now = prefs.look ?? 'full';
  const { suggested: suits, test } = useSuggested();
  const [sizes, setSizes] = useState<Partial<Record<Look, number>> | null>(null); // of what is always kept here: around each place
  useEffect(() => {
    void (async () => {
      const all = { full: 0, light: 0, flat: 0 };
      let flat = true; // everywhere
      for (const [cc, k] of Object.entries(countries)) {
        const m = await maps.manifest(cc).catch(() => null);
        if (!m?.flat) flat = false;
        for (const a of m ? (k.all ? everything(m) : around(m, k.places)) : []) for (const as of LOOK) if (needs(as, a.lod)) all[as] += a.bytes;
      }
      setSizes(all.full ? { ...all, flat: flat ? all.flat : undefined } : null);
    })();
  }, []);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/maps'));
  // what is still to come: Light 3D is a part of 3D, the 2D map is all its own
  const more = (look: Look) => (!sizes || look === now || (look === 'light' && now === 'full') ? 0 : (sizes[look] ?? 0) - (look === 'full' && now === 'light' ? sizes.light! : 0));
  return (
    <View style={{ flex: 1 }}>
      {test}
      <ChooseMap label="Maps on this phone" suggested={suits(!!sizes?.flat)} sizes={sizes} now={now} onBack={back}
        action={(look) => (look === now ? `Keep ${LOOKS[look].name}` : more(look) ? `Download, ${mb(more(look))}` : `Use ${LOOKS[look].name}`)}
        onPick={(look) => { void maps.setLook(look); if (look !== now && more(look)) router.replace('/maps/progress'); else back(); }} />
    </View>
  );
}
