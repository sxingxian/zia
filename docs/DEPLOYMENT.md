# Deploying Zia

A merge to `main` puts Zia live. Cloudflare (Workers Builds) sees the merge, builds, brings the database up to date and publishes. Nothing is deployed from a computer or from GitHub Actions, which only tests.

| Address | What | Worker | Code |
| --- | --- | --- | --- |
| `zia.midnightpoetry.studio` | Website | `zia-landing` | `apps/landing` |
| `ziaapp.midnightpoetry.studio` | App in the browser, and the API | `zia-app` | `apps/mobile`, `apps/api` |
| `zia.midnightpoetry.studio/admin` | Admin portal | `zia-admin` | `apps/admin` |

The database is the Neon project `zia` (Singapore), database `zia`. The Android app is built by Expo, see section 7.

Everything fits Cloudflare's free plan and uses no cron triggers. Never put a key or a password in this repository, in a pull request or in a chat: it is public.

## 1. Before the first deploy

1. **Two secrets.** Run `openssl rand -hex 32` twice and keep both results in your password manager as `AUTH_PEPPER` and `KEYS_SECRET`. Neither should change later (section 6). If `KEYS_SECRET` is lost, so are the photos of moments and the keys added in the portal.
2. **R2 bucket.** Cloudflare → R2 → create `zia-maps`. The deploy fails without it.
3. **Neon.** Project `zia` → Connect → database `zia`. You need two addresses: the one of `zia_owner` (direct, not pooled) and the one of `zia_api` (pooled).

## 2. The three Workers

Cloudflare → Workers & Pages → Create → connect the GitHub repository `sxingxian/zia`, once for each row. The names must match exactly. Create `zia-app` first and let it deploy once: the other two are connected to it, and their deploys fail without it.

| Worker | Build command | Deploy command |
| --- | --- | --- |
| `zia-app` | `pnpm install --frozen-lockfile && pnpm app:build` | `pnpm app:deploy` |
| `zia-landing` | `pnpm install --frozen-lockfile && pnpm site:build` | `pnpm site:deploy` |
| `zia-admin` | `pnpm install --frozen-lockfile && pnpm admin:build` | `pnpm admin:deploy` |

The same for all three:

- **Root directory:** `/`
- **Production branch:** `main`
- **Preview builds** (builds for other branches): **off**. A branch must never be built with the database address at hand, and the free plan builds one thing at a time.
- Don't use the suggested `npx wrangler deploy`: at the root of this repository there is no Worker to deploy.

**Build watch paths** (Settings → Build), so that a change to one part does not rebuild all three. The free plan has 3,000 build minutes a month for all your apps together.

| Worker | Include |
| --- | --- |
| `zia-app` | `apps/api/*`, `apps/mobile/*`, `apps/trip/*`, `packages/*`, `db/*`, `package.json`, `pnpm-lock.yaml` |
| `zia-landing` | `apps/landing/*`, `packages/*`, `package.json`, `pnpm-lock.yaml` |
| `zia-admin` | `apps/admin/*`, `apps/api/*`, `packages/*`, `package.json`, `pnpm-lock.yaml` |

### Variables and secrets

| Worker | Where | Name | Value |
| --- | --- | --- | --- |
| `zia-app` | Settings → **Build** → variables, as a secret, before the first build | `DATABASE_URL_MIGRATE` | Neon address of `zia_owner` |
| `zia-app` | Settings → **Variables and secrets**, after the first deploy | `DATABASE_URL` | Neon address of `zia_api`, pooled |
| `zia-app` | same | `AUTH_PEPPER` | from section 1 |
| `zia-app` | same | `KEYS_SECRET` | from section 1 |
| `zia-admin` | Settings → **Variables and secrets** | `DATABASE_URL` | Neon address of `zia_admin`, pooled (section 3) |
| `zia-admin` | same | `KEYS_SECRET` | the same value as in `zia-app` |

`DATABASE_URL_MIGRATE` is the owner of the database. It belongs only in the build of `zia-app`, never in a Worker's own secrets. `zia-landing` needs none.

The addresses and their certificates are made by the first deploy, as `midnightpoetry.studio` is in the same Cloudflare account.

## 3. Admin portal

Do this after `zia-app` was deployed once, which creates the role `app_admin`.

