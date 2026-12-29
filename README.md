# Zia

A private family app: spaces, chat, shared calendar, live map, photos on the map, handwritten notes and SOS.

| Part | Where | Code |
| --- | --- | --- |
| Landing page | zia.midnightpoetry.studio | `apps/landing` (Astro, static files; a small Worker for the privacy policy and the terms) |
| App (web) + API | ziaapp.midnightpoetry.studio | `apps/mobile` (Expo web export) served by `apps/api` (Hono Worker, `/api/v1`) |
| Admin portal | zia.midnightpoetry.studio/admin | `apps/admin` (Hono Worker behind Cloudflare Access) |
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
- A shared trip (Home Safe link) is a page anyone with the link can open (`apps/trip`, served by `apps/api`). The secret, a random 128-bit id with the server's own mark on it, stands after `#`, so it is in no log and no chat preview; the server keeps only its hash. It holds one latest place, which ends by itself, and the phone hides the area around home. Children cannot make one.
- An event is a space that closes by itself. Its code is made anew from a secret, never stored; whoever joins sees nothing of anyone's families; an SOS is not sent to it.
- Sessions: random 256-bit token, stored as SHA-256. Web uses a `__Host-` cookie (HttpOnly, Secure, SameSite=Strict) plus a required `x-zia-csrf` header on writes. Phones keep a bearer token in the Keychain / Keystore.
- The API connects as `zia_api`, a member of `app_user`: Postgres row-level security keeps families apart even if a query is wrong. Sign-in tables are not readable by it at all.
- Admins see counts, names of spaces and what a family reported, never a place, a chat, a note or a photo. A report can be closed, removed from the family's room, or end in a closed account; each is in the audit log. Reports go after 90 days.
- Keys for outside services are added in the admin portal, tested, encrypted (AES-256-GCM) and stored in Postgres. Only the two Workers hold the secret that opens them, nobody can read a key back, and every change is in the audit log.
- The privacy policy and the terms are edited in the portal, checked, and published from a chosen day. A published version cannot be changed or removed there. The website shows them with everything but a few tags of our own as text.
- Audit log is hash-chained and append-only.
- Strict Content-Security-Policy on both sites, no inline scripts, fonts self-hosted.

## Cloudflare setup (one time)

**Worker `zia-app`** (Workers Builds, root `/`, connected to this repo):

- Build command: `pnpm install --frozen-lockfile && pnpm db:migrate && pnpm --filter @zia/mobile build`
- Deploy command: `cd apps/api && npx wrangler deploy --env=""`
- Build variable (secret): `DATABASE_URL_MIGRATE` = Neon owner connection string. Migrations only run when the branch is `main`.
- Worker secrets (Settings → Variables and secrets): `DATABASE_URL` (the `zia_api` connection string from the Neon console, pooled host), `AUTH_PEPPER` (`openssl rand -hex 32`), and `KEYS_SECRET` (another `openssl rand -hex 32`).

**Worker `zia-landing`** (deploy it after `zia-app`, which it asks for the published texts): build `pnpm install --frozen-lockfile && pnpm --filter @zia/landing build`, deploy `cd apps/landing && npx wrangler deploy`.

**Worker `zia-admin`** (deploy it after `zia-app`, which runs the migrations and holds the families' live rooms that it reaches into):

1. In Neon's SQL editor, make its login: `create role zia_admin login password '...' in role app_admin;` with a long random password. It can only do what the portal's pages do: keys, bus switches, counts and names of spaces, and reports. It cannot read a table with people, places or codes.
2. In Cloudflare Zero Trust, under Access controls, add a self-hosted application with the two addresses `zia.midnightpoetry.studio/admin` and `zia.midnightpoetry.studio/admin/*`, a policy that allows only your own email address, and multi-factor authentication required. Until this is there, the portal answers everyone with "Only for admins".
3. Build `pnpm install --frozen-lockfile`, deploy `cd apps/admin && npx wrangler deploy --env=""`.
4. Worker secrets: `DATABASE_URL` (the `zia_admin` connection string, pooled host) and `KEYS_SECRET` (the same value as in `zia-app`). If this secret is lost or changed, add the keys again. The photos of moments are locked with it too: if it is lost, so are they, so keep a copy in a safe place.
5. Photos of moments: a private Backblaze B2 bucket, and an application key for that bucket only (read and write), added in the portal under Keys.
6. Open the portal and add the keys for Resend (needed for sign-in) and [LTA DataMall](https://datamall.lta.gov.sg) (bus times in Singapore). London’s bus times need a free key from [TfL](https://api-portal.tfl.gov.uk). Its page “Bus times” turns them off and on for a country, a state or a city; the places are in `packages/shared/src/places.ts`.
7. For Zia Plus: make the subscription `zia_plus` in Google Play Console with one monthly plan, give a Google Cloud service account the right to view orders and manage subscriptions there, and paste its key on the portal's Keys page. Until then the app says that Zia Plus can’t be bought right now.

For links to open in the Android app instead of the browser, and for fingerprint sign-in, put the fingerprint of the Play signing key (Play Console, App integrity) on the portal's Keys page. The server makes `/.well-known/assetlinks.json` from it. Until then links open the website, where one can join too.

Email is sent with Resend (free tier: 3,000 emails a month). Verify the `midnightpoetry.studio` domain in Resend first.
