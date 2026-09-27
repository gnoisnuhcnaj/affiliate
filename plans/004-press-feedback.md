# 004 — Give the large click surfaces a press response

- **Status**: TODO
- **Commit**: bad32c6
- **Severity**: MEDIUM
- **Category**: Physicality & origin
- **Estimated scope**: 3 files, ~12 lines

## Problem

The two largest clickable surfaces in the app acknowledge hover but not press.

**1. Gallery cards — `components/gallery-grid.tsx:74-75`**

```ts
const CARD_SHELL =
  'group relative overflow-hidden rounded-[20px] border bg-card text-left @container/card'
```

No `hover:`, no `active:`, no `whileTap`. These are the ~259px photo tiles that open the
Workspace. The file's own comment (`:70-73`) explains they are declared on the card so
gallery and Workspace panes agree — so the omission propagates to both places.

**2. Workspace list rows — `components/workspace-list.tsx:166-176`**

```tsx
<button
  type="button"
  onClick={() => onSelect(row.contentId)}
  className={cn(
    'relative flex w-full flex-col gap-2 rounded-xl text-left transition-colors',
  )}
>
```

`transition-colors` with nothing transitioning colour on press. These rows are what an
operator clicks dozens of times per session to move between Content items inside an open
Workspace.

**3. The base button already has press feedback, but menu triggers are excluded —
`components/ui/button.tsx:8`**

```
active:not-aria-[haspopup]:translate-y-px
```

The `:not-aria-[haspopup]` qualifier means every menu trigger in the repo gets **no** press
response at all. That includes the Post dropdown on every stepper row
(`components/auto-schedule-publication.tsx:2265`), plus
`components/content-table-view.tsx:188`, `components/content-products-table.tsx:121`, and
`components/account-registry-panel.tsx:279`.

Separately, `translate-y-px` under a bare `transition-all` has no duration declared, so it
inherits the default and reads as an instant jump rather than the catalog's 100–160ms
press.

The catalog's press standard: `transform: scale(0.97)` on `:active` with
`transition: transform 160ms ease-out`, kept subtle (0.95–0.98).

## Target

A press response on all three surfaces, using the catalog's values.

For the two card/row surfaces, add to the existing class string:

```
active:scale-[0.98] transition-[scale] duration-150 ease-out
```

**`transition-[scale]`, not `transition-transform`** — verified against compiled
Tailwind v4.3.3 output. `active:scale-[0.98]` emits the **standalone `scale` property**:

```css
.active\:scale-\[0\.98\]:active { scale: 0.98; }
```

A `transition-transform` list (`transform, translate, scale, rotate`) would therefore
transition a property that never changes and the press would snap instead of animating.

`0.98` rather than `0.97` because these are large surfaces — at 259px a 3% scale is
visibly large.

For the Workspace row, replace `transition-colors` with a single explicit list rather
than adding a second transition utility, so the generated `transition-property` is not
overwritten:

```
transition-[color,background-color,border-color,scale]
```

For menu triggers in `button.tsx`, change the active state from a 1px nudge to a scale,
and add **only a duration**:

```
active:not-aria-[haspopup]:scale-[0.98] duration-150
```

**Do NOT add `transition-transform` to `button.tsx`.** `components/ui/button.tsx` already
carries `transition-all`, and in the compiled CSS `.transition-transform` is emitted
*after* `.transition-all` at equal specificity, so it wins and narrows the transition to
`transform, translate, scale, rotate` — silently killing `hover:bg-primary/80`,
`hover:bg-muted`, `hover:text-foreground`, and every other colour transition the button
variants rely on. `transition-property: all` already covers the new `scale` press, so the
duration alone is sufficient.

`components/ui/button.tsx` is an upstream shadcn file and will be overwritten by a future
`pnpm dlx shadcn add`. The comment marking that is required.

## Repo conventions to follow

- **The repo already documents the correct pattern for Reorder surfaces** — do not apply
  press feedback to drag targets. `components/product-photo-strip.tsx:175-178`:
  *"NO transition-all here (unlike the old version): CSS transform transitions fight
  Motion's per-frame transform writes and make the drag feel laggy."* The strip thumbs and
  `product-carousel-modal.tsx` thumbs are drag surfaces — **leave them alone**. Their
  `whileDrag={{ scale: 1.07 }}` lift is already the press feedback for those elements.
