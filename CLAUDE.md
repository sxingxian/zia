# Zia: rules for agents

- **Never edit, modify or delete the Zyra repository (sxingxian/zyra).** It is read-only reference. All Zia work happens here.
- Security comes first. Never commit secrets (.env, .dev.vars, connection strings, keys). Secrets live in Cloudflare (Worker secrets and Workers Builds variables).
- Database: every API query runs through `Db.run(userId, ...)` as role `app_user`, so row-level security applies. Never connect the API with the owner role. Writes that need checks go in SECURITY DEFINER functions in a migration.
- Migrations: add a new `db/migrations/NNNN_name.sql`. Never edit an applied file (migrate.mjs refuses). Workers Builds runs them on `main` only.
- Codes and tokens are stored only as hashes (HMAC with AUTH_PEPPER for short codes, SHA-256 for session tokens).
- Location: on by default with consent at join; adults may pause up to 8 hours (visible, auto-resumes); guardians can lock pause for children; SOS always shares.
- SOS (`apps/api/src/sos.ts`): one press held for a second; lives only in the family's live room, so it works without the database; it beats a pause and puts it back afterwards; the place never goes into a notification; phone addresses never leave the server. Never promise that an alert always arrives.
- Deleting an account (`app.delete_me`, 0007) removes everything about a person at once. Every new table that names a person needs `on delete cascade` or a line in that function; `db/test/delete.test.ts` finds what was forgotten. New features also say on the delete screen and the website what goes.
- Sharing while Zia is closed is off unless a build sets `EXPO_PUBLIC_BACKGROUND=1`; never set it for store builds before Google and Apple approve. A closed phone sends with a sharing pass (`POST /here`), which can only report its owner's own place and current bus ride to one family and never touches the database. Noticing bus rides then (`bus/pocket.ts`) is a choice that starts off; nothing is shared without a question or a notice.
- Brand: the Zia logo and app icon are three stacked stones (a trail cairn: teal, mint, amber) rendered in Blender (`brand/blender/marks.py cairn`); the frosted teal glass beacon (`marks.py beacon`) is only the map marker. Masters live in `brand/renders/`; rebuild every icon with `python3 brand/build_icons.py`, never hand-edit icon files. The app icon sits on frosted glass (white in light mode, night in dark mode); the in-app logo and landing logo have no background.
- Design: Homelight tokens in `packages/shared/src/tokens.ts`, Plus Jakarta Sans, light and dark. Avatars are animal pals, hobby stickers or a photo, never drawn human faces.
- Keep changes small; run `pnpm typecheck && pnpm db:test && pnpm test` before a PR.
