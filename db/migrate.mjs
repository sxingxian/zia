// Applies db/migrations/*.sql in order, once each, inside a transaction per file.
// Run by Cloudflare Workers Builds on the main branch only (build variable DATABASE_URL_MIGRATE,
// the owner role). Refuses to run if an applied file was changed afterwards.
import { readdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

// Workers Builds also builds preview branches with the same build variables:
// only main may touch the production database.
if (process.env.WORKERS_CI_BRANCH && process.env.WORKERS_CI_BRANCH !== 'main') {
  console.log('migrate: not main, skipping');
  process.exit(0);
}
const url = process.env.DATABASE_URL_MIGRATE;
if (!url) {
  console.error('migrate: DATABASE_URL_MIGRATE is not set');
  process.exit(1);
}

const dir = fileURLToPath(new URL('./migrations/', import.meta.url));
const files = (await readdir(dir)).filter((f) => /^\d{4}_[a-z0-9_]+\.sql$/.test(f)).sort();
const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: true } });
await client.connect();
try {
  await client.query(`create table if not exists public.schema_migrations (
    name text primary key, sha256 text not null, applied_at timestamptz not null default now())`);
  await client.query('select pg_advisory_lock(hashtext($1))', ['zia.migrate']);
  const { rows } = await client.query('select name, sha256 from public.schema_migrations');
  const done = new Map(rows.map((r) => [r.name, r.sha256]));
  for (const f of files) {
    const sql = await readFile(dir + f, 'utf8');
    const sum = createHash('sha256').update(sql).digest('hex');
    if (done.has(f)) {
      if (done.get(f) !== sum) throw new Error(`${f} was changed after it was applied; add a new migration instead`);
      continue;
    }
    await client.query('begin');
    try {
      await client.query(sql);
      await client.query('insert into public.schema_migrations (name, sha256) values ($1, $2)', [f, sum]);
      await client.query('commit');
      console.log(`migrate: applied ${f}`);
    } catch (e) {
      await client.query('rollback');
      throw e;
    }
  }
  console.log('migrate: up to date');
} finally {
  await client.end();
}
