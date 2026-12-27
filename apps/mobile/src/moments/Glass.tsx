import { Pressable } from 'react-native';
import { P } from '../paths';
import { Ic } from '../sos/parts';

export const NIGHT = '#0B0C12'; // behind a photo, in light and dark
// A round button over a photo
export function Glass({ path, label, onPress }: { path: string; label: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={4} style={({ pressed }) => ({ width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}><Ic path={path} color="#FFFFFF" size={22} width={path === P.more ? 3.5 : 2} /></Pressable>;
}
export const pass = async (uri: string | null) => { if (uri) await (await import('expo-sharing')).shareAsync(uri, { mimeType: 'image/jpeg', UTI: 'public.jpeg' }).catch(() => undefined); };
