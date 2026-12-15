#!/usr/bin/env bash
# ============================================================================
# GlobizHR — ROOT DEPLOY SCRIPT (deploy.sh)
#
# One-shot, idempotent deploy from the repository root:
#   preflight checks → install deps (backend + frontend) → prisma db push
#   → seed:all (platform + legal pages + master reference data; NO demo
#   tenant unless DEPLOY_WITH_DEMO=1) → backend build → frontend build
#   → exec hrms-backend/start.sh (the existing boot script, unchanged).
#
# Flags:
#   --skip-build   skip the backend & frontend builds (start.sh still builds
#                  the backend on first boot if dist/ is missing)
#   --seed-only    install, db push and seed, then exit — do not build or boot
#   --help         show this help
#
# Environment:
#   DEPLOY_WITH_DEMO=1   additionally seed the full demo tenant (seed:all
#                        passes --with-demo; default is real-org data only)
#
# Re-runnable: every step is safe to repeat (npm install is incremental,
# prisma db push converges the schema, all seeders are upsert-based).
# Runs entirely on node/npm — bun is NOT required (TS seeds use ts-node).
# ============================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${0}")" && pwd)"
BACKEND_DIR="$ROOT_DIR/hrms-backend"
FRONTEND_DIR="$ROOT_DIR/hrms-frontend"

SKIP_BUILD=false
SEED_ONLY=false
for arg in "$@"; do
  case "$arg" in
    --skip-build) SKIP_BUILD=true ;;
    --seed-only) SEED_ONLY=true ;;
    --help|-h)
      sed -n '2,22p' "$0"
      exit 0
      ;;
    *)
      echo "✗ Unknown flag: $arg (supported: --skip-build, --seed-only, --help)" >&2
      exit 1
      ;;
  esac
done

banner() {
  echo ""
  echo "=============================================="
  echo "  $1"
  echo "=============================================="
}

fail() {
  echo ""
  echo "✗ DEPLOY ABORTED: $1" >&2
  exit 1
}

# ── [1/7] Preflight: node ≥ 20 + npm (bun NOT required) ─────────────────────
banner "[1/7] Preflight checks"

command -v node >/dev/null 2>&1 || fail "node is not installed. Install Node.js 20+ first."
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[ "$NODE_MAJOR" -ge 20 ] || fail "node $(node --version) is too old — GlobizHR needs Node.js ≥ 20."
echo "✓ node $(node --version)"

command -v npm >/dev/null 2>&1 || fail "npm is not available (bundled with Node.js ≥ 20)."
echo "✓ npm $(npm --version) — installs, TypeScript seeds (ts-node) and builds all run on node/npm."

# ── [2/7] Environment file check ────────────────────────────────────────────
banner "[2/7] Environment check (.env)"

if [ ! -f "$BACKEND_DIR/.env" ]; then
  fail "hrms-backend/.env is missing.

