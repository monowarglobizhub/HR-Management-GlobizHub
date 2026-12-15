# GlobizHR v3.9.10 — Release Notes (Hotfix: Missing Icons + Settings Tab Overlap)

Bugfix batch on top of v3.9.9. Frontend `next build` exit 0; loans, assets and
settings smoke-tested 200 on the production build.

## 1. Runtime error "Building2 is not defined" — fixed (loans & assets)

Both `workspace/loans/page.tsx` (branch badge on the loan table, v3.9.8) and
`workspace/assets/page.tsx` (branch header in asset cards, v3.9.8) rendered
`<Building2 />` without importing it from `lucide-react`, causing a client-side
`ReferenceError` on those pages. `Building2` is now in both lucide import
blocks.

Why the build didn't catch it: `next.config` sets
`typescript.ignoreBuildErrors: true`, so missing imports reach runtime. A
full-tree sweep for identifiers used in JSX but never imported (any module)
was run after the fix — **zero** missing lucide imports remain anywhere in the
app. (Recommendation: consider turning `ignoreBuildErrors` off once the
pre-existing TS noise is cleaned up, so this class of bug fails the build
instead of the page.)

## 2. Settings tab bar — icons painting over labels — fixed

Screenshot issue: on desktop, the "Branding"/"Organization" tab labels were
overlapped by the neighboring tabs' icons.

Root cause: the tabs row switched to `lg:grid lg:grid-cols-11` with
`whitespace-nowrap`. Fixed-width columns (container / 11 ≈ 100px) were
narrower than nowrap labels like "Organization" (~150px), so each tab's
content spilled into the next cell, and the next cell's icon painted on top.
The 11-column layout also mis-sized whenever the conditional Email / Data
Import tabs were hidden (10 items).

Fix: replaced the fixed grid with a flex row that **wraps**
(`flex flex-wrap`, per-tab `whitespace-nowrap`). Every tab stays fully
visible at any viewport width — no overlap, no truncated labels, no hidden
tabs; extra tabs wrap to a second row inside the same rounded card.

## 3. Version

Both packages bumped to `3.9.10`. No backend, schema or API changes in this
release — deploy the frontend build only.
