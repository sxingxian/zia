// Writes assets/map/letters.zip: the shapes of the app's letters for the 2D map, as MapLibre wants them. Every range of characters
// has a file, an empty one where the font has none: a range that is missing would keep a whole tile without names. Chinese,
// Japanese and Korean characters are drawn by the phone itself. Plus Jakarta Sans has no Greek, Arabic, Thai and so on: those come
// from Noto Sans (SIL Open Font License, as ours). Letters that only stand right once they are joined by rules MapLibre does not know
// (Hindi, Bengali, Burmese, Khmer) stay out: nothing is better than a name written wrong.
//   In an empty folder: npm install fontnik @expo-google-fonts/noto-sans{,-arabic,-hebrew,-thai,-lao,-georgian,-armenian}
//   FONTNIK=<that folder>/x.js node scripts/make-letters.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { zipSync } from 'fflate';

const need = createRequire(process.env.FONTNIK ?? import.meta.url);
const fontnik = need('fontnik');
const WEIGHTS = { Zia: '600SemiBold', ZiaBold: '700Bold' };
const MORE = { NotoSans: 'noto-sans', NotoSansArabic: 'noto-sans-arabic', NotoSansHebrew: 'noto-sans-hebrew', NotoSansThai: 'noto-sans-thai', NotoSansLao: 'noto-sans-lao', NotoSansGeorgian: 'noto-sans-georgian', NotoSansArmenian: 'noto-sans-armenian' };
const RARE = (at) => (at >= 0x1c00 && at < 0x1f00) || (at >= 0x2200 && at < 0xfb00) || (at >= 0xfc00 && at < 0xfe00); // for scholars, not on a map: ours are enough there
const wait = (f) => new Promise((ok, no) => f((e, data) => (e ? no(e) : ok(data))));
const files = {};
for (const [name, weight] of Object.entries(WEIGHTS)) {
  const fonts = [readFileSync(createRequire(import.meta.url).resolve(`@expo-google-fonts/plus-jakarta-sans/${weight}/PlusJakartaSans_${weight}.ttf`)),
    ...Object.entries(MORE).map(([file, from]) => readFileSync(need.resolve(`@expo-google-fonts/${from}/${weight}/${file}_${weight}.ttf`)))];
  for (let start = 0; start < 65_536; start += 256) {
    const end = start + 255, own = RARE(start) ? fonts.slice(0, 1) : fonts;
    const each = await Promise.all(own.map((font) => wait((done) => fontnik.range({ font, start, end }, done))));
    files[`${name}/${start}-${end}.pbf`] = new Uint8Array(await wait((done) => fontnik.composite(each, done))); // the first font that has a letter gives it
  }
}
const zip = zipSync(files, { level: 9, mtime: new Date(2026, 0, 1) });
writeFileSync(new URL('../assets/map/letters.zip', import.meta.url), zip);
console.log(Object.keys(files).length, 'files,', Math.round(zip.length / 1e3), 'KB');
