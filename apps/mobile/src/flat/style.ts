// How the 2D map is drawn, by day and by night. The files come from sxingxian/zia-maps pipeline/flat.py: its layers and their
// properties are described there. Pure, so it can be looked at in any browser with MapLibre.
import type { StyleSpecification, LayerSpecification, ExpressionSpecification } from '@maplibre/maplibre-gl-style-spec';

const DAY = {
  ground: '#F6F3ED', water: '#A6D3E8', wood: '#C3E0BE', park: '#D2EACD', built: '#DFD7CB', edge: '#CFC5B6', road: '#FFFFFF', side: '#E1DAD0', main: '#FFE3A6', big: '#FFD07A',
  path: '#D9CFC0', rail: '#B9B2AA', ink: '#4A4D59', soft: '#6C6F7B', halo: '#FFFFFF', station: '#0B7A67', far: '#E9E4DB',
};
const NIGHT: typeof DAY = {
  ground: '#191C2E', water: '#14283F', wood: '#17332F', park: '#1B3A35', built: '#262B45', edge: '#323857', road: '#3A4061', side: '#212540', main: '#5A5468', big: '#75675F',
  path: '#30365A', rail: '#4A5072', ink: '#D5D7E2', soft: '#A4A7B7', halo: '#121423', station: '#5EE6C8', far: '#23273C',
};
const CLASSES = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'street', 'service', 'path'];
// how wide each class is drawn at the zooms 8, 12, 14, 16 and 19, in points; 19 is about its true width
const WIDE: Record<string, number[]> = {
  motorway: [1.2, 3, 5, 12, 70], trunk: [1, 2.6, 4.6, 11, 64], primary: [0.7, 2.2, 4, 10, 56], secondary: [0, 1.6, 3.2, 9, 48], tertiary: [0, 1.1, 2.6, 7.5, 42],
  street: [0, 0.5, 1.6, 6, 34], service: [0, 0, 0.8, 3, 18], path: [0, 0, 0.5, 1.2, 5],
};
const STEPS = [8, 12, 14, 16, 19];
const NAMES = ['near', 'wide'] as const;

export type Drawn = { cc: string; zooms: { wide: [number, number]; near: [number, number] } }; // a country, and the zooms of its two levels
export const WAY_UNDER = 'names'; // what the app draws on the map itself goes before this layer, so that names stay readable

