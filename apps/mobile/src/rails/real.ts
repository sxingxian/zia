// Stations as they were really built: their floors with the names on their own signs, which platform is where, and their colours.
// For Singapore, read from public descriptions and photos of each station (facts only, no picture was taken over). Pure.
import sg from './real-sg.json';

export type Plat = [no: string, line: string, ...to: string[]]; // to: the next big stops as its signs say; '': trains end here; none: no train uses it
export type Row = { at: [Plat, Plat | null]; side?: 1; joined?: 1 };
export type Built = { no: string; street?: 1; hall?: string; shops?: 1; also?: string[]; rows?: Row[] }; // hall: '1', or the lines it belongs to
export type Real = { floors: Built[] };

const ALL: Record<string, Record<string, Real>> = { SG: sg as unknown as Record<string, Real> };
export const realOf = (cc: string | null | undefined, name: string): Real | undefined => ALL[cc ?? '']?.[name];
