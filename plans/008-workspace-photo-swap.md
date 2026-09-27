# 008 — Animate the Workspace photo swap

- **Status**: TODO
- **Commit**: bad32c6
- **Severity**: MEDIUM (missed opportunity)
- **Category**: Missed opportunities
- **Estimated scope**: 1 file, ~15 lines

## Problem

The Workspace's centre pane swaps photos with no transition — the operator's single most
repeated action has no motion at all.

The operator's loop is: open Workspace → finish a Content's caption and comment → click
the next row in the left pane → repeat, for hours.

When they click the next row, `selectedId` changes, `product` is recomputed
(`components/workspace.tsx:340-343`), and the `<img>` src inside the centre pane changes —
instantly, inside a box that does not move. One photo is replaced by another with no
intermediate state.

The machinery for a spatial transition is already attached. `components/workspace-content.tsx:72-74`:

```tsx
<motion.div
  layoutId={morphLayoutId}
  className="relative aspect-[9/16] h-full max-w-full shrink-0"
>
```

But `morphLayoutId` comes from the **host card**, not from the current selection.
Traced through the call chain:

- `components/gallery-grid.tsx:306` — `{photo.id === openItemId ? renderWorkspace(photo) : undefined}`
  (only the selected card gets a Workspace body)
- `components/content-album-view.tsx:93` — `renderWorkspace={(item) => function workspaceFor(morphLayoutId: string)`
- `components/workspace-morph.tsx:67,73` — `const { uniqueId } = useMorphingDialog()` then
  `` (children as (morphLayoutId: string) => React.ReactNode)(`dialog-${uniqueId}`) ``
- `components/core/morphing-dialog.tsx:184` — `const uniqueId = useId()`

`useId()` is stable for a mounted provider, and there is one provider per card. So the
`layoutId` stays **the same string** while the operator walks from row to row — the element
holding it does not change identity, so Motion has no shared-layout flight to run. The
photo inside it just swaps.

The catalog's category 8 names this exactly: *state changes that teleport (content swaps,
layout jumps) where a brief transition would prevent a jarring change.*

## Target

Key the shared-layout id to the **selected content**, not the host card, so the pane
cross-fades between photos as the operator moves through the list.

The narrowest correct change is in `components/workspace-content.tsx:72-74` — make the
`layoutId` include the selected content's id:

```tsx
<motion.div
  key={contentId}
  layoutId={`${morphLayoutId}-${contentId}`}
  className="relative aspect-[9/16] h-full max-w-full shrink-0"
>
```

**This is a hypothesis, not a verified fix.** Changing a `layoutId` makes Motion treat the
element as a *different* element, which triggers a shared-layout animation between the old
and new instance — but only if both instances are mounted simultaneously. Here the old one
unmounts the instant the new one mounts, so the predicted result is a **hard cut with a
remount**, which is worse than today.

**Step 1 of this plan is therefore to test the hypothesis in the browser before editing.**
If changing the `layoutId` alone does not produce a cross-fade, the correct shape is
different: keep the id stable and animate the *content inside* the pane — a keyed
`AnimatePresence` around the `<img>`/`<video>` with an opacity cross-fade. That is the
fallback target, and it is more likely to be what actually works:

```tsx
// fallback target — components/workspace-content.tsx, inside the layoutId box
<AnimatePresence mode="wait" initial={false}>
  <motion.img
    key={contentId}
    src={src}
    alt={alt}
    initial={{ opacity: 0 }}
    animate={{ opacity: 1 }}
    exit={{ opacity: 0 }}
    transition={{ duration: 0.15, ease: EASE_OUT }}
    className="h-full w-full object-cover"
  />
</AnimatePresence>
```

`mode="wait"` is required — with `mode="sync"` both photos are mounted at once and the
catalog's double-expose problem applies. `initial={false}` prevents a fade on the pane's
very first render. The existing `layoutId` box and the morph behaviour stay untouched.

