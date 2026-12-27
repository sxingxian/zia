import { Suspense, lazy } from 'react';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { AlarmPage } from '../../src/sos/Alarm';
import { useAlarms } from '../../src/sos/store';
import { useMaps } from '../../src/maps/maps';

// three.js is big, so it loads with the first look at the map
const FamilyMap = lazy(() => import('../../src/map/FamilyMap'));

export default function MapScreen() {
  const { ready, broken, home } = useMaps();
  const all = useAlarms(), who = useLocalSearchParams<{ sos?: string }>().sos;
  const alarm = all.find((a) => a.person.id === who) ?? all[0];
  if (alarm && (broken || (ready && !home))) return <AlarmPage alarm={alarm} />; // where is said in words, and the way there opens in the phone's map app
  if (broken || (ready && !home)) return <Redirect href={broken ? '/maps' : '/maps/start'} />;
  return ready ? <Suspense fallback={null}><FamilyMap /></Suspense> : null;
}
