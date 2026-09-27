# 006 — Replace the two weak hand-written easeOut curves

- **Status**: TODO
- **Commit**: bad32c6
- **Severity**: MEDIUM
- **Category**: Easing & duration
- **Estimated scope**: 2 files, 2 lines

## Problem

Two places hand-write `ease: 'easeOut'` as a string. In Motion that name resolves to a
weak curve, verified in the installed bundle:

```
node_modules/motion/dist/motion.js
  B = T(0, 0, .58, 1)
  F = { ...easeOut: B ... }
```

So `'easeOut'` is `cubic-bezier(0, 0, 0.58, 1)`. Measured against the catalog's
`--ease-out: cubic-bezier(0.23, 1, 0.32, 1)`:

| t | `'easeOut'` = `.0,0,.58,1` | catalog `.23,1,.32,1` |
| --- | --- | --- |
| 10% | 0.161 | **0.398** |
| 33% | 0.484 | **0.874** |
| 50% | 0.685 | **0.966** |

At 10% of its time the string curve has covered 16% of its distance; the catalog curve has
covered 40%. On an entrance that reads as hesitant — the element starts moving before it
has committed.

The two sites:

- `components/workspace-shell.tsx:64` — `const CHROME_FADE: Transition = { duration: 0.22, ease: 'easeOut' }`
  applied to five chrome elements at `:158`, `:160`, `:176`, `:204`, `:214`
- `components/auto-schedule-publication.tsx:790` — `transition={{ duration: 0.2, ease: 'easeOut' }}`
  on the save pill

**The durations are correct and must not change.** 220ms and 200ms are both inside the
catalog's 200–500ms modal/drawer band and near the 150–250ms dropdown band. Only the
curve is wrong.

**What is already settled and must not be re-litigated:** the comment at
`components/workspace-shell.tsx:60-63` documents that the chrome fades *faster* than the
morph spring on purpose. That is a timing decision and this plan does not touch it. The
comment says nothing about the curve, so the curve is genuinely open.

## Target

Use the catalog's strong ease-out. Plan 001 introduces the shared constant
`EASE_OUT = [0.23, 1, 0.32, 1]` exported from `components/motion-provider.tsx`. Both sites
import it rather than re-typing the numbers, so there is exactly one definition.

```ts
// target — components/workspace-shell.tsx
import { EASE_OUT } from '@/components/motion-provider'

const CHROME_FADE: Transition = { duration: 0.22, ease: EASE_OUT }
```

```tsx
// target — components/auto-schedule-publication.tsx:790
transition={{ duration: 0.2, ease: EASE_OUT }}
```

Motion accepts a four-number array as a cubic-bezier easing, so no string parsing is
involved.

## Repo conventions to follow

- **Plan 001 must land first.** It creates `components/motion-provider.tsx` and exports
  `EASE_OUT`. If that plan is not yet done, do not duplicate the literal here — land 001
  first. This is a hard dependency, recorded in `plans/README.md`.
- **The repo's precedent for sharing a Motion constant** is `lib/strip-reorder.ts:1-11`,
  which exports `STRIP_SPRING` with a comment explaining that both strips import it so
  their feel stays identical. Follow that comment style if you extend it.
- **Named exports, kebab-case** — `components/motion-provider.tsx` matches
  `lib/strip-reorder.ts`'s consumers and the repo's file naming rule.
- `auto-schedule-publication.tsx` already imports a `Transition` type? **Check first** — if
  it does not, the `EASE_OUT` import is all that is needed here; the transition object is
  inline.

## Steps

1. **Confirm plan 001 is complete** and `EASE_OUT` is exported from
   `components/motion-provider.tsx`. If not, stop and report the dependency.

2. **`components/workspace-shell.tsx`** — add
   `import { EASE_OUT } from '@/components/motion-provider'` to the imports, and change
   line 64 to use it.

3. **`components/auto-schedule-publication.tsx`** — add the same import, and change line
   790 to use it.

4. **Update the comment at `components/workspace-shell.tsx:60-63`** to note that the curve
   is the shared catalog ease-out and that the *timing* decision (faster than the morph
   spring) is separate and unchanged. The existing comment covers timing only; make the
   distinction explicit so the next reader does not undo one while editing the other.

5. **Do NOT change either duration.** 0.22 and 0.2 stay.

## Boundaries

- Do NOT change the durations. Only the easing curve.
- Do NOT change the morph springs (`MORPH_TRANSITION` in `workspace-morph.tsx:34` and
  `product-carousel-morph.tsx:21`). They pass explicit transitions and are unaffected.
- Do NOT change the comment's existing reasoning about timing relative to the morph — that
  decision stands.
- Do NOT add the constant anywhere else in this plan. If another file needs it later, it
  imports the same one.
- If either file does not match the structure above, STOP and report.

## Verification

- **Mechanical**:
  - `pnpm tsc --noEmit` → no new errors. The four-number array must typecheck as
    `Transition['ease']`; if it does not, `EASE_OUT` needs an explicit type annotation in
    `components/motion-provider.tsx` (plan 001 already types it).
  - `pnpm lint` → no new warnings.
  - `pnpm test` → same pass count. **Do not run while `pnpm dev` is running.**

- **Feel check**:
  - Open the Workspace and open a card. The chrome (scrim, side panes, header) fades in
    and should feel like it **arrives** rather than eases in over its first third. The
    timing relative to the morph must be unchanged — the chrome still finishes before the
    card settles.
  - Focus a caption or comment field in the Auto Schedule board. The save pill swells into
    its reserved slot. It should now feel immediate on press.
  - DevTools → Animations panel, playback 10%, on the chrome fade. It should already be
    roughly 40% across, not ~16%.
  - **Confirm nothing got slower.** If the chrome fade now feels like it finishes too
    abruptly, the curve is doing its job — ease-out decelerates into the end, which is
    correct. Report if it reads as abrupt rather than responsive.

- **Done when**:
  - Neither site hard-codes an easing curve; both import `EASE_OUT`.
  - Durations are unchanged at 0.22 and 0.2.
  - `grep -rn "ease: 'easeOut'" components` returns nothing.
  - No new type or lint failures.
