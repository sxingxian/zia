import { memo, useEffect, useId } from 'react';
import { Image, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { useTheme } from '../theme';
import { avatarById, isPhoto } from './avatars';
import { photo, usePhoto } from './photos';

export const Face = memo(function Face({ id, size }: { id: string; size: number }) {
  return (
    <View aria-hidden importantForAccessibility="no-hide-descendants" style={{ width: size, height: size }}>
      {isPhoto(id) ? <Photo id={id} size={size} /> : <Drawing id={id} size={size} />}
    </View>
  );
});

// Each copy gets its own names inside the drawing: on the web a second copy would otherwise borrow the colours of the
// first, and lose them when the screen with the first one is hidden.
function Drawing({ id, size }: { id: string; size: number }) {
  const own = useId().replace(/\W/g, '');
  return <SvgXml xml={avatarById(id).svg.replace(/( id="|url\(#)/g, `$1${own}`)} width={size} height={size} />;
}

function Photo({ id, size }: { id: string; size: number }) {
  const { c } = useTheme();
  const uri = usePhoto(id);
  useEffect(() => { if (!uri) void photo(id); }, [id, uri]);
  const round = { width: size, height: size, borderRadius: size / 2, backgroundColor: c.line };
  return uri ? <Image source={{ uri }} style={round} /> : <View style={round} />;
}
