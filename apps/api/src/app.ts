import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { secureHeaders } from 'hono/secure-headers';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { z } from 'zod';
import * as s from '@zia/shared';
import { hex, type Db } from './db';
import { hmac, newEmailCode, newInviteCode, newSessionToken, sha256 } from './crypto';
import type { Mailer } from './email';
import { COUNTRY, FILE, RECHECK_MS, VERSION, archiveIndex, key, type Archive, type MapSource, type MapStore } from './maps';

export type Maps = { store: MapStore; source: MapSource; limitBytes: number };
export type Deps = { db: Db; mail: Mailer; pepper: string; maps?: Maps };
type Env = { Variables: { deps: Deps; userId: string; tokenHash: string } };

export const SESSION_COOKIE = '__Host-zia_session';
const MAX_AGE = 30 * 24 * 3600;
const uuid = z.uuid();

class ApiError extends Error {
  constructor(readonly status: 400 | 401 | 402 | 403 | 404 | 409 | 429 | 503, readonly code: string, message: string) {
    super(message);
  }
}

// exceptions raised inside the database functions, by message
const DB_ERRORS: Record<string, [ApiError['status'], string]> = {
  not_signed_in: [401, 'Please sign in again.'],
  forbidden: [403, 'You cannot do that in this space.'],
  plan_required: [402, 'Owning another space needs Zia Plus.'],
  too_many_invites: [409, 'This space already has 10 open invites.'],
  rate_limited: [429, 'Too many tries. Wait a while and try again.'],
};

async function body<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> {
  const json = await c.req.json().catch(() => {
    throw new ApiError(400, 'bad_json', 'The request body must be JSON.');
  });
  const r = schema.safeParse(json);
  if (!r.success) throw new ApiError(400, 'invalid', r.error.issues[0]?.message ?? 'Invalid request.');
  return r.data;
}

const isNative = (c: Context) => c.req.header('x-zia-client') === 'native';

// work that may finish after the response; tests (no execution context) wait for it instead
function later(c: Context, p: Promise<unknown>) {
  const q = p.catch((e) => console.error('map cache:', e));
  try {
    c.executionCtx.waitUntil(q);
  } catch {
    return q;
  }
}

