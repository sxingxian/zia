import { useEffect } from 'react';
import { router } from 'expo-router';

// Home is the map. This address stays for links from before there was a bottom bar
export default function Home() {
  useEffect(() => router.dismissTo('/map'), []);
  return null;
}
