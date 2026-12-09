#!/usr/bin/env bash
# GlobizHR — seed orchestration (hrms-backend/scripts/seed-all.sh)
#
# One entrypoint that runs every seeder in order, using plain node/npm
# (ts-node is already a devDependency — bun is NOT required):
#
#   default      platform data (SystemConfig, SUPER_ADMIN, platform staff,
#                plans + entitlement matrix, coupons, feature flags — via
#                `node scripts/seed.js --platform-only`), then legal pages,
#                then master reference data for every real organization.
#                NO demo tenant.
#
#   --with-demo  additionally seeds the full demo tenant:
#                `node scripts/seed.js --with-demo` (platform + demo company)
#                followed by prisma/master-seed.ts (complete demo data:
#                employees, attendance, payroll, leaves, recruitment...).
#
# Passthrough:  npm run seed:all -- --with-demo
#
# TypeScript seeds run as:
#   TS_NODE_TRANSPILE_ONLY=true node -r ts-node/register <file>
set -euo pipefail
cd "$(dirname "$0")/.."

# Run a TypeScript file with node + ts-node (transpile-only: no slow
# type-checking; the sources are already tsc-clean).
run_ts() {
  TS_NODE_TRANSPILE_ONLY=true node -r ts-node/register "$1"
}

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

if ! node -e "require('ts-node/register')" >/dev/null 2>&1; then
  echo "✗ ts-node is not installed — run 'npm install' in hrms-backend first." >&2
  exit 1
fi

echo ""
echo "=============================================="
echo "  GlobizHR seed:all (node + ts-node, no bun)"
echo "=============================================="

if $WITH_DEMO; then
  echo ""
  echo "── [1/4] Platform seed + demo company (scripts/seed.js --with-demo) ──"
  node scripts/seed.js --with-demo
  echo ""
  echo "── [2/4] Demo tenant master seed (prisma/master-seed.ts) ──"
  run_ts prisma/master-seed.ts
else
  echo ""
  echo "── [1/4] Platform seed only, no demo tenant (scripts/seed.js --platform-only) ──"
  node scripts/seed.js --platform-only
fi

echo ""
echo "── [3/4] Legal pages seed (scripts/seed-legal.ts) ──"
run_ts scripts/seed-legal.ts

echo ""
echo "── [4/4] Master reference data seed (scripts/seed-master.ts) ──"
run_ts scripts/seed-master.ts

echo ""
echo "=============================================="
echo "  seed:all complete"
echo "=============================================="
