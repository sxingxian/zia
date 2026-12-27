// The page of a shared trip (apps/trip) stands beside the web app, under /trip/
import { cpSync } from 'node:fs';
cpSync(new URL('../../trip/dist/', import.meta.url), new URL('../dist/trip/', import.meta.url), { recursive: true });
