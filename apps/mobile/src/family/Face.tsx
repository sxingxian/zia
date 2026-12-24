import { memo, useId } from 'react';
import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { avatarById } from './avatars';

// Each copy gets its own names inside the drawing: on the web a second copy would otherwise borrow the colours of the
// first, and lose them when the screen with the first one is hidden.
export const Face = memo(function Face({ id, size }: { id: string; size: number }) {
  const own = useId().replace(/\W/g, '');
  const xml = avatarById(id).svg.replace(/( id="|url\(#)/g, `$1${own}`);
  return <View aria-hidden importantForAccessibility="no-hide-descendants" style={{ width: size, height: size }}><SvgXml xml={xml} width={size} height={size} /></View>;
});
