# 009 — Stagger the Auto Schedule platform board

- **Status**: TODO
- **Commit**: bad32c6
- **Severity**: MEDIUM (missed opportunity)
- **Category**: Cohesion & tokens / Missed opportunities
- **Estimated scope**: 1 file, ~15 lines

## Problem

The Auto Schedule board — the surface operators stare at for hours — enters as a flat block,
while the two other grids in the same app stagger.

`components/auto-schedule-publication.tsx:931-995` renders the platform rows like this:

```tsx
<Accordion
  type="single"
  collapsible
  className="w-full space-y-3 border-0"
  onValueChange={noteExpansion}
>
  {PLATFORM_CHIP_ORDER.map((platform) => {
    if (platform === 'tiktok') {
      return <TiktokSourceRow key={platform} … />
```

There is no `InView`, no `variants`, and no `staggerChildren` anywhere in the file —
verified: `grep -c "InView\|staggerChildren" components/auto-schedule-publication.tsx`
returns **0**. The only animation in the entire 2,327-line file is the save pill at `:790`.

Both grids elsewhere in the app do stagger, with a byte-identical block:

`components/product-gallery.tsx:113-119` and `components/gallery-grid.tsx:277-283`:

```tsx
<InView
  viewOptions={{ once: true, margin: '0px 0px -80px 0px' }}
  variants={{
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { staggerChildren: 0.06 } },
  }}
>
```

60ms is inside the catalog's 30–80ms band, and the two grids are correct — they are the
model this board should match, not a problem to fix.

## Target

Wrap the `Accordion`'s children so the platform rows stagger in at 60ms, reusing the
existing `InView` component and the same variant shape as the two grids.

```tsx
// target — components/auto-schedule-publication.tsx, around the Accordion children
<InView
  viewOptions={{ once: true, margin: '0px 0px -80px 0px' }}
  variants={{
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { staggerChildren: 0.06 } },
  }}
>
  {/* the existing Accordion, unchanged */}
</InView>
```

For `staggerChildren` to have anything to stagger, the direct children must be motion
components carrying the inherited `hidden`/`visible` variants. The current children are
`TiktokSourceRow` and the equivalent per-platform row components. Check what each renders
as its outermost element; if they render a plain `<div>`, they need `motion.div` (or an
`InView`-style `motion` wrapper) for the stagger to apply.

**If the row components cannot take a motion wrapper without restructuring**, use the
simpler form the `Accordion` itself is the staggered element — wrap each row in a
`motion.div` that inherits the variants:

```tsx
<motion.div variants={{ hidden: { opacity: 0 }, visible: { opacity: 1 } }}>
  <TiktokSourceRow … />
</motion.div>
```

Variant propagation handles this: the `InView` parent sets `animate` to `visible`, and each
`motion.div` child picks up the variant name and the `staggerChildren` delay.

## Repo conventions to follow

- **`InView` is the shared component** — `components/core/in-view.tsx`. It defaults to
  `once: true, amount: 0.1` and forwards `viewOptions`, so pass the same
  `margin: '0px 0px -80px 0px'` the grids use for a consistent trigger point.
- **Stagger must never block interaction.** The catalog is explicit that stagger is
  decorative. The `InView` parent animates opacity only — the rows underneath are fully
  clickable throughout. Keep it that way: do not add `pointer-events-none` gating or any
  `initial` state that disables the rows.
- **Match the existing block exactly.** Copy the `viewOptions` and variant shape from
  `components/product-gallery.tsx:113-119` rather than inventing a variant. Three identical
  blocks beat three slightly different ones.
- `TiktokSourceRow` and its siblings take props; this plan changes no props, only the
  wrapping motion elements.

## Steps

1. **Read `components/auto-schedule-publication.tsx:925-995`** and identify the outermost
   element each row component renders. Note the platform list (`PLATFORM_CHIP_ORDER`) and
   how many rows there are — 4 or 5, so the total stagger is 240–300ms, which is a
   noticeable but not sluggish entrance. **If there are more than 8 rows, reduce the
   stagger to 0.04** so the last row is not waiting a second.

2. **Import `InView`** from `@/components/core/in-view`. Check whether it is already
   imported; if not, add it alongside the other `@/components/core/*` imports.

3. **Wrap the `Accordion`** (or its children — see the Target section for which is correct)
   in the `InView` block shown above.

4. **Ensure each row is a motion component.** If the row components render plain `<div>`
   roots, wrap each in a `motion.div` with the inheriting variants. Do not modify the row
   components themselves — they are used elsewhere and changing their root element is a
   larger change than this plan calls for.

5. **Verify the trigger fires.** The board is above the fold on the Auto Schedule page, so
   `amount: 0.1` and the negative bottom margin should trigger immediately on load. Confirm
   in the browser that the stagger actually plays rather than the rows simply appearing.

6. **Do not touch the accordion's `onValueChange`**, its `type="single" collapsible`
   setup, or the scroll-into-view logic (`noteExpansion`). Plan 003 changes the accordion's
   expand animation; this plan must not disturb that.

## Boundaries

- Do NOT change the accordion's expand/collapse behaviour — that is plan 003.
- Do NOT change `useScrollExpandedPlatformIntoView` or the scroll logic.
- Do NOT modify the row components' internals. Wrap them; do not rewrite them.
- Do NOT add a scale or blur to the row entrance. The grids use `opacity: 0` at the
  wrapper level for exactly this; match them.
- Do NOT add new dependencies.
- If the row components are not wrappable without restructuring, STOP and report rather
  than restructuring them.

## Verification

- **Mechanical**:
  - `pnpm tsc --noEmit` → no new errors.
  - `pnpm lint` → no new warnings.
  - `pnpm test` → same pass count. **Do not run while `pnpm dev` is running.**

- **Feel check**:
  - Load the Auto Schedule page. The platform rows should arrive in sequence, ~60ms apart,
    not all at once. It should read as the board assembling itself, not as a delay.
  - **Immediately try to click a platform row** while the stagger is still running. It
    must respond. If the rows are not yet interactive, this plan has broken the
    never-block-interaction rule and the implementation is wrong.
  - Compare against `/content`: both pages' grids should now have the same entrance feel.
  - Open and close a platform accordion. The expansion must behave exactly as before —
    plan 003 may have changed its timing, but this plan must not have changed anything
    else about it.
  - Confirm the expanded platform still scrolls into view in the pane (commit `bad32c6`).
  - Navigate to the page and back. The stagger should play on each visit (`once: true`
    means once per mount, so a remount replays it — that matches the grids).

- **Done when**:
  - Platform rows stagger in at 60ms.
  - Rows are clickable throughout the entrance.
  - Accordion expand/close and scroll-into-view are unchanged.
  - The board's entrance now matches the two galleries.
  - No new type or lint failures.
