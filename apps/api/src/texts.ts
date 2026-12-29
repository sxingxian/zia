// The privacy policy and the terms as published in the admin portal (0025_texts.sql), for the website (apps/landing/src/worker.ts).
import type { TextName, TextVersion } from '@zia/shared/texts';
import type { Keep } from './bus';
import type { Db } from './db';

const FOR = 300; // seconds, as for the bus switches: visitors must not keep the database awake

export function siteTexts(db: Db, keep: Keep) {
  const last: Partial<Record<TextName, TextVersion[]>> = {};
  return async (name: TextName): Promise<TextVersion[]> => {
    try {
      return (last[name] = await keep(`text/${name}`, FOR, () => db.run<TextVersion>(null, 'select * from app.site_text($1)', [name])));
    } catch (e) {
      const known = last[name]; // the database is away: as it was
      if (!known) throw e;
      console.error('texts:', (e as Error).message);
      return known;
    }
  };
}
