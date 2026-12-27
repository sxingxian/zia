// A trip that someone shares by a link (Home Safe link): what whoever has the link sees, and nothing else.
import { z } from 'zod';
import type { Place } from './places';

export const TRIP_LONGEST = 8 * 3_600_000; // ms: no link lasts longer
export const TRIP_LEAST = 2 * 3_600_000;
export const TRIP_AFTER = 30 * 60_000; // how long "home safe" can still be read
export const TRIPS_AT_ONCE = 3;
export const TRIP_LINE = 4_000; // letters at most

export type TripState = 'going' | 'near' | 'there'; // near: home is close, so the place is no longer shown
export type TripView = {
  name: string; avatar: string; // never a photo
  state: TripState; home: boolean; // on the way home
  cc: string; place: Pick<Place, 'lon' | 'lat' | 'at'> | null;
  line: string; // what is left of the way (encoded), without what lies near home
  eta: number | null; first: number | null; // when they get there, and what was said at the start
  until: number;
};
export type TripMessage = { trip: TripView } | { over: true };
export type TripMap = { country: string; version: string; origin: [number, number]; tile: { island: number; area: number } };