Create it with the required variables:
    DATABASE_URL        PostgreSQL connection string, e.g.
                        postgresql://user:password@127.0.0.1:5432/hrms
    JWT_SECRET          ≥ 32 characters (auth token signing)
    ENCRYPTION_KEY      exactly 64 hex chars (32 bytes) for AES-256 PII encryption,
                        e.g. \$(node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\")
    FRONTEND_ORIGIN     frontend URL for CORS, e.g. http://localhost:3000
    FRONTEND_URL        frontend URL used in links/emails, e.g. http://localhost:3000
    RESEND_API_KEY      transactional email key
    PORT                (optional) backend port, default 5000

Then re-run ./deploy.sh"
fi
echo "✓ hrms-backend/.env present"

# Parse DATABASE_URL from .env (last assignment wins, quotes tolerated)
DB_URL="$(node -e "
const fs=require('fs');
let url='';
for (const line of fs.readFileSync('$BACKEND_DIR/.env','utf8').split(/\r?\n/)) {
  const m=line.match(/^\s*(?:export\s+)?DATABASE_URL\s*=\s*(.*)\s*\$/);
  if (m) url=m[1].replace(/^\"(.*)\"\$/,'\$1').replace(/^'(.*)'\$/,'\$1');
}
if (!url) process.exit(1);
console.log(url);
")" || fail "DATABASE_URL is not set inside hrms-backend/.env (see the required-variable list above)."

for var in JWT_SECRET ENCRYPTION_KEY FRONTEND_ORIGIN FRONTEND_URL RESEND_API_KEY; do
  if ! grep -Eq "^\s*(export\s+)?${var}\s*=" "$BACKEND_DIR/.env"; then
    fail "hrms-backend/.env is missing the required variable $var (backend refuses to boot without it)."
  fi
done
echo "✓ required variables present (DATABASE_URL, JWT_SECRET, ENCRYPTION_KEY, FRONTEND_ORIGIN, FRONTEND_URL, RESEND_API_KEY)"

# ── [3/7] PostgreSQL reachability ───────────────────────────────────────────
banner "[3/7] PostgreSQL reachability"

node -e "
const net=require('net');
const u=new URL(process.argv[1]);
const port=Number(u.port||5432);
const host=u.hostname||'127.0.0.1';
const s=net.connect(port,host);
s.setTimeout(4000);
s.on('connect',()=>{console.log('✓ postgres reachable at '+host+':'+port);s.end();process.exit(0)});
s.on('timeout',()=>{console.error('✗ timeout connecting to postgres at '+host+':'+port);process.exit(1)});
s.on('error',(e)=>{console.error('✗ cannot reach postgres at '+host+':'+port+' — '+e.message);process.exit(1)});
" "$DB_URL" || fail "start PostgreSQL and re-run ./deploy.sh (start.sh would wait, but a dead DB cannot be seeded)."

# ── [4/7] Install dependencies (backend + frontend, npm) ────────────────────
banner "[4/7] Install dependencies"

(cd "$BACKEND_DIR" && echo "→ npm install (backend)" && npm install)
(cd "$FRONTEND_DIR" && echo "→ npm install (frontend)" && npm install)
echo "✓ dependencies installed"

# ── [5/7] Prisma client + database schema sync ──────────────────────────────
banner "[5/7] Prisma client + database schema sync"

# Generate the client FIRST: on a fresh clone generated/prisma does not exist
# and the seed scripts import it (node -r ts-node/register scripts/seed-*.ts).
(cd "$BACKEND_DIR" && npx prisma generate)
echo "✓ prisma client generated"

# Same flags as hrms-backend/start.sh uses at boot (--accept-data-loss
# --skip-generate) so deploy and boot never disagree about the schema.
(cd "$BACKEND_DIR" && npx prisma db push --accept-data-loss --skip-generate)
echo "✓ schema synced (prisma db push)"

# ── [6/7] Seeds: platform + legal pages + master reference data ─────────────
banner "[6/7] Seed (seed:all — no demo tenant unless DEPLOY_WITH_DEMO=1)"

if [ "${DEPLOY_WITH_DEMO:-0}" = "1" ]; then
  echo "→ DEPLOY_WITH_DEMO=1 — the full demo tenant will be seeded too."
  (cd "$BACKEND_DIR" && npm run seed:all -- --with-demo)
else
  echo "→ Real-organization data only (platform, legal pages, master reference data)."
  echo "  To include the demo tenant, re-run with: DEPLOY_WITH_DEMO=1 ./deploy.sh --seed-only"
  (cd "$BACKEND_DIR" && npm run seed:all)
fi
echo "✓ seeds complete"

if $SEED_ONLY; then
  banner "seed-only run complete (no build, no boot)"
  exit 0
fi

# ── [7/7] Builds + boot ─────────────────────────────────────────────────────
if $SKIP_BUILD; then
  banner "[7/7] Skipped builds (--skip-build) — booting via start.sh"
else
  banner "[7/7] Build backend & frontend"

  (cd "$BACKEND_DIR" \
    && echo "→ building backend (nest build)" \
    && NODE_OPTIONS=--max-old-space-size=2048 npm run build)
  echo "✓ backend built (hrms-backend/dist)"

  (cd "$FRONTEND_DIR" \
    && echo "→ building frontend (next build)" \
    && NODE_OPTIONS=--max-old-space-size=2048 npm run build)
  echo "✓ frontend built (hrms-frontend/.next)"
fi

banner "Starting GlobizHR (exec hrms-backend/start.sh)"
# start.sh waits for postgres, generates the prisma client if missing,
# syncs the schema and boots the prebuilt dist. Its behavior is not modified.
exec "$BACKEND_DIR/start.sh"
