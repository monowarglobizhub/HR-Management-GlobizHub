# GlobizHR v3.19.3 — Patch Release

**Everything now runs on node/npm — bun is NOT required.**
Also fixes the real "master seed not working" root cause on fresh
servers.

## 1. Why bun was needed (and is no longer)
The v3.19 deploy/seed wiring used `bun install`, `bun scripts/*.ts` and
`bunx` fallbacks — the CEO's servers run plain node. Now:
- `deploy.sh` uses only `npm install` / `npx` — preflight requires
  Node.js ≥ 20 + npm, never bun.
- TypeScript seeders (`seed-legal.ts`, `seed-master.ts`,
  `prisma/master-seed.ts`) run via **ts-node** (already a
  devDependency):
  `TS_NODE_TRANSPILE_ONLY=true node -r ts-node/register <file>`
  → `npm run seed:legal`, `npm run seed:master`, `npm run seed:all`
  (with `-- --with-demo` for the demo tenant) all work on node.
- `start.sh` dropped its `bunx` fallbacks (npx only).
- `package-lock.json` for backend + frontend now ships in the archive
  so `npm install` is reproducible.

## 2. The actual seeding failure on fresh servers
`deploy.sh` ran `prisma db push --skip-generate` and then the seeds —
but on a fresh unzip the generated Prisma client
(`hrms-backend/generated/prisma`) does not exist yet, so every seed
died with `Cannot find module '../generated/prisma/client'`.
`deploy.sh` now runs **`npx prisma generate` before db push and the
seeds** (start.sh keeps its boot-time generate as a fallback).

## 3. Verified in this sandbox
- `bash -n` clean on `deploy.sh` and `seed-all.sh`.
- `npx prisma generate` → client generated; then
  `npm run seed:legal` and `npm run seed:master` executed under plain
  node and progressed to the expected, cleanly-reported
  "DATABASE_URL missing" step (no Postgres in the sandbox, so a full
  live seed still needs the real server run).
- `npm run seed:all` correctly chains seed.js → TS seeds (its first
  step fails at the same clean DB check here, by design without a DB).
- Grep confirms no bun usage remains in deploy.sh, seed-all.sh,
  start.sh, package.json scripts or seed sources (comments updated to
  node/npm usage).

No app code changed; both packages bumped to `3.19.3`.
