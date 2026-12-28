// Writes src/maps/countries.json: every published country with its towns and how big each first download is, also for Light 3D and, where there is one, for the 2D map.
// Run after new countries are published:
//   node scripts/build-map-list.mjs <folder of <cc>.json manifests> <path to all-the-cities/index.js>
// Towns are from GeoNames (CC BY 4.0), credited on the "Maps on this phone" screen.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { around, everything, needs, parseManifest } from '../src/maps/pack.ts';

const [manifests, cities] = process.argv.slice(2);
const TOWNS = 30;
// GeoNames lists a city-state as one town: its neighbourhoods, by hand
const MORE = {
  SG: [['Ang Mo Kio', 103.848, 1.37], ['Bedok', 103.93, 1.324], ['Bishan', 103.848, 1.351], ['Bukit Batok', 103.749, 1.349],
    ['Bukit Merah', 103.823, 1.282], ['Bukit Panjang', 103.772, 1.378], ['Choa Chu Kang', 103.745, 1.385], ['Clementi', 103.765, 1.315],
    ['Geylang', 103.887, 1.318], ['Hougang', 103.886, 1.371], ['Jurong East', 103.742, 1.333], ['Jurong West', 103.707, 1.34],
    ['Kallang', 103.866, 1.311], ['Marine Parade', 103.905, 1.303], ['Pasir Ris', 103.949, 1.372], ['Punggol', 103.902, 1.405],
    ['Queenstown', 103.806, 1.294], ['Sembawang', 103.82, 1.449], ['Sengkang', 103.895, 1.391], ['Serangoon', 103.87, 1.35],
    ['Tampines', 103.945, 1.353], ['Toa Payoh', 103.849, 1.334], ['Yishun', 103.835, 1.429]],
};
// the United States comes state by state: US-NY
const byCountry = Map.groupBy(createRequire(import.meta.url)(resolve(cities)), (c) => (c.country === 'US' ? `US-${c.adminCode}` : c.country));
const LOOKS = ['full', 'light', 'flat'];
const sum = (all, look) => all.reduce((n, a) => n + (needs(look, a.lod) ? a.bytes : 0), 0);
const mb = (bytes) => Math.max(1, Math.round(bytes / 1e6));
const round = (n) => Math.round(n * 1000) / 1000;
const out = [];
for (const f of readdirSync(manifests).filter((f) => /^[a-z]{2}(-[a-z]{2})?\.json$/.test(f)).sort()) {
  const text = readFileSync(resolve(manifests, f), 'utf8');
  const { country, version, name } = JSON.parse(text);
  const m = parseManifest(text, country, version), all = everything(m);
  const towns = (byCountry.get(country) ?? [])
    .sort((a, b) => (b.featureCode === 'PPLC') - (a.featureCode === 'PPLC') || b.population - a.population)
    .map((c) => [c.name === name ? 'City centre' : c.name, round(c.loc.coordinates[0]), round(c.loc.coordinates[1])])
    .filter((t, i, all) => all.findIndex((u) => u[0] === t[0]) === i)
    .slice(0, TOWNS)
    .concat(MORE[country] ?? [])
    .map((t) => { const near = around(m, [{ lon: t[1], lat: t[2] }]); return [...t, ...LOOKS.map((k) => sum(near, k))]; })
    .filter((t) => t[3] > 0)
    .map(([n, lon, lat, full, light, flat]) => [n, lon, lat, mb(full), mb(light), ...(m.flat ? [mb(flat)] : [])]);
  if (!towns.length) { console.warn(`${country} ${name}: no towns, left out`); continue; }
  out.push({ code: country, name, mb: mb(sum(all, 'full')), light: mb(sum(all, 'light')), ...(m.flat ? { flat: mb(sum(all, 'flat')) } : {}), towns });
}
out.sort((a, b) => a.name.localeCompare(b.name));
writeFileSync(new URL('../src/maps/countries.json', import.meta.url), '[\n' + out.map((c) => JSON.stringify(c)).join(',\n') + '\n]\n');
console.log(`${out.length} countries`);
