import { useState } from 'react';
import { Platform } from 'react-native';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { codeIn } from '../src/events/events';
import { invited } from '../src/events/store';

// Where the link of an invitation leads: …/join#CODE. The code leaves the address at once and waits until its owner is in
export default function Join() {
  const params = useLocalSearchParams<{ '#'?: string }>();
  useState(() => {
    const code = codeIn(Platform.OS === 'web' ? window.location.hash : `#${params['#'] ?? ''}`);
    if (code) invited.set(code);
  });
  return <Redirect href="/family/join" />;
}
