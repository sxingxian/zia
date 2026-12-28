import { Buffer } from 'node:buffer';
import { neon } from '@neondatabase/serverless';

// One query run as the signed-in user (or nobody). The API role is a member of app_user,
// so row-level security applies; app.user_id lives only for this transaction.
export type Db = {
  run<T = Record<string, unknown>>(userId: string | null, text: string, params?: unknown[]): Promise<T[]>;
};

export function neonDb(url: string): Db {
  const sql = neon(url);
  return {
    async run(userId, text, params = []) {
      const [, result] = await sql.transaction([
        sql.query("select set_config('app.user_id', $1, true)", [userId ?? '']),
        sql.query(text, params),
      ]);
      return result as never;
    },
  };
}

// bytea goes over the wire as plain hex text; queries wrap it in decode($n, 'hex')
export const hex = (b: Uint8Array) => Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString('hex');
