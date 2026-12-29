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

## Deploy

A merge to `main` puts Zia live: Cloudflare builds it, brings the database up to date and publishes it. The set-up, the settings of each Worker and what to do when something goes wrong are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).
