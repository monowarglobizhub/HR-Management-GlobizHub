# GlobizHR v3.19.1 — Patch Release

Statutory Compliance page layout fix (verified with real browser
screenshots at 1440×900 and 375×812).

## What was wrong
The page header grid was bottom-aligned (`items-end`): the Guided Setup
card — which grows when a step expands — stretched to fill the right
column and pulled the hero title down into dead space, the month/year
period pill floated orphaned at the bottom-right, and the tab bar ended
up detached at the viewport edge.

## The fix
- Header grid is now top-aligned (`items-start`) — the hero stays
  anchored at the top; hero title reduced to a balanced size.
- Guided Setup card width capped (`max-w-640px`) so it never dominates.
- The period selector (Month / Year) moved out of the hero into the
  establishment toolbar — it now sits next to "Establishment: [select]
  + New" where it functionally belongs, with full-width month text.
- Mobile (375px): hero stacks above the card, no horizontal overflow
  (scrollWidth exactly 375).

Verification: `bunx tsc --noEmit` 0 errors · `next build` exit 0 ·
live browser check against the page (wide + mobile screenshots).

No backend changes; both packages bumped to `3.19.1`.