## Repo conventions to follow

- **Do not break the open/close morph.** The whole point of `layoutId` here is the
  thumbnail→full-pane flight when the Workspace opens and the return flight when it closes.
  That is settled, documented behaviour (ADR-0028, referenced in
  `components/workspace-morph.tsx`) and must survive this change untouched.
- **`components/workspace-morph.tsx:137` sets `layoutId={null}`** on the viewport-sized box
  with a documented reason. Read that comment before editing anything in this area.
- **`EASE_OUT`** comes from plan 001 (`components/motion-provider.tsx`). If plan 001 has
  not landed, inline `cubic-bezier(0.23, 1, 0.32, 1)` — but prefer the shared constant.
- The file already imports from `'motion/react'`. `AnimatePresence` must be added to that
  import.

## Steps

1. **Test the hypothesis first.** Do not edit code yet. Open the Workspace, click through
   rows, and record what the photo swap looks like today. Write that down — it is the
   baseline.

2. **Try the `layoutId` change** shown in the first Target block. Reload, click through
   rows. If the pane now cross-fades (or anything better than the current hard cut), keep
   it and go to step 5. If it remounts with a flash or loses the morph, revert and use the
   fallback in step 3.

3. **Implement the fallback cross-fade** on the media inside the pane — the `AnimatePresence`
   block shown in the Target section. Read `components/workspace-content.tsx:76-120` first;
   there are two branches (reel renders a `<video>` inside a wrapper, non-reel renders an
   `<img>` with CSS treatment). Both need the same treatment, and the reel's
   click-to-close layer (`:87-93`) must stay outside the animated element so the native
   video controls keep working.

4. **Verify the `mode="wait"` choice.** With `mode="wait"`, the outgoing photo fades out
   before the incoming fades in — a slight gap. With `mode="sync"` they overlap. Pick
   whichever reads better in the browser and record the choice in a comment; the catalog
   allows either as long as the double-expose is not visible.

5. **Add a comment** at the `AnimatePresence` explaining what the swap is and why it was
   previously instant.

6. **Do not touch `components/gallery-grid.tsx`, `content-album-view.tsx`,
   `workspace-morph.tsx`, or `core/morphing-dialog.tsx`.** The fix belongs in the pane
   that shows the photo.

## Boundaries

- Do NOT change how `morphLayoutId` is generated. It belongs to the card and drives the
  open/close morph.
- Do NOT change `components/workspace-morph.tsx:137`'s `layoutId={null}`.
- Do NOT animate the pane's box, only its contents. The box is sized to the pane and must
  not move.
- Do NOT add a stagger or a scale to the swap. This is a frequent action, not a
  presentation — a fast, quiet cross-fade is right.
- If `workspace-content.tsx` does not match the structure described, STOP and report.

## Verification

- **Mechanical**:
  - `pnpm tsc --noEmit` → no new errors.
  - `pnpm lint` → no new warnings.
  - `pnpm test` → same pass count. **Do not run while `pnpm dev` is running.**

- **Feel check**:
  - Open the Workspace from the gallery. **The thumbnail→pane morph must be identical to
    before** — this is the regression this plan is most likely to cause. If the morph
    breaks, stop; that is a hard failure regardless of how the swap looks.
  - Click through ten rows in the left pane. The photo should cross-fade rather than snap.
    It should be quick — 150ms — and must never feel like it is slowing the operator down.
  - Watch for double-exposure. If both photos are visible at once, `mode="wait"` is needed.
  - Switch to a reel row and back. The `<video>` branch must cross-fade too, its native
    controls must still work, and the click-to-close letterbox areas must still close the
    dialog.
  - Close the Workspace. The return flight to the thumbnail must be unchanged.
  - Click the same row twice in a row. Nothing should flicker or remount.

- **Done when**:
  - The photo swap is a cross-fade, not a snap.
  - The open/close morph is unchanged.
  - Reel and photo rows both behave.
  - No new type or lint failures.
