// Where Zia has bus times. An admin can turn each place off for every family (apps/admin, migration 0010); a place
// that is off turns off everything in it. A new place is on. Once a state has a second city, give it `in` as well.
export type BusPlace = {
  id: string; // each begins with that of the place around it: MY, MY.johor
  name: string;
  has: string; // what is in it, for the admin
  areas?: string[]; // its files in zia-maps (bus/), by name
  key?: 'lta' | 'tfl'; // the service key it needs
  in?: BusPlace[];
};
const state = (id: string, name: string, has: string, ...areas: string[]): BusPlace => ({ id: `MY.${id}`, name, has, areas });
export const BUS_PLACES: BusPlace[] = [
  { id: 'SG', name: 'Singapore', has: 'The whole country', key: 'lta' },
  { id: 'MY', name: 'Malaysia', has: 'State by state', in: [
    state('johor', 'Johor', 'Johor Bahru', 'mybas-johor'),
    state('kedah', 'Kedah', 'Alor Setar', 'mybas-alor-setar'),
    state('kelantan', 'Kelantan', 'Kota Bharu', 'mybas-kota-bharu'),
    state('kuala-lumpur', 'Kuala Lumpur and Selangor', 'Kuala Lumpur, 2 services', 'rapid-bus-kl', 'rapid-bus-mrtfeeder'),
    state('melaka', 'Melaka', 'Melaka City', 'mybas-melaka'),
    state('negeri-sembilan', 'Negeri Sembilan', 'Seremban, once it publishes a timetable', 'mybas-seremban-a', 'mybas-seremban-b'),
    state('penang', 'Penang', 'George Town', 'rapid-bus-penang'),
    state('perak', 'Perak', 'Ipoh, once it publishes a timetable', 'mybas-ipoh'),
    state('perlis', 'Perlis', 'Kangar', 'mybas-kangar'),
    state('sarawak', 'Sarawak', 'Kuching', 'mybas-kuching'),
    state('terengganu', 'Terengganu', 'Kuala Terengganu', 'mybas-kuala-terengganu'),
  ] },
  { id: 'HK', name: 'Hong Kong', has: 'The whole city, with green minibuses' },
  { id: 'GB', name: 'United Kingdom', has: 'Only London for now', in: [{ id: 'GB.england', name: 'England', has: 'London', areas: ['gb'], key: 'tfl' }] },
  { id: 'TW', name: 'Taiwan', has: 'Only Taipei and New Taipei for now', in: [{ id: 'TW.taipei', name: 'Taipei and New Taipei', has: 'Both cities', areas: ['tw'] }] },
];
export const BUS_OFF_WHY = {
  off: 'Bus times are switched off for now.',
  timetable: 'The timetable is being fixed.',
  service: 'The bus service has a problem.',
} as const;
export type BusOffWhy = keyof typeof BUS_OFF_WHY;
export type BusSwitches = Partial<Record<string, BusOffWhy>>; // the places that are off, by id
export type BusOff = { place: string; why: BusOffWhy };

export const everyPlace = (list = BUS_PLACES): BusPlace[] => list.flatMap((p) => [p, ...everyPlace(p.in ?? [])]);

// Is a country, or one of its areas, off? Without an area a country is also off when everything in it is.
export function busOff(off: BusSwitches, cc: string, area?: string): BusOff | null {
  const look = (p: BusPlace): BusOff | null => {
    const why = off[p.id];
    if (why) return { place: p.name, why };
    if (!p.in) return null;
    if (area) { const q = p.in.find((x) => everyPlace([x]).some((y) => y.areas?.includes(area))); return q ? look(q) : null; }
    const all = p.in.map(look);
    return all.every(Boolean) ? (all.length === 1 ? all[0]! : { ...all[0]!, place: p.name }) : null;
  };
  const country = BUS_PLACES.find((p) => p.id === cc);
  return country ? look(country) : null;
}
