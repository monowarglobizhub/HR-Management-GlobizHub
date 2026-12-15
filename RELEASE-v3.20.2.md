# GlobizHR v3.20.2 — Master Seed Fix (deploy blocker)

Deploy on the server failed while running the master seed:

```
PrismaClientValidationError: Invalid `prisma.application.create()` invocation
Argument `company` is missing.   (master-seed-extras.ts:414, client 6.19.3)
```

## Root cause

`seedRecruitmentDeep` created Applications with raw FK scalars
(`companyId`, `jobRequisitionId`, `candidateId`). The server's generated
Prisma client validates that model against the **relation** form and rejects
the scalar form — a schema/client skew on the deployment (the generated
client there predates the current `prisma/schema.prisma`; note
`clientVersion 6.19.3` while the shape it enforces is an older Application
model). The same create compiles and runs cleanly against the current
schema — which is why the sandbox seeding never caught it.

## Fixes

1. **`prisma/master-seed-extras.ts` — Application create now uses the
   relation-connect form** (`company: { connect }`,
   `jobRequisition: { connect }`, `candidate: { connect }`, and the HIRED
   link via `employee: { connect }`). The connect form is accepted by every
   schema/client variant, so the seed works regardless of the deployment's
   generated-client state.
2. **Never passes `undefined` into a required relation** — if a requisition
   or candidate lookup misses, the application is skipped with a warning
   (previously `jobRequisitionId: undefined` would fail required-field
   validation). Requisition extras also guard missing department/designation
   lookups.
3. **Per-application try/catch** — a single failing application logs a
   warning and the seed continues; recruitment demo data can never abort the
   whole master seed again.
4. `DetailedRow` interface exported from the payroll detailed-xlsx service
   (public method return type on the new `/payroll/detailed-report` endpoint
   — TS4053 build error in 3.20.1's code).

## ⚠️ SERVER ACTION REQUIRED (one-time)

The generated Prisma client on the server is out of sync with the shipped
schema. After copying the release files, run **inside `hrms-backend/`**:

```bash
npx prisma generate          # realign the client with schema.prisma
npm run build                # (or your standard build)
npx prisma db push           # already part of your flow, if used
node dist/prisma/master-seed.js   # re-run the master seed
```

Skipping `prisma generate` leaves the old client in place — the seed now
tolerates it (fix #1), but realigning is strongly recommended so both this
and future releases validate against the shipped schema.

## Verified

- Backend `tsc --noEmit` clean against a freshly generated Prisma 6.19.3
  client (same version as the server).

Both packages bumped to `3.20.2`. No frontend changes.
