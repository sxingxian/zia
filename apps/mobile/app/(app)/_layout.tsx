import { useEffect } from 'react';
import { View } from 'react-native';
import { Redirect, router, Stack, usePathname } from 'expo-router';
import { onChoice, ridesClosed, startNoticing } from '../../src/bus/noticing';
import { startRides } from '../../src/bus/rider';
import { Asked } from '../../src/family/Asked';
import { Arrivals } from '../../src/family/Arrivals';
import { startMaps } from '../../src/maps/maps';
import { startClosed } from '../../src/family/closedStore';
import { family, pickSpace, startFamily } from '../../src/family/store';
import { SosBar } from '../../src/sos/Alarm';
import { onAlarm, onAsked, onMessage, onMoments, onNotes, onPlans, onReminder } from '../../src/sos/push';
import { resumeVideos } from '../../src/videos/store';
import { startMoments } from '../../src/moments/store';
import { startPlus } from '../../src/plus/store';
import { startRings } from '../../src/plans/store';
import { startSos } from '../../src/sos/store';
import { startThings } from '../../src/things/store';
import { startTrips } from '../../src/trips/store';
import { Changed } from '../../src/texts/Changed';
import { goodbye } from '../../src/goodbye';
import { useSession } from '../../src/session';

function pickOf(person: string) {
  const { spaces, people } = family.get();
  const of = spaces.find((s) => people[s.id]?.some((p) => p.id === person));
  if (of) pickSpace(of.id);
}

export default function SignedIn() {
  const { me } = useSession();
  const id = me?.id;
  const path = usePathname();
  useEffect(() => (id ? startMaps() : undefined), [id]);
  useEffect(() => (id ? startRides() : undefined), [id]);
  useEffect(() => (id ? startNoticing(id) : undefined), [id]);
  useEffect(() => (id ? startFamily(id) : undefined), [id]);
  useEffect(() => (id ? startThings(id) : undefined), [id]);
  useEffect(() => { if (!id) return; resumeVideos(id); return startMoments(id); }, [id]);
  useEffect(() => (id ? startPlus() : undefined), [id]);
  useEffect(() => (id ? startRings(id) : undefined), [id]);
  useEffect(() => (id ? startClosed(id, family, { get: ridesClosed, subscribe: onChoice }) : undefined), [id]);
  useEffect(() => (id ? startSos(id) : undefined), [id]);
  useEffect(() => (id ? startTrips(id) : undefined), [id]);
  // the alarm on the phone was tapped, perhaps while Zia was closed
  useEffect(() => (id ? onAlarm((person) => router.dismissTo(`/map?sos=${encodeURIComponent(person)}`)) : undefined), [id]);
  // a message was tapped: its family's chat
  useEffect(() => (id ? onMessage((person) => { pickOf(person); router.dismissTo('/chat'); }) : undefined), [id]);
  useEffect(() => (id ? onMoments((person) => { pickOf(person); router.dismissTo('/moments'); }) : undefined), [id]);
  useEffect(() => (id ? onAsked(() => { router.dismissTo('/map'); void family.refresh(); }, () => void family.refresh()) : undefined), [id]); // the question itself comes up by itself (Asked)
  useEffect(() => (id ? onNotes((person) => { pickOf(person); router.dismissTo('/family'); router.push('/notes'); }) : undefined), [id]);
  useEffect(() => (id ? onPlans((person) => { pickOf(person); router.dismissTo('/plans'); }) : undefined), [id]);
  useEffect(() => (id ? onReminder((plan, space, day) => { pickSpace(space); router.dismissTo('/plans'); router.push(`/plans/${plan}?space=${space}&day=${day}`); }) : undefined), [id]);
  if (me === null) return <Redirect href={goodbye.now ? '/deleted' : path === '/account/delete' ? '/sign-in?to=delete' : '/sign-in'} />;
  if (me === undefined) return null;
  return (
    <View style={{ flex: 1 }}>
      <Stack screenOptions={{ headerShown: false }} />
      <Arrivals me={me.id} />
      <Asked><Changed /></Asked>
      <SosBar />
    </View>
  );
}
