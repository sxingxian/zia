import { useState } from 'react';
import { View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { goodbye } from '../src/goodbye';
import { Body, Button, HomeMark, Label, Screen, Title } from '../src/ui';

export default function Deleted() {
  const [said] = useState(goodbye.now);
  if (!said) return <Redirect href="/" />;
  return (
    <Screen footer={<Button grow={1} title="Close" onPress={() => { goodbye.now = null; router.replace('/sign-in'); }} />}>
      <Label>Zia</Label>
      <Title>Your account is deleted</Title>
      <View style={{ alignItems: 'center', paddingVertical: 28 }}><HomeMark size={124} /></View>
      <Body mute>{['Your account and your places are gone.', ...said.heirs].join(' ')}</Body>
      <Body mute>You can delete the app too. If you come back one day, you start afresh.</Body>
    </Screen>
  );
}
