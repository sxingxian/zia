import { Redirect } from 'expo-router';
import { View } from 'react-native';
import { useSession } from '../src/session';
import { TRIAL } from '../src/trial';
import { HomeMark } from '../src/ui';
import { useTheme } from '../src/theme';

export default function Index() {
  const { me } = useSession();
  const { c } = useTheme();
  if (me === undefined) {
    return <View style={{ flex: 1, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center' }}><HomeMark /></View>;
  }
  return <Redirect href={me ? (TRIAL ? '/map' : '/home') : '/sign-in'} />;
}
