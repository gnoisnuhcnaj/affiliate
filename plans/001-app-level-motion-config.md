# 001 — Add an app-level MotionConfig with the catalog easing and reduced-motion policy

- **Status**: TODO
- **Commit**: bad32c6
- **Severity**: HIGH
- **Category**: Cohesion & tokens / Accessibility
- **Estimated scope**: 2 new files, ~40 lines

## Problem

There is no app-level `MotionConfig`. The only two in the repo are scoped to a single
dialog subtree (`components/core/morphing-dialog.tsx:199` and `:212`). Every `motion.*`
element outside that subtree falls through to Motion's built-in `getDefaultTransition`
(`node_modules/motion/dist/motion.js`):

- non-transform values (`opacity`, `filter` — which is *everything* the grids animate) →
  `cubic-bezier(0.25, 0.1, 0.35, 1)` at `duration: 0.3`
- `x`/`y`/`scale` shorthands → spring `{ stiffness: 550, damping: 30 }`

Verified in the installed bundle:

```
node_modules/motion/dist/motion.js
  zn = { type: "keyframes", ease: [.25,.1,.35,1], duration: .3 }
  e[1] ? 2*Math.sqrt(550) : 30   // spring 550 / damping 30
```

That default curve is measurably sluggish on an entrance. Progress at a given fraction of
elapsed time:

| t | Motion default `.25,.1,.35,1` | catalog `--ease-out` `.23,1,.32,1` |
| --- | --- | --- |
| 10% | 0.087 | **0.398** |
| 33% | 0.502 | **0.874** |
| 50% | 0.754 | **0.966** |

The default reaches only 8.7% of its distance in the first tenth of its time. Every grid
card entrance in this app starts visibly sluggish, then crawls. The catalog's rule is
explicit: *Entering or exiting → `ease-out` (starts fast, feels responsive)* and
*built-in CSS easings are too weak for deliberate motion*.

The same gap causes finding #3 in the audit: `MotionConfigContext` defaults to
`reducedMotion: "never"`, and neither existing `MotionConfig` passes one, so all 13 motion
files animate at full amplitude for users who have asked the OS to stop them. The repo
already handles this once, by hand, for scroll only
(`components/auto-schedule-publication.tsx:1166-1169`):

```ts
function scrollBehavior(): ScrollBehavior {
  if (typeof window === 'undefined') return 'auto'
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
}
```

That proves the concern is understood; it just is not centralised.

### Who inherits the default today

Every one of these has no `transition` prop of its own and is outside the morph dialog:

- `components/core/in-view.tsx:31` — the `motion.div` every grid entrance is built on
- `components/gallery-grid.tsx:277-283` and `components/product-gallery.tsx:113-119` (grids)
- `components/content-album-view.tsx:75-82` (album view)
- `components/workspace-list.tsx:166` (the Workspace row list)
- `components/auto-schedule-publication.tsx:785` has its own `transition` and is unaffected
  by the default, but IS affected by `reducedMotion`.

## Target

A single client component that wraps the authenticated dashboard tree, setting:

1. A default `transition` using the catalog's strong ease-out curves as named constants.
2. `reducedMotion="user"` so the OS preference is honoured app-wide.

```tsx
// target — components/motion-provider.tsx
'use client'

import { MotionConfig } from 'motion/react'
import type { Transition } from 'motion/react'

/**
 * App-level motion defaults.
 *
 * Without this, every `motion.*` outside the morph dialog falls back to Motion's
 * built-in `cubic-bezier(.25,.1,.35,1)` @300ms, which covers only 8.7% of its
 * distance in the first 10% of its time — every entrance reads as sluggish. The
 * curves below are the app's shared tokens; components that need a different
 * feel (the morph springs, the border comet's linear loop) still pass their own
 * `transition` and override this entirely.
 */

/** Entrance/exit: starts fast, feels responsive. */
export const EASE_OUT: Transition['ease'] = [0.23, 1, 0.32, 1]

/** On-screen movement that starts and ends at rest. */
export const EASE_IN_OUT: Transition['ease'] = [0.77, 0, 0.175, 1]

/** iOS-like curve for drawers and sheets. */
export const EASE_DRAWER: Transition['ease'] = [0.32, 0.72, 0, 1]

const DEFAULT_TRANSITION: Transition = {
  duration: 0.3,
  ease: EASE_OUT,
}

export function MotionProvider({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user" transition={DEFAULT_TRANSITION}>
      {children}
    </MotionConfig>
  )
}
```

And in the dashboard layout:

```tsx
// target — app/(app)/layout.tsx
import { MotionProvider } from '@/components/motion-provider'

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <MotionProvider>
      <SidebarProvider ...>{/* unchanged */}</SidebarProvider>
    </MotionProvider>
  )
}
```

## Repo conventions to follow

- **Named exports, `kebab-case.tsx`** — matches `components/strip-reorder.ts`'s consumers
  and every other module in `components/`.
