# Zia

A private family app: spaces, chat, shared calendar, live map, photos on the map, handwritten notes and SOS.

| Part | Where | Code |
| --- | --- | --- |
| Landing page | zia.midnightpoetry.studio | `apps/landing` (Astro, static assets Worker) |
| App (web) + API | ziaapp.midnightpoetry.studio | `apps/mobile` (Expo web export) served by `apps/api` (Hono Worker, `/api/v1`) |
| Phone apps | App Store / Play | `apps/mobile` (Expo, built with EAS) |
| Database | Neon Postgres (Singapore) | `db/migrations` |
| Shared | | `packages/shared` (zod schemas, design tokens) |

## Develop

```sh
corepack enable && pnpm install
pnpm db:test        # schema + row-level security tests on PGlite (no network)
pnpm test           # API tests
pnpm typecheck
pnpm --filter @zia/mobile web       # app in the browser
pnpm --filter @zia/landing dev      # landing page
```

For the API locally, copy `apps/api/.dev.vars.example` to `apps/api/.dev.vars`, point it at a Neon **development branch**, then `pnpm --filter @zia/api dev` (sign-in codes are printed in the terminal).

## Security model

- Sign-in by 6-digit email code (passkeys come later). Codes are stored as HMAC-SHA256 with a secret pepper, expire in 10 minutes, lock after 5 wrong tries and are rate limited per email and per IP.
- Sessions: random 256-bit token, stored as SHA-256. Web uses a `__Host-` cookie (HttpOnly, Secure, SameSite=Strict) plus a required `x-zia-csrf` header on writes. Phones keep a bearer token in the Keychain / Keystore.
- The API connects as `zia_api`, a member of `app_user`: Postgres row-level security keeps families apart even if a query is wrong. Sign-in tables are not readable by it at all.
- Audit log is hash-chained and append-only.
- Strict Content-Security-Policy on both sites, no inline scripts, fonts self-hosted.

## Cloudflare setup (one time)

**Worker `zia-app`** (Workers Builds, root `/`, connected to this repo):

- Build command: `pnpm install --frozen-lockfile && pnpm db:migrate && pnpm --filter @zia/mobile build`
- Deploy command: `cd apps/api && npx wrangler deploy --env=""`
- Build variable (secret): `DATABASE_URL_MIGRATE` = Neon owner connection string. Migrations only run when the branch is `main`.
- Worker secrets (Settings → Variables and secrets): `DATABASE_URL` (the `zia_api` connection string from the Neon console, pooled host), `AUTH_PEPPER` (`openssl rand -hex 32`), `RESEND_API_KEY`, and `LTA_ACCOUNT_KEY` for Singapore bus times (free, from [LTA DataMall](https://datamall.lta.gov.sg); without it bus times stay off).

**Worker `zia-landing`**: build `pnpm install --frozen-lockfile && pnpm --filter @zia/landing build`, deploy `cd apps/landing && npx wrangler deploy`.

Email is sent with Resend (free tier: 3,000 emails a month). Verify the `midnightpoetry.studio` domain in Resend first.
