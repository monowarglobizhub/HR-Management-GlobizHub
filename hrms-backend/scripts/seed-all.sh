#!/usr/bin/env bash
# GlobizHR — seed orchestration (hrms-backend/scripts/seed-all.sh)
#
# One entrypoint that runs every seeder in order:
#
#   default      platform data (SystemConfig, SUPER_ADMIN, platform staff,
#                plans + entitlement matrix, coupons, feature flags — via
#                `node scripts/seed.js --platform-only`), then legal pages,
#                then master reference data for every real organization.
#                NO demo tenant.
#
#   --with-demo  additionally seeds the full demo tenant:
#                `node scripts/seed.js --with-demo` (platform + demo company)
#                followed by `bun prisma/master-seed.ts` (complete demo data:
#                employees, attendance, payroll, leaves, recruitment...).
#
# Passthrough:  npm run seed:all -- --with-demo
#
# The TypeScript seeds run with bun, the same runner prisma/master-seed.ts
# uses today ("Run: bun prisma/master-seed.ts" — see its header).
set -euo pipefail
cd "$(dirname "$0")/.."

WITH_DEMO=false
for arg in "$@"; do
  case "$arg" in
    --with-demo) WITH_DEMO=true ;;
    *)
      echo "Unknown flag: $arg (supported: --with-demo)" >&2
      exit 1
      ;;
  esac
done

if ! command -v bun >/dev/null 2>&1; then
  echo "✗ bun is required to run the TypeScript seeds (scripts/seed-legal.ts, scripts/seed-master.ts)." >&2
  echo "  Install it from https://bun.sh and re-run." >&2
  exit 1
fi

echo ""
echo "=============================================="
echo "  GlobizHR seed:all"
echo "=============================================="

if $WITH_DEMO; then
  echo ""
  echo "── [1/4] Platform seed + demo company (scripts/seed.js --with-demo) ──"
  node scripts/seed.js --with-demo
  echo ""
  echo "── [2/4] Demo tenant master seed (prisma/master-seed.ts) ──"
  bun prisma/master-seed.ts
else
  echo ""
  echo "── [1/4] Platform seed only, no demo tenant (scripts/seed.js --platform-only) ──"
  node scripts/seed.js --platform-only
fi

echo ""
echo "── [3/4] Legal pages seed (scripts/seed-legal.ts) ──"
bun scripts/seed-legal.ts

echo ""
echo "── [4/4] Master reference data seed (scripts/seed-master.ts) ──"
bun scripts/seed-master.ts

echo ""
echo "=============================================="
echo "  seed:all complete"
echo "=============================================="
