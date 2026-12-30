// Stations as they were really built: their floors with the names on their own signs, which platform is where, and their colours.
// For Singapore, read from public descriptions and photos of each station (facts only, no picture was taken over). Pure.
import sg from './real-sg.json';
import my from './real-my.json';
import tw from './real-tw.json';

export type Plat = [no: string, line: string, ...to: string[]]; // to: the next big stops as its signs say; '': trains end here; none: no train uses it
export type Row = { at: [Plat, Plat | null]; side?: 1; joined?: 1 };
export type Built = { no: string; street?: 1; hall?: string; shops?: 1; also?: string[]; rows?: Row[] }; // hall: '1', or the lines it belongs to
// A ticket hall in its own shape. Metres from the middle of the platforms: x along the tracks, z across them
type At = [x: number, z: number];
export type Plan = {
  no: string; long: number; inside?: 1; // inside: what lies above is a building, not a street
  street: At[]; walls: At[]; closed: At[][]; // its floor; the platforms' length; the ground above and the hall, corner by corner; rooms nobody may enter
  mid: number; office?: At; // the lift, with a way down on both sides; the passenger service
  rails: [x0: number, z0: number, x1: number, z1: number][]; gates: [...At, many: number, across?: 1][]; // between inside and outside the gates; each row from its first post, along x or else along z
  out: { id: string; at: At; to: number; up?: 1 | 2; down?: 1 }[]; // the exits; to: degrees, 0 is along x and 90 along z. up: its stairs reach the street here (2: a wide one), down: its stairs lead down from a bridge; else a door in the wall
  signs: [...At, words: string][]; ads: [...At, long: number][]; maps: At[]; machines: [...At, many: number][]; shops: [...At, long: number, words: string][]; // but for the signs, all on the nearest wall
};
export type Real = { floors: Built[]; plan?: Plan; under?: Plan; long?: number }; // under: the underpass its exits lead through, or a second hall; long: a station without a plan, in metres (URA)

const ALL: Record<string, Record<string, Real>> = { SG: sg as unknown as Record<string, Real>, TW: tw as unknown as Record<string, Real>, MY: my as unknown as Record<string, Real> };
// lines: those that stop here, as two stations can have one name (Tampines)
export const realOf = (cc: string | null | undefined, name: string, lines: string[]): Real | undefined => { const its = ALL[cc ?? '']; return its?.[name] ?? lines.map((l) => its?.[`${name} ${l}`]).find(Boolean); };
