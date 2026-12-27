// The emergency numbers of the home country, or of the country this phone is in now. All inside the app: no internet needed.
import { Linking, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useMaps } from '../../src/maps/maps';
import { byCode, groupOf } from '../../src/maps/countries';
import { numbers } from '../../src/sos/numbers';
import { dial, Ic, PATHS, PersonLine } from '../../src/sos/parts';
import { useWhere } from '../../src/sos/store';
import { useTheme } from '../../src/theme';
import { Body, Button, Card, Screen, TextButton, Title } from '../../src/ui';

export default function Numbers() {
  const { c, fonts } = useTheme();
  const { home } = useMaps();
  const at = useWhere();
  const lines = at ? numbers(at.code) : [];
  const homeName = home && (groupOf(home)?.name ?? byCode.get(home)?.name);
  const alone = lines.filter((l) => !l.text).length === 1;
  return (
    <Screen>
      <View style={{ alignSelf: 'flex-start' }}><TextButton plain title="Back" onPress={() => (router.canGoBack() ? router.back() : router.dismissTo('/map'))} /></View>
      <View style={{ gap: 8 }}>
        <Title>{at?.abroad ? `You are in ${at.name}` : 'Emergency numbers'}</Title>
        <Body mute>{!at ? 'Choose your home country first. Its numbers are shown here.' : at.abroad ? 'Zia shows the numbers that work where you are.' : home ? `Your home country is ${at.name}.` : `You are in ${at.name}.`}</Body>
      </View>
      {!at && <Button title="Choose your country" onPress={() => router.push('/maps/start')} />}
      {at && !lines.length && <Card><Body>Zia has no checked emergency number for {at.name} yet. Please look it up now and save it in your phone. On a mobile phone, 112 reaches help in many countries.</Body></Card>}
      {lines.length > 0 && (
        <Card>
          <View style={{ marginVertical: -14 }}>
            {lines.map((l, i) => (
              <Pressable key={l.number + l.what} accessibilityRole="button" accessibilityLabel={`${l.text ? '' : 'Call '}${l.what}, ${l.number}`} onPress={() => (l.text ? void Linking.openURL(`sms:${l.number}`).catch(() => undefined) : dial(l.number))} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
                <PersonLine first={!i} title={l.what} note={l.text ? 'When it is not safe to talk' : alone ? 'One number for all three' : ''}
                  face={<View style={{ width: 48, height: 48, borderRadius: 24, borderWidth: 1.5, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ic path={l.text ? PATHS.text : PATHS.call} color={c.ink} size={21} /></View>}
                  end={<Text style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 22 }}>{l.number}</Text>} />
              </Pressable>
            ))}
          </View>
        </Card>
      )}
      {at && home && <Body mute>{at.abroad ? `Your ${homeName} numbers come back when you are home.` : 'These follow the home country you chose when you set up Zia. Change it under 3D map, Manage.'}</Body>}
    </Screen>
  );
}