- **The repo already centralises a shared Motion constant in `lib/`**, with an explicit
  comment about why. Follow that precedent for the comment style:
  `lib/strip-reorder.ts:1-11` — *"Shared spring for the Motion `Reorder` strips… Both
  strips import this so their feel stays identical."*
- **`'use client'` at the top of the file**, like every other interactive component.
  `MotionConfig` is a client component and cannot be rendered from a Server Component.
- Import Motion from `'motion/react'`, not `'framer-motion'` — this is what all 13
  existing motion files do (`components/core/in-view.tsx:3`).

## Steps

1. **Create `components/motion-provider.tsx`** with the exact contents in the Target
   section above. Export `MotionProvider` (the component) and the three easing constants.

2. **Wrap the dashboard tree in `app/(app)/layout.tsx`.**

   `app/(app)/layout.tsx` is currently a Server Component (no `'use client'` directive —
   verified). Do **not** add `'use client'` to it; that would convert the whole layout to
   a Client Component and change how the sidebar subtree is server-rendered. Instead import
   the client `MotionProvider` into it the way it already imports `SidebarProvider` and
   `AppSidebar` — those are client components too, and importing them works fine from a
   Server Component.

   Add the import next to the existing ones at the top:

   ```tsx
   import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
   import { AppSidebar } from '@/components/app-sidebar'
   import { MotionProvider } from '@/components/motion-provider'
   ```

   Then wrap the existing return value — the outermost element is currently
   `<SidebarProvider>`; put `<MotionProvider>` outside it so the config covers the sidebar
   chrome too.

3. **Do NOT add it to `app/layout.tsx`.** That is the root layout and it also renders
   `/login`, which sits outside the dashboard shell. Wrapping the root would apply the
   dashboard's motion defaults to the login page, which has no motion of its own. Keeping
   it in the route group is the narrower, correct change.

4. **Leave `components/core/morphing-dialog.tsx` alone.** Its two `MotionConfig`
   instances pass an explicit `transition`, which overrides the inherited default. The
   morph springs should keep their current feel. (`reducedMotion` will now be inherited
   from the new provider, which is the desired behaviour.)

5. **Type-check.**

## Boundaries

- Do NOT add a `'use client'` directive to `app/(app)/layout.tsx`.
- Do NOT change `app/layout.tsx`.
- Do NOT edit `components/core/morphing-dialog.tsx` — its explicit `MotionConfig` stays.
- Do NOT remove or change `scrollBehavior()` at
  `components/auto-schedule-publication.tsx:1166-1169`. It governs `scrollIntoView`, which
  `reducedMotion="user"` does not cover. It is correct as written.
- Do NOT add new dependencies — `motion` is already a dependency.
- Do NOT change any component's own `transition` prop. This plan only sets the default for
  elements that have none.
- If `app/(app)/layout.tsx` does not match the structure described above, STOP and report
  instead of improvising.

## Verification

- **Mechanical**:
  - `pnpm tsc --noEmit` → no new errors.
  - `pnpm lint` → no new warnings.
  - `pnpm test` → same pass count as before the change. **Do not run this while
    `pnpm dev` is running** — the first test file times out spuriously when the dev server
    holds the PGlite lock.

- **Feel check** — run the app and open `/content`:
  - The photo grid enters and the cards should feel like they **arrive immediately**
    rather than easing in over the first third of the animation. Compare against the
    "before" behaviour by stashing this change.
  - In DevTools → Animations panel, set playback to 10% on a card entrance and confirm it
    is already roughly 40% of the way across, not ~9%.
  - DevTools → Rendering panel → Emulate `prefers-reduced-motion: reduce`, then reload
    `/content`. Cards should appear with **no movement** but should still fade — the
    catalog requires gentler, not zero, and removing all feedback is its own failure.
    Note the limit of what this setting does: Motion only suppresses keys in
    `positionalKeys` (`width`, `height`, `top`/`left`/`right`/`bottom`, and the transform
    props). `opacity`, `filter`, and `background` are **not** suppressed — verified in
    `node_modules/.pnpm/motion-dom@13.0.0/.../render/utils/keys-position.mjs`. So the
    grid cards' `scale` is dropped but their `blur(6px)` and fade still run. That is
    correct per the catalog (keep opacity, drop movement) and is why the card blur is
    deliberately left alone. It also means the GlowEffect's infinite `background` loop is
    **not** fixed by this plan — see plan 002.
  - Open the Workspace, click a card, close it. The shared-layout morph should feel
    **identical to before** — the morph passes its own spring and must not have changed.
  - Visit `/login` and confirm nothing about that page changed.

- **Done when**:
  - `components/motion-provider.tsx` exists and is imported by `app/(app)/layout.tsx`.
  - Under emulated reduced-motion, no transform or position animation runs anywhere in
    the dashboard; opacity and colour transitions still do.
  - The morph spring's feel is unchanged.
  - `pnpm tsc --noEmit` and `pnpm lint` produce no new failures.
