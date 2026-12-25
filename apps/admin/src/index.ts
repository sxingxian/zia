import w400 from '@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-400-normal.woff2';
import w600 from '@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-600-normal.woff2';
import w700 from '@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-700-normal.woff2';
import { neonDb } from '@zia/api/src/db';
import { tryKey } from '@zia/api/src/keys';
import mark from '../../landing/public/zia-mark.webp';
import { createAdmin } from './app';

type Bindings = { DATABASE_URL: string; KEYS_SECRET: string };

export default createAdmin((env) => {
  const { DATABASE_URL, KEYS_SECRET } = env as Bindings;
  if (!DATABASE_URL || !KEYS_SECRET) throw new Error('Worker secrets missing');
  return { db: neonDb(DATABASE_URL), secret: KEYS_SECRET, tryKey };
}, { '400.woff2': w400, '600.woff2': w600, '700.woff2': w700, 'mark.webp': mark });
