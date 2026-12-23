import { Redirect } from 'expo-router';

// Only trial builds set the flag, so the screen, three.js and the test tiles stay out of every other build.
const Trial = process.env.EXPO_PUBLIC_MAP_TRIAL === '1' ? require('../src/map-trial/Trial').default : null;

export default function MapTrial() {
  return Trial ? <Trial /> : <Redirect href="/" />;
}