- **`CARD_SHELL` lands on a `motion.button`, which is the same trap.** The chain is
  `CARD_SHELL` → `cardClassName` (`components/workspace-morph.tsx:111` and
  `components/product-carousel-morph.tsx:80`) → `MorphingDialogTrigger` →
  `motion.button` with `layoutId` (`components/core/morphing-dialog.tsx:259`). Motion
  rewrites that element's inline `transform` every frame during the shared-layout morph.
  This is exactly why `transition-[scale]` (the standalone property) is specified above
  rather than `transition-transform`.
- **`CARD_SHELL` is a single shared constant** (`components/gallery-grid.tsx:74`), used at
  `:299`, `:317`, and `:329`. Editing it covers both the gallery grid and the Workspace pane.
- Tailwind v4, CSS-first. Arbitrary values use square brackets: `scale-[0.98]`.
- Named exports, kebab-case — no new files needed.

## Steps

1. **`components/gallery-grid.tsx:74-75`** — append to `CARD_SHELL`:

   ```
   active:scale-[0.98] transition-transform duration-150 ease-out
   ```

2. **`components/workspace-list.tsx:166-176`** — append to the row's class string:

   ```
   active:scale-[0.98] transition-transform duration-150 ease-out
   ```

   Keep `transition-colors`. Two `transition-*` utilities on one element do not conflict
   in Tailwind v4 — `transition-colors` and `transition-transform` are separate
   declarations, but if the generated CSS collapses them, replace both with a single
   explicit list: `transition-[color,background-color,border-color,transform]`.

3. **`components/ui/button.tsx:8`** — in the `buttonVariants` base string, replace
   `active:not-aria-[haspopup]:translate-y-px` with
   `active:not-aria-[haspopup]:scale-[0.98]`, and add `transition-transform duration-150`
   alongside the existing `transition-all`.

   Do **not** remove `transition-all` in this plan — that is a separate, deferred decision
   (see plan 005's note and the README). Changing it here would silently regress if the
   `transition-all` removal is later reverted.

4. **Add a comment to `components/ui/button.tsx`** marking that the active state was
   changed from upstream shadcn's `translate-y-px` to a scale, and that a `shadcn add`
   will overwrite it.

5. **Verify the `not-aria-[haspopup]` exclusion still stands.** The catalog wants press
   feedback on menu triggers too, but a dropdown trigger that shrinks while opening can
   fight the popover's own positioning. Try adding press feedback to the Post dropdown
   trigger separately in step 3's file and confirm it does not cause the menu to jitter.
   If it does, leave the exclusion and note it in the plan's completion report.

## Boundaries

- Do NOT add press feedback to drag surfaces — `product-photo-strip.tsx` and
  `product-carousel-modal.tsx` thumbs. The repo has a documented reason; their
  `whileDrag` lift already covers it.
- Do NOT touch `components/ui/badge.tsx`, `switch.tsx`, `toggle.tsx`, `progress.tsx`, or
  `tabs.tsx` in this plan. The `transition-all` question for those is deferred.
- Do NOT change any colour, border, or layout value — motion properties only.
- Do NOT add new dependencies.
- If `CARD_SHELL` or the row class string does not match what is described, STOP and
  report.

## Verification

- **Mechanical**:
  - `pnpm tsc --noEmit` → no new errors.
  - `pnpm lint` → no new warnings.
  - `pnpm test` → same pass count. **Do not run while `pnpm dev` is running.**

- **Feel check**:
  - Open `/content`. Press and hold a gallery card. The card should sink ~2% and release
    on pointer-up. It should feel like a physical press, not a colour change.
  - Open the Workspace, click through several list rows. Each should acknowledge the press
    before the next Content loads.
  - Press and hold any ordinary button (Save, a filter). It should scale, not nudge down
    by 1px.
  - Press the Post dropdown trigger. Confirm the menu opens without jitter — if the menu
    visibly jumps, that is the step 5 case; report it.
  - **Regression check:** drag-reorder a photo in the content strip and in the product
    carousel. The drag must feel exactly as before — this plan must not have introduced a
    transform transition onto a drag target, which is the specific failure
    `product-photo-strip.tsx:175-178` documents.
  - With a trackpad or mouse, press and hold a gallery card and confirm no text selection
    or image-drag is triggered by the interaction.

- **Done when**:
  - Gallery cards, Workspace rows, and ordinary buttons all acknowledge a press.
  - Drag-reorder feels unchanged.
  - Dropdown triggers open without jitter.
  - No new type or lint failures.
