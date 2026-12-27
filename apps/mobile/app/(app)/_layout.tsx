import { useEffect } from 'react';
import { View } from 'react-native';
import { Redirect, router, Stack, usePathname } from 'expo-router';
import { onChoice, ridesClosed, startNoticing } from '../../src/bus/noticing';
import { startRides } from '../../src/bus/rider';
import { Arrivals } from '../../src/family/Arrivals';
import { startMaps } from '../../src/maps/maps';
import { startClosed } from '../../src/family/closedStore';
import { family, startFamily } from '../../src/family/store';
import { SosBar } from '../../src/sos/Alarm';
import { onAlarm } from '../../src/sos/push';
import { startSos } from '../../src/sos/store';
import { goodbye } from '../../src/goodbye';
import { useSession } from '../../src/session';

export default function SignedIn() {
  const { me } = useSession();
  const id = me?.id;
  const path = usePathname();
  useEffect(() => (id ? startMaps() : undefined), [id]);
  useEffect(() => (id ? startRides() : undefined), [id]);
  useEffect(() => (id ? startNoticing(id) : undefined), [id]);
  useEffect(() => (id ? startFamily(id) : undefined), [id]);
  useEffect(() => (id ? startClosed(id, family, { get: ridesClosed, subscribe: onChoice }) : undefined), [id]);
  useEffect(() => (id ? startSos(id) : undefined), [id]);
  // the alarm on the phone was tapped, perhaps while Zia was closed
  useEffect(() => (id ? onAlarm((person) => router.navigate(`/map?sos=${encodeURIComponent(person)}`)) : undefined), [id]);
  if (me === null) return <Redirect href={goodbye.now ? '/deleted' : path === '/account/delete' ? '/sign-in?to=delete' : '/sign-in'} />;
  if (me === undefined) return null;
  return (
    <View style={{ flex: 1 }}>
      <Stack screenOptions={{ headerShown: false }} />
      <Arrivals me={me.id} />
      <SosBar />
    </View>
  );
}
