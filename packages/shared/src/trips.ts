// A trip that someone shares by a link (Home Safe link): what whoever has the link sees, and nothing else.
import { z } from 'zod';
import { AVATAR_PATTERN, lonLat, type LonLat } from './schemas';

export const TRIP_LONGEST = 8 * 3_600_000; // ms: no link lasts longer
export const TRIP_LEAST = 2 * 3_600_000;
export const TRIP_AFTER = 30 * 60_000; // how long "home safe" can still be read
export const TRIP_GAP_MS = 3_000; // anything faster is ignored
export const TRIP_WATCHERS = 50;
const LINE = 6_000; // letters at most: some 600 bends

// near: home is close, so the place is no longer told
export type TripState = 'going' | 'near' | 'there';
const country = z.string().regex(/^([A-Z]{2}|US-[A-Z]{2})$/);
const time = z.number().int().min(0).max(1e14);

// What the phone says. Nobody but the phone knows where home is, so it leaves out the places near it by itself (apps/mobile/src/trips/hide.ts)
export const tripStart = z.object({ avatar: z.string().regex(AVATAR_PATTERN), home: z.boolean(), eta: time.nullable() });
export const tripSaid = z.object({
  state: z.enum(['going', 'near', 'there']),
  cc: country, place: lonLat.nullable(),
  line: z.string().max(LINE).regex(/^[?-~]*$/), // what is left of the way (line.ts)
  eta: time.nullable(),
});
export type TripSaid = z.infer<typeof tripSaid>;

export type TripView = {
  name: string; avatar: string; // never a photo
  state: TripState; home: boolean; // on the way home
  cc: string; place: (LonLat & { at: number }) | null;
  line: string;
  eta: number | null; first: number | null; // when they get there, and what was said at the start
  until: number;
};
export type TripMessage = { trip: TripView } | { over: true };
export type TripLink = { token: string; key: string; until: number }; // token: in the link. key: lets the phone tell and end this trip, and nothing else
export type TripTold = { watching: number; until: number };
export type TripMap = { country: string; version: string; origin: [number, number]; tile: { island: number; area: number } };