export function createApp(getDeps: (env: unknown) => Deps) {
  const indexes = new Map<string, Map<string, Archive>>(); // archive locations by country@version, per isolate
  const app = new Hono<Env>().basePath('/api/v1');

  app.use(secureHeaders({ contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }));
  app.use(bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json({ error: { code: 'too_large', message: 'Request too large.' } }, 413) }));
  app.use(async (c, next) => {
    c.set('deps', getDeps(c.env));
    c.header('cache-control', 'no-store');
    // CSRF: browsers cannot send a custom header cross-site without a CORS preflight, and we allow none
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && c.req.header('x-zia-csrf') !== '1') {
      throw new ApiError(403, 'csrf', 'Missing x-zia-csrf header.');
    }
    await next();
  });

  // ---------- sign-in ----------
  app.post('/auth/start', async (c) => {
    const { db, mail, pepper } = c.get('deps');
    const { email } = await body(c, s.startSignIn);
    const code = newEmailCode();
    const ip = c.req.header('cf-connecting-ip');
    const [r] = await db.run<{ status: string }>(null, `select app.auth_issue_code($1, decode($2, 'hex'), decode($3, 'hex')) as status`, [
      email,
      hex(await hmac(pepper, `email:${email}:${code}`)),
      ip ? hex(await hmac(pepper, `ip:${ip}`)) : null,
    ]);
    if (r?.status === 'rate_limited') throw new ApiError(429, 'rate_limited', DB_ERRORS.rate_limited![1]);
    await mail(email, code);
    // same answer whether or not the email has an account
    return c.json({ ok: true });
  });

  app.post('/auth/verify', async (c) => {
    const { db, pepper } = c.get('deps');
    const { email, code, device } = await body(c, s.verifySignIn);
    const token = newSessionToken();
    const [r] = await db.run<{ status: string; user_id: string | null }>(
      null,
      `select status, user_id from app.auth_verify_code($1, decode($2, 'hex'), decode($3, 'hex'), $4)`,
      [email, hex(await hmac(pepper, `email:${email}:${code}`)), hex(await sha256(token)), device ?? null],
    );
    if (r?.status === 'expired') throw new ApiError(400, 'expired', 'That code has expired. Ask for a new one.');
    if (r?.status === 'locked') throw new ApiError(429, 'locked', 'Too many wrong codes. Ask for a new one.');
    if (r?.status !== 'ok') throw new ApiError(400, 'wrong_code', 'That code is not right.');
    if (isNative(c)) return c.json({ token });
    setCookie(c, SESSION_COOKIE, token, { path: '/', secure: true, httpOnly: true, sameSite: 'Strict', maxAge: MAX_AGE });
    return c.json({ ok: true });
  });

  // ---------- everything below needs a session ----------
  app.use('*', async (c, next) => {
    const auth = c.req.header('authorization');
    const token = auth?.startsWith('Bearer ') ? auth.slice(7) : getCookie(c, SESSION_COOKIE);
    if (!token || token.length > 100) throw new ApiError(401, 'signed_out', 'Please sign in.');
    const tokenHash = hex(await sha256(token));
    const [r] = await c.get('deps').db.run<{ uid: string | null }>(null, `select app.session_user(decode($1, 'hex')) as uid`, [tokenHash]);
    if (!r?.uid) throw new ApiError(401, 'signed_out', 'Please sign in.');
    c.set('userId', r.uid);
    c.set('tokenHash', tokenHash);
    await next();
  });

  const run = <T>(c: Context<Env>, text: string, params: unknown[] = []) => c.get('deps').db.run<T>(c.get('userId'), text, params);

  app.post('/auth/sign-out', async (c) => {
    await c.get('deps').db.run(null, `select app.auth_sign_out(decode($1, 'hex'))`, [c.get('tokenHash')]);
    deleteCookie(c, SESSION_COOKIE, { path: '/', secure: true });
    return c.json({ ok: true });
  });

  const ME = 'select id, email, display_name as "displayName", avatar from app.users where id = app.uid()';
  app.get('/me', async (c) => c.json((await run<s.Me>(c, ME))[0]));

  app.patch('/me', async (c) => {
    const v = await body(c, s.updateMe);
    const [me] = await run<s.Me>(
      c,
      `update app.users set
         display_name = case when $1 then $2 else display_name end,
         avatar = case when $3 then $4 else avatar end
       where id = app.uid()
       returning id, email, display_name as "displayName", avatar`,
      [v.displayName !== undefined, v.displayName ?? null, v.avatar !== undefined, v.avatar ?? null],
    );
    return c.json(me);
  });

  // ---------- spaces ----------
  app.get('/spaces', async (c) =>
    c.json(
      await run<s.Space>(
        c,
        `select s.id, s.name, m.role,
                (select count(*)::int from app.space_members x where x.space_id = s.id) as members
           from app.spaces s join app.space_members m on m.space_id = s.id and m.user_id = app.uid()
          order by m.joined_at`,
      ),
    ),
  );

  app.post('/spaces', async (c) => {
    const { name } = await body(c, s.createSpace);
    const [r] = await run<{ id: string }>(c, 'select app.create_space($1) as id', [name]);
    return c.json({ id: r!.id, name: name, role: 'owner', members: 1 } satisfies s.Space, 201);
  });

  const spaceId = (c: Context) => {
    const r = uuid.safeParse(c.req.param('id'));
    if (!r.success) throw new ApiError(404, 'not_found', 'No such space.');
    return r.data;
  };

  app.get('/spaces/:id/members', async (c) => {
    const id = spaceId(c);
    const rows = await run<s.Member>(
      c,
      `select u.id, u.display_name as "displayName", u.avatar, m.role
         from app.space_members m join app.users u on u.id = m.user_id
        where m.space_id = $1 order by m.joined_at`,
      [id],
    );
    // row-level security returns nothing for a space you are not in
    if (rows.length === 0) throw new ApiError(404, 'not_found', 'No such space.');
    return c.json(rows);
  });

  app.post('/spaces/:id/invites', async (c) => {
    const id = spaceId(c);
    const { role, uses } = await body(c, s.createInvite);
    const code = newInviteCode();
    const [r] = await run<{ expires_at: string }>(c, `select app.create_invite($1, decode($2, 'hex'), $3, $4) as expires_at`, [
      id,
      hex(await hmac(c.get('deps').pepper, `invite:${code}`)),
      role,
      uses,
    ]);
    // the plain code is shown once and never stored
    return c.json({ code, expiresAt: r!.expires_at }, 201);
  });

  app.post('/invites/accept', async (c) => {
    const { code } = await body(c, s.acceptInvite);
    const [r] = await run<{ id: string | null }>(c, `select app.accept_invite(decode($1, 'hex')) as id`, [
      hex(await hmac(c.get('deps').pepper, `invite:${code}`)),
    ]);
    if (!r?.id) throw new ApiError(404, 'bad_invite', 'That invite code is wrong, used up or expired.');
    return c.json({ spaceId: r.id });
  });

  // ---------- 3D map packs (see maps.ts) ----------
  type PackRow = { version: string; checked_at: string };
  const maps = (c: Context<Env>) => {
    const m = c.get('deps').maps;
    if (!m) throw new ApiError(503, 'maps_off', 'Maps are not set up on this server yet.');
    return m;
  };
  const country = (c: Context) => {
    const v = c.req.param('country') ?? '';
    if (!COUNTRY.test(v)) throw new ApiError(404, 'no_map', 'No map for this country yet.');
    return v;
  };

  app.get('/maps/:country', async (c) => {
    const m = maps(c);
    const cc = country(c);
    const [row] = await run<PackRow>(c, 'select * from app.map_pack_get($1)', [cc]);
    let version = row?.version;
    if (!row || Date.now() - new Date(row.checked_at).getTime() > RECHECK_MS) {
      const newest = await m.source.latestVersion(cc).catch((e) => {
        if (row) return null; // GitHub is down: keep serving what we have
        throw e;
      });
      if (newest) {
        const [r] = await run<{ old: string | null }>(c, 'select app.map_pack_set_version($1, $2) as old', [cc, newest]);
        if (r?.old) await later(c, m.store.deletePrefix(key(cc, r.old)));
        version = newest;
      }
    }
    if (!version) throw new ApiError(404, 'no_map', 'No map for this country yet.');
    return c.json({ country: cc, version });
  });

  app.get('/maps/:country/:version/:file', async (c) => {
    const m = maps(c);
    const cc = country(c);
    const { version, file } = c.req.param();
    if (!VERSION.test(version) || !FILE.test(file)) throw new ApiError(404, 'not_found', 'No such map file.');
    // only the current version, so nobody can pull old builds into the cache
    const [row] = await run<PackRow>(c, 'select * from app.map_pack_get($1)', [cc]);
    if (row?.version !== version) throw new ApiError(404, 'old_version', 'This map has been updated. Check for the newest version.');
    const k = key(cc, version, file);
    let f = await m.store.get(k);
    if (f) {
      await run(c, 'select app.map_file_touch($1, $2, $3)', [cc, version, file]);
    } else {
      const src = file.endsWith('.zip') ? await archive(c, cc, version, file) : await m.source.download(cc, version, file);
      if (!src) throw new ApiError(404, 'not_found', 'No such map file.');
      await m.store.put(k, src);
      await run(c, 'select app.map_file_add($1, $2, $3, $4)', [cc, version, file, src.size]);
      await later(c, evict(c, cc, version, file));
      f = await m.store.get(k);
      if (!f) throw new Error('map file vanished after copy');
    }
    c.header('cache-control', 'private, max-age=31536000, immutable');
    c.header('content-length', String(f.size));
    c.header('content-type', file.endsWith('.zip') ? 'application/zip' : file.endsWith('.json') ? 'application/json' : 'text/plain');
    return c.body(f.body);
  });

  // An archive is a byte range of a pack file; the manifest says where. Parsed manifests are kept per
  // isolate (a big country's is a few MB, too slow to parse on every miss).
  async function archive(c: Context<Env>, cc: string, version: string, file: string) {
    const m = maps(c);
    const id = `${cc}@${version}`;
    let idx = indexes.get(id);
    if (!idx) {
      const cached = await m.store.get(key(cc, version, 'manifest.json'));
      const src = cached ?? (await m.source.download(cc, version, 'manifest.json'));
      if (!src) return null;
      idx = archiveIndex(await new Response(src.body).text());
      if (indexes.size >= 4) indexes.delete(indexes.keys().next().value!);
      indexes.set(id, idx);
    }
    const at = idx.get(file);
    return at ? m.source.download(cc, version, at.pack, at) : null;
  }

  // drop the least recently served files, any country, to keep R2 under the limit
  async function evict(c: Context<Env>, cc: string, version: string, file: string) {
    const m = maps(c);
    const gone = await run<{ country: string; version: string; file: string }>(c, 'select * from app.map_file_evict($1, $2, $3, $4)', [
      m.limitBytes, cc, version, file,
    ]);
    for (let i = 0; i < gone.length; i += 1000) await m.store.delete(gone.slice(i, i + 1000).map((g) => key(g.country, g.version, g.file)));
  }

  app.notFound((c) => c.json({ error: { code: 'not_found', message: 'Not found.' } }, 404));
  app.onError((err, c) => {
    if (err instanceof ApiError) return c.json({ error: { code: err.code, message: err.message } }, err.status);
    const known = DB_ERRORS[(err as Error).message];
    if (known) return c.json({ error: { code: (err as Error).message, message: known[1] } }, known[0]);
    if ((err as { status?: number }).status === 413) return c.json({ error: { code: 'too_large', message: 'Request too large.' } }, 413);
    console.error(err);
    return c.json({ error: { code: 'server', message: 'Something went wrong on our side.' } }, 500);
  });

  return app;
}