1. In Neon's SQL editor, database `zia`: `create role zia_admin login password '...' in role app_admin;` with a long random password. It can only do what the portal's pages do. It cannot read a table with people, places or codes.
2. Cloudflare Zero Trust → Access → add a self-hosted application with `zia.midnightpoetry.studio/admin` and `zia.midnightpoetry.studio/admin/*`. Allow only your own email address and require multi-factor authentication. Until this is there the portal answers everyone with "Only for admins".
3. Create `zia-admin` (section 2) and add its two secrets.

## 4. Keys in the portal

Keys for outside services are not Cloudflare settings. They are added at `zia.midnightpoetry.studio/admin/keys`, which tries each one before it saves it.

- **Resend**: sign-in emails; nobody can sign in without it. Free for 3,000 emails a month. Verify the domain `midnightpoetry.studio` there first.
- **Backblaze B2**: photos of moments. A private bucket, and an application key for that bucket only (read and write).
- **[LTA DataMall](https://datamall.lta.gov.sg)**: bus times in Singapore. **[TfL](https://api-portal.tfl.gov.uk)**: bus times in London. Both free. The page "Bus times" turns places off and on (`packages/shared/src/places.ts`).
- **Zia Plus**: make the subscription `zia_plus` in Play Console with one monthly plan, give a Google Cloud service account the right to view orders and manage subscriptions there, and paste its key. Until then the app says that Zia Plus can't be bought right now.
- **Fingerprint sign-in**: the fingerprint of the Play signing key (Play Console, App integrity). The server makes `/.well-known/assetlinks.json` from it. Until then links open the website, where one can join too.

## 5. Every deploy after that

1. A pull request is tested by GitHub (`.github/workflows/ci.yml`).
2. Merging it to `main` starts the builds. For `zia-app`:
   1. **Build**: every migration and access rule is tried on a throwaway database (`pnpm db:test`), then the app is built. If either fails, nothing live has changed.
   2. **Deploy**: new files in `db/migrations` are applied, each in a transaction, then the new version is published. If a migration fails, the old version stays live. On any branch but `main` this refuses to run.
3. See the result in Cloudflare → the Worker → Deployments, or beside the commit on GitHub.

Worth turning on once, so that nothing untested reaches `main`: GitHub → Settings → Branches → a rule for `main` that requires a pull request and the checks `check` and `lock`.

**Writing a migration:** for a short time the old version runs on the new database. So add first, and take away only in a later release. A change to the portal or the website that needs something new in `zia-app` or the database should be merged after it, as the order of the three builds is not fixed.

## 6. When something goes wrong

- **The build failed:** read the log in Cloudflare → the Worker → Builds. The live version is untouched.
  - `DATABASE_URL_MIGRATE is not set`: add it as a **build** variable, not a Worker secret.
  - `was changed after it was applied`: put the old file back and write a new migration.
  - R2 bucket not found: create `zia-maps`.
  - `zia-landing` or `zia-admin` can't find `zia-app`: deploy `zia-app` first, then retry.
- **The new version is bad:** Cloudflare → the Worker → Deployments → an earlier version → Rollback. This does not undo the database, and it cannot go back past a deploy that added a kind of room (`migrations` in `apps/api/wrangler.jsonc`). Then revert the pull request, or the next merge brings the fault back.
- **Data was damaged:** Neon → Restore. On the present plan it goes back 6 hours, so act at once.
- **A key leaked:** make a new one at its service and replace it in the portal. For a database password, reset the role in Neon and replace the address here. Change `AUTH_PEPPER` only if it leaked: sign-in codes, invitations, trip links and the passes of closed phones made with the old one stop working, and purchases of Zia Plus are tied to it too. Change `KEYS_SECRET` only if it leaked: the portal's keys and the photos of moments are lost with the old one.

## 7. The Android app

Expo builds it from `main` (`apps/mobile/eas.json`): `preview` is the test app, `production` the file for Google Play. A deploy of the server does not update phones, so the API must keep working for the app that people already have.

## 8. Check after the first deploy

- [ ] The website and the app both open.
- [ ] `/admin` in a private window: Cloudflare asks who you are first.
- [ ] Sign in to the app with your own email: a code arrives.
- [ ] Join from a second phone and see each other on the map.
- [ ] Close Zia on one phone and send a practice alert from the other: it rings.
- [ ] `https://securityheaders.com` for both addresses.
