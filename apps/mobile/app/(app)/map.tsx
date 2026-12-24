import { Suspense, lazy } from 'react';
import { Redirect } from 'expo-router';
import { useMaps } from '../../src/maps/maps';

// three.js is big, so it loads with the first look at the map
const FamilyMap = lazy(() => import('../../src/map/FamilyMap'));

export default function MapScreen() {
  const { ready, broken, home } = useMaps();
  if (broken || (ready && !home)) return <Redirect href={broken ? '/maps' : '/maps/start'} />;
  return ready ? <Suspense fallback={null}><FamilyMap /></Suspense> : null;
}
