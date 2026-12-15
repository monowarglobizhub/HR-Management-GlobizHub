# GlobizHR v3.19.2 — Patch Release

Guided Setup is now a **collapsible banner, collapsed by default** —
the checklist no longer sits expanded inside the page header
(report: "now it is looking very odd").

## Change
- Removed the Guided Setup card from the header entirely. The hero is a
  clean full-width title block.
- In its place: a slim one-line banner — icon, "Guided Setup — get PF &
  ESIC filing-ready", "N of 5 steps done · tap to show/hide the
  checklist", progress pips (green = step done), chevron.
- **Collapsed by default**; clicking the bar smoothly expands the full
  5-step checklist (each step still expands only its own instructions,
  one open at a time, with its "Open …" action button).
- Expanded/collapsed choice is remembered in localStorage.
- As a full-width list the step rows now read on one line with actions
  right-aligned — better than the previous squeezed side-card.

## Verified
- `bunx tsc --noEmit` 0 errors · `next build` exit 0.
- Browser-checked (mock API): page loads with the banner collapsed
  (aria-expanded=false), click expands (step 1 visible), click collapses
  again; 375px mobile has no horizontal overflow (scrollWidth = 375).
- Screenshots of both states shipped with the release notes.

No backend changes; both packages bumped to `3.19.2`.
