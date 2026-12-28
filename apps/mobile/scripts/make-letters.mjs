// Writes assets/map/letters.zip: the shapes of the app's letters for the 2D map, as MapLibre wants them. Every range of characters
// has a file, an empty one where the font has none: a range that is missing would keep a whole tile without names. Chinese,
// Japanese and Korean characters are drawn by the phone itself.
//   npm install --no-save fontnik && node scripts/make-letters.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { zipSync } from 'fflate';

const need = createRequire(process.env.FONTNIK ?? import.meta.url);
const fontnik = need('fontnik');
const FONTS = { Zia: '600SemiBold/PlusJakartaSans_600SemiBold.ttf', ZiaBold: '700Bold/PlusJakartaSans_700Bold.ttf' };
const files = {};
for (const [name, file] of Object.entries(FONTS)) {
  const font = readFileSync(createRequire(import.meta.url).resolve(`@expo-google-fonts/plus-jakarta-sans/${file}`));
  for (let start = 0; start < 65_536; start += 256) {
    const end = start + 255;
    files[`${name}/${start}-${end}.pbf`] = await new Promise((ok, no) => fontnik.range({ font, start, end }, (e, data) => (e ? no(e) : ok(new Uint8Array(data)))));
  }
}
const zip = zipSync(files, { level: 9, mtime: new Date(2026, 0, 1) });
writeFileSync(new URL('../assets/map/letters.zip', import.meta.url), zip);
console.log(Object.keys(files).length, 'files,', Math.round(zip.length / 1e3), 'KB');
