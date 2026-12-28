// Trials say in the log whether this phone can cut and shrink a video, and that the place inside it is gone (scripts/trial-emulator.sh)
import { File, Paths } from 'expo-file-system';
import { FILM } from '../trialShots';
import { film } from './native';

export async function tryFilm() {
  if (!film.can) return;
  const start = Date.now(), f = new File(Paths.cache, 'try.mp4'), says = (b: Uint8Array) => String.fromCharCode(...b.slice(0, 60_000)).includes('+01.29');
  try {
    await f.write(Uint8Array.from(atob(FILM.mp4), (x) => x.charCodeAt(0)));
    const a = await film.look(f.uri);
    if (a.w !== 640 || a.h !== 360 || Math.abs(a.ms - 6_000) > 200 || !says(await f.bytes())) throw new Error(`look ${JSON.stringify(a)}`);
    const [shot] = await film.frames(f.uri, [1_000], 320);
    if (shot?.w !== 320 || shot.h !== 180) throw new Error(`frames ${JSON.stringify(shot)}`);
    const all = { from: 0, until: a.ms };
    for (const [name, cut, how, square, w, h] of [['as it is', all, { short: null, rate: null }, false, 640, 360], ['small', { from: 1_000, until: 4_000 }, { short: 180, rate: 300_000 }, false, 320, 180], ['round', all, { short: 240, rate: 300_000 }, true, 240, 240]] as const) {
      const uri = await film.make(f.uri, cut, how, square, () => {}), b = await film.look(uri);
      if (b.w !== w || b.h !== h || Math.abs(b.ms - (cut.until - cut.from)) > 400) throw new Error(`${name} ${JSON.stringify(b)}`);
      if (says(await new File(uri).bytes())) throw new Error(`${name}: the place is still in it`);
      film.drop(uri);
    }
    console.log(`trial: video works, ${Date.now() - start} ms`);
  } catch (e) { console.log(`trial: video FAILED ${(e as Error).message}`); } finally { if (f.exists) f.delete(); }
}
