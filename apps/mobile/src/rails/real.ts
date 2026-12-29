// Stations as they were really built: their floors with the names on their own signs, which platform is where, and their colours.
// For Singapore, read from public descriptions and photos of each station (facts only, no picture was taken over). Pure.
import sg from './real-sg.json';

export type Plat = [no: string, line: string, ...to: string[]]; // to: the next big stops as its signs say; '': trains end here; none: no train uses it
export type Row = { at: [Plat, Plat | null]; side?: 1; joined?: 1 };
export type Built = { no: string; street?: 1; hall?: string; shops?: 1; also?: string[]; rows?: Row[] }; // hall: '1', or the lines it belongs to
// A ticket hall in its own shape. Metres from the middle of the platforms: x along the tracks, z across them
export type Plan = {
  long: number; street: [x: number, z: number][]; walls: [x: number, z: number][]; closed: Box[]; // the platforms' length; the ground above and the hall, corner by corner; rooms nobody may enter
  mid: number; office: [x: number, z: number]; // the lift, with a way down on both sides; the passenger service
  rails: [x0: number, z0: number, x1: number, z1: number][]; // between inside and outside the gates
  gates: [x: number, z: number, many: number][]; // each row from its first post, along the tracks
  out: { id: string; x: number; z: number; to: 'n' | 's'; up?: 1 }[]; // the exits: n is -z. up: its stairs reach the street here, else a door in the wall
  signs: [x: number, z: number, words: string][]; ads: [x: number, z: number, long: number][]; maps: [x: number, z: number][]; machines: [x: number, z: number, many: number][]; shops: [x: number, z: number, long: number, words: string][];
};
type Box = [x0: number, x1: number, z0: number, z1: number];
export type Real = { floors: Built[]; plan?: Plan };

const ALL: Record<string, Record<string, Real>> = { SG: sg as unknown as Record<string, Real> };
export const realOf = (cc: string | null | undefined, name: string): Real | undefined => ALL[cc ?? '']?.[name];
