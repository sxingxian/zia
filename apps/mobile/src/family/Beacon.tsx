import { Image, View } from 'react-native';
import { Face } from './Face';

// The map marker with someone's picture in it, for screens. Its measures are those in map/people.ts.
export function Beacon({ id, size }: { id: string; size: number }) {
  const width = size * (344 / 432);
  const face = width * 0.596;
  return (
    <View style={{ width, height: size, alignSelf: 'center', overflow: 'hidden' }} accessible accessibilityRole="image" accessibilityLabel="Your marker on the map">
      <Image source={require('../../assets/map/beacon.webp')} style={{ width: width * 2, height: size }} />
      <View style={{ position: 'absolute', left: width * 0.4904 - face / 2, top: size * 0.405 - face / 2 }}><Face id={id} size={face} /></View>
    </View>
  );
}
