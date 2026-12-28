// "Your year in 30 seconds": choose the photos, wait while the phone makes the film, look at it, send it
import { useCallback, useState } from 'react';
import { Image, Platform, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useFamily } from '../../../src/family/store';
import { useMoments, usePicture } from '../../../src/moments/store';
import type { Shot } from '../../../src/moments/moments';
import { useAlarms, useOwn } from '../../../src/sos/store';
import { TRIAL } from '../../../src/trial';
import { useTheme } from '../../../src/theme';
import { Body, Button, ErrorText, Label, Screen, Tick, Title } from '../../../src/ui';
import { FILM, LEAST, MOST, pick } from '../../../src/year/film';
import { film, send } from '../../../src/year/files';
import { useMaps } from '../../../src/maps/maps';
import { Make } from '../../../src/year/Make';
import { useYear } from '../../../src/year/store';
import { month } from '../../../src/year/words';

export default function Year() {
  const { c, fonts, radius } = useTheme(), { height } = useWindowDimensions();
  const { space: id, fps } = useLocalSearchParams<{ space: string; fps?: string }>(), space = useFamily().spaces.find((s) => s.id === id), all = useMoments(id), { year, shots, cc, home } = useYear(space, all.all);
  const [chosen, setChosen] = useState<Set<string> | null>(null), [making, setMaking] = useState<Shot[] | null>(null), [part, setPart] = useState(0), [uri, setUri] = useState<string | null>(null), [error, setError] = useState<string | null>(null);
  const alarms = useAlarms().filter((a) => a.sos.ended === null).length > 0, sos = !!useOwn().mine || alarms;
  const done = useCallback((made: string | null) => { setMaking(null); if (made) setUri(made); else setError('The film couldn’t be made. Try again.'); }, []);
  const flat = useMaps().prefs.look === 'flat';
  const leave = () => (router.canGoBack() ? router.back() : router.dismissTo('/moments'));
  if (!all.ready) return null;
  if (!space || !year || (shots.length < LEAST && !making && !uri)) return <Redirect href="/moments" />;
  const on = chosen ?? new Set(pick(shots)), tall = Math.round(Math.max(240, Math.min(480, height - 440))), box = { width: Math.round((tall * FILM.wide) / FILM.high), height: tall, alignSelf: 'center', borderRadius: radius.lg, overflow: 'hidden', backgroundColor: '#0B1522' } as const;

  if (uri) return <Ready family={space.name} year={year} uri={uri} box={box} onLeave={leave} />;
  if (making) return (
    <Screen footer={<Button ghost grow={1} title="Cancel" onPress={() => setMaking(null)} />}>
      <View style={{ gap: 6 }}><Label>{space.name}</Label><Title>Making your film</Title><Body mute>A few minutes. Keep Zia open.</Body></View>
      <View style={box}><Make space={space} home={home} cc={cc} year={year} count={shots.length} shots={making} fps={TRIAL && fps ? Number(fps) : undefined} hold={() => sos} onPart={setPart} onDone={done} /></View>
      <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(part * 100) }} style={{ height: 8, borderRadius: 4, backgroundColor: c.line, overflow: 'hidden' }}><View style={{ width: `${part * 100}%`, height: 8, borderRadius: 4, backgroundColor: c.accent }} /></View>
      <Body mute>It is made on this phone. We never get it.</Body>
    </Screen>
  );
  const change = (s: Shot) => { const next = new Set(on); if (!next.delete(s.id) && next.size < MOST) next.add(s.id); setChosen(next); };
  return (
    <Screen footer={<><Button ghost grow={1} title="Cancel" onPress={leave} />{flat ? <Button grow={1.6} title="Change map" onPress={() => router.push('/maps/look')} /> : <Button grow={1.6} title="Make the film" disabled={on.size < LEAST} onPress={() => { setError(null); setPart(0); setMaking(shots.filter((s) => on.has(s.id))); }} />}</>}>
      <View style={{ gap: 6 }}><Label>{space.name}</Label><Title>Your year in 30 seconds</Title><Body mute>{flat ? 'The film is made with a 3D map.' : on.size < LEAST ? `Choose at least ${LEAST} photos.` : `${on.size} of at most ${MOST} photos. Tap to change them.`}</Body></View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {shots.map((s) => (
          <Pressable key={s.id} accessibilityRole="checkbox" accessibilityState={{ checked: on.has(s.id), disabled: !on.has(s.id) && on.size >= MOST }} accessibilityLabel={`${month(s.taken)}${s.text ? `, ${s.text}` : ''}`} onPress={() => change(s)}
            style={({ pressed }) => ({ width: '32%', aspectRatio: 1, borderRadius: 16, overflow: 'hidden', backgroundColor: c.line, opacity: pressed ? 0.7 : 1 })}>
            <Small space={space.id} id={s.id} dim={!on.has(s.id)} />
            <View style={{ position: 'absolute', right: 7, top: 7, width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: '#FFFFFF', backgroundColor: on.has(s.id) ? c.accent : 'rgba(10,11,18,0.35)', alignItems: 'center', justifyContent: 'center' }}>{on.has(s.id) && <Tick color={c.accentInk} size={16} />}</View>
            <Text style={{ position: 'absolute', left: 8, bottom: 6, color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 13, textShadowColor: 'rgba(0,0,0,0.7)', textShadowRadius: 6 }}>{month(s.taken).slice(0, 3)}</Text>
          </Pressable>
        ))}
      </View>
      <Body mute>Photos by children are left out. Places near your home are not shown.</Body>
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}

function Small({ space, id, dim }: { space: string; id: string; dim: boolean }) {
  const uri = usePicture(space, id, 'small');
  return uri ? <Image source={{ uri }} style={{ width: '100%', height: '100%', opacity: dim ? 0.55 : 1 }} /> : null;
}

function Ready({ family, year, uri, box, onLeave }: { family: string; year: number; uri: string; box: object; onLeave: () => void }) {
  const player = useVideoPlayer(uri, (p) => { p.loop = true; p.muted = true; p.play(); });
  const [note, setNote] = useState<string | null>(null), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  async function go(what: () => Promise<unknown>, said?: string) { setBusy(true); setError(null); try { await what(); if (said) setNote(said); } catch (e) { console.warn('year:', (e as Error).message); setError('That didn’t work. Try again.'); } finally { setBusy(false); } }
  return (
    <Screen footer={<>
      {film?.canSave ? <Button ghost grow={1} title={note ? 'Done' : 'Save'} busy={busy && !note} onPress={() => (note ? onLeave() : void go(() => film!.save(uri, `Zia ${year}.mp4`), 'Saved with your videos.'))} /> : <Button ghost grow={1} title="Done" onPress={onLeave} />}
      <Button grow={1.6} title="Send" onPress={() => void go(() => send(uri))} />
    </>}>
      <View style={{ gap: 6 }}><Label>{family}</Label><Title>{`Your ${year} is ready`}</Title><Body mute>{note ?? 'Look at it first. Whoever you send it to sees these photos.'}</Body></View>
      <View style={box}><VideoView player={player} style={{ flex: 1 }} contentFit="cover" nativeControls={Platform.OS !== 'web'} accessibilityLabel={`The film of your ${year}`} /></View>
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