// `folder`: where the tiles lie, as a file:// address; `letters`: where the shapes of the letters lie
export function flatStyle(dark: boolean, folder: string, letters: string, lands: Drawn[]): StyleSpecification {
  const c = dark ? NIGHT : DAY;
  const font = ['Zia'], bold = ['ZiaBold'];
  const by = (v: Record<string, number | string>, other: number | string) => ['match', ['get', 'c'], ...Object.entries(v).flat(), other] as unknown as ExpressionSpecification;
  const width = (more: number) => ['interpolate', ['exponential', 1.5], ['zoom'], ...STEPS.flatMap((z, i) => [z, by(Object.fromEntries(CLASSES.map((k) => [k, WIDE[k]![i]! && WIDE[k]![i]! + more * (z > 14 ? 1.6 : 1)])), 0)])] as unknown as ExpressionSpecification;
  const tint = by({ motorway: c.big, trunk: c.big, primary: c.main, path: c.path }, c.road);
  const order = by(Object.fromEntries(CLASSES.map((k, i) => [k, CLASSES.length - i])), 0);

  const ground = (level: (typeof NAMES)[number], { cc, zooms }: Drawn): LayerSpecification[] => {
    const near = level === 'near', of = `${level}-${cc}`;
    const from = near ? { minzoom: zooms.near[0] } : {};
    const line = (id: string, more: number, color: ExpressionSpecification | string, filter: ExpressionSpecification): LayerSpecification => ({
      id: `${of}-${id}`, type: 'line', source: of, 'source-layer': 'roads', ...from, filter, layout: { 'line-cap': 'round', 'line-join': 'round', 'line-sort-key': order }, paint: { 'line-color': color, 'line-width': width(more) },
    });
    const up = ['==', ['get', 'b'], true] as unknown as ExpressionSpecification, under = ['==', ['get', 't'], true] as unknown as ExpressionSpecification;
    const flat = ['all', ['!=', ['get', 'b'], true], ['!=', ['get', 't'], true]] as unknown as ExpressionSpecification;
    const wide = ['!=', ['get', 'c'], 'path'] as unknown as ExpressionSpecification;
    return [
      ...(near ? [{ id: `${of}-base`, type: 'fill', source: of, 'source-layer': 'base', ...from, paint: { 'fill-color': c.ground, 'fill-antialias': false } } as LayerSpecification] : []),
      { id: `${of}-green`, type: 'fill', source: of, 'source-layer': 'green', ...from, paint: { 'fill-color': ['match', ['get', 'kind'], 'wood', c.wood, c.park] } },
      { id: `${of}-water`, type: 'fill', source: of, 'source-layer': 'water', ...from, paint: { 'fill-color': c.water } },
      ...(near ? [
        { ...line('under', 0, tint, under), paint: { 'line-color': tint, 'line-width': width(0), 'line-opacity': 0.35 } } as LayerSpecification,
        line('side', 1.4, c.side, ['all', flat, wide] as unknown as ExpressionSpecification),
      ] : []),
      line('road', 0, tint, near ? flat : wide),
      { id: `${of}-rail`, type: 'line', source: of, 'source-layer': 'rails', minzoom: near ? zooms.near[0] : 10, paint: { 'line-color': c.rail, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.8, 14, 1.4, 18, 3] } },
      ...(near ? [
        { id: `${of}-built`, type: 'fill', source: of, 'source-layer': 'built', minzoom: 14, paint: { 'fill-color': c.built, 'fill-outline-color': c.edge, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0.4, 15, 1] } } as LayerSpecification,
        line('bridge-side', 1.6, c.side, ['all', up, wide] as unknown as ExpressionSpecification),
        line('bridge', 0, tint, up),
      ] : []),
    ];
  };

  const kind = (...of: string[]) => ['match', ['get', 'kind'], of, true, false] as unknown as ExpressionSpecification;
  const name = ['get', 'name'] as unknown as ExpressionSpecification;
  const halo = { 'text-halo-color': c.halo, 'text-halo-width': 1.4 };
  const towns = (level: (typeof NAMES)[number], { cc, zooms }: Drawn): LayerSpecification => ({
    id: `${level}-${cc}-towns`, type: 'symbol', source: `${level}-${cc}`, 'source-layer': 'names', ...(level === 'near' ? { minzoom: zooms.near[0], maxzoom: 16.5 } : { maxzoom: zooms.near[0] }),
    filter: kind('city', 'town', 'suburb', 'village', 'island', 'quarter', 'neighbourhood'),
    layout: { 'text-field': name, 'text-font': bold, 'text-size': ['interpolate', ['linear'], ['zoom'], 8, ['match', ['get', 'r'], 0, 15, 1, 13, 11], 14, ['match', ['get', 'r'], 0, 20, 1, 18, 3, 15, 12]], 'symbol-sort-key': ['get', 'r'], 'text-max-width': 8, 'text-padding': 12 },
    paint: { 'text-color': ['match', ['get', 'r'], [0, 1, 3], c.ink, c.soft], ...halo },
  });
  const names = (land: Drawn): LayerSpecification[] => {
    const source = `near-${land.cc}`;
    return [
      { id: `${source}-streets`, type: 'symbol', source, 'source-layer': 'roads', minzoom: 14.5, filter: ['has', 'name'],
        layout: { 'text-field': name, 'text-font': font, 'symbol-placement': 'line', 'symbol-spacing': 320, 'text-size': ['interpolate', ['linear'], ['zoom'], 14, 10.5, 18, 14], 'symbol-sort-key': ['*', -1, order], 'text-padding': 6 },
        paint: { 'text-color': c.soft, ...halo } },
      { id: `${source}-numbers`, type: 'symbol', source, 'source-layer': 'built', minzoom: 17, filter: ['has', 'n'], layout: { 'text-field': ['get', 'n'], 'text-font': font, 'text-size': 11, 'text-padding': 4 }, paint: { 'text-color': c.soft, 'text-halo-color': c.built, 'text-halo-width': 1 } },
      ...([['places', 15.2, [4, 5, 6]], ['more', 16.2, [7, 8]]] as const).map(([id, from, ranks]) => ({
        id: `${source}-${id}`, type: 'symbol', source, 'source-layer': 'names', minzoom: from, filter: ['all', ['match', ['get', 'r'], ranks, true, false], ['!', kind('quarter', 'neighbourhood')]],
        layout: { 'text-field': name, 'text-font': font, 'text-size': 12, 'text-max-width': 8, 'symbol-sort-key': ['get', 'r'], 'text-padding': 10 }, paint: { 'text-color': c.soft, ...halo },
      } as unknown as LayerSpecification)),
      towns('wide', land), towns('near', land),
      { id: `${source}-stations`, type: 'symbol', source, 'source-layer': 'names', minzoom: 13, filter: kind('station'),
        layout: { 'text-field': name, 'text-font': bold, 'text-size': ['interpolate', ['linear'], ['zoom'], 13, 11, 16, 13], 'text-max-width': 9, 'text-padding': 2, 'text-variable-anchor': ['center', 'top', 'bottom', 'left', 'right'], 'text-radial-offset': 0.4, 'text-justify': 'auto' }, paint: { 'text-color': c.station, ...halo } },
    ];
  };
  return {
    version: 8, glyphs: `${letters}/{fontstack}/{range}.pbf`,
    sources: Object.fromEntries(lands.flatMap(({ cc, zooms }) => NAMES.map((k) => [`${k}-${cc}`, { type: 'vector', tiles: [`${folder}/${cc}-${k}-{z}-{x}-{y}.pbf`], minzoom: zooms[k][0], maxzoom: zooms[k][1] }]))),
    layers: [
      { id: 'ground', type: 'background', paint: { 'background-color': c.ground } },
      ...lands.flatMap((l) => ground('wide', l)), ...lands.flatMap((l) => ground('near', l)),
      { id: WAY_UNDER, type: 'background', layout: { visibility: 'none' } },
      ...lands.flatMap(names),
    ],
  };
}
