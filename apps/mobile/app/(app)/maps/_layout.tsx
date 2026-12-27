import { Stack, router } from 'expo-router';
import { useMaps } from '../../../src/maps/maps';
import { Body, Button, Screen, Title } from '../../../src/ui';

// The screens below read what is saved on the phone, so they wait for it
export default function MapsLayout() {
  const { ready, broken } = useMaps();
  if (broken) {
    return (
      <Screen footer={<Button grow={1} title="Back" onPress={() => router.dismissTo('/map')} />}>
        <Title>No room for maps here</Title>
        <Body mute>Zia couldn’t open its map storage. A private browser window can cause this. Everything else works.</Body>
      </Screen>
    );
  }
  return ready ? <Stack screenOptions={{ headerShown: false }} /> : null;
}
