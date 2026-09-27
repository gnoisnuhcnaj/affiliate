# 005 — Stop restarting the selection comet, and honour its own perf rule

- **Status**: TODO
- **Commit**: bad32c6
- **Severity**: MEDIUM
- **Category**: Purpose & frequency / Performance
- **Estimated scope**: 2 files, ~10 lines

## Problem

Two distinct issues with the same component.

### 1. The Workspace selection comet restarts on every row change

`components/workspace-list.tsx:189-191`:

```tsx
{selected && (
  <BorderTrail
    key={row.contentId}
    size={36}
    transition={{ type: 'tween', repeat: Infinity, duration: 4, ease: 'linear' }}
  />
)}
```

The `key={row.contentId}` remounts the component whenever selection changes, so the
4-second loop restarts from `offsetDistance: 0%` every time. The operator's core loop is
"finish this Content → click the next row", and each click re-launches the comet from the
top-left corner rather than letting it continue.

The comment at `:187-188` explains the `key` was added deliberately: *"Keyed on the row so a
new selection remounts the comet rather than inheriting the previous row's finished
animation."* That reasoning is sound **if** the animation could finish. It cannot —
`repeat: Infinity` means the previous animation never ends, so the remount is purely a
restart.

The Workspace left pane is the highest-traffic list in the tool. An operator works it for
hours at a time, and this list is mounted for the whole session, so the comet is
perpetually moving.

The comet's *existence* is not in question — `components/workspace-list.tsx:180-186`
documents it as the selection indicator for a row that draws no border or ring. Only the
**continuity** is wrong here.

### 2. Two callers violate the component's own performance rule

`components/core/border-trail.tsx:13-19` states the constraint:

```
 * Performance notes (why this stays cheap):
 * - Render it on AT MOST one element per view (here: the selected thumb).
 * - It animates a single small layer's offset-distance — no layout work,
 *   just paint/composite of a few dozen pixels.
 * - Do NOT hang huge blurred box-shadows on the moving square: they force a
 *   full repaint every frame. Scale any glow to the element (see callers).
```

Both strip callers hang exactly that:

- `components/product-photo-strip.tsx:216-224` — `size={36}` with
  `boxShadow: '0 0 14px 3px …'`
- `components/product-carousel-modal.tsx:638-646` — `size={64}` with
  `boxShadow: '0 0 16px 4px …'`

A 3px and a 4px blur radius on a moving element, repainted every frame, is the specific
cost the note warns about. The rule says *"scale any glow to the element"* — the glows are
already roughly proportional to their elements, so the sizes are not wrong; the problem is
that a blur this large on a *moving* element forces a full repaint of that region each
frame.

## Target

**For the Workspace list:** remove the `key` and the `repeat: Infinity`, so the comet
animates once when a row is selected and then rests.

```tsx
// target — components/workspace-list.tsx:189
{selected && (
  <BorderTrail
    size={36}
    transition={{ type: 'tween', duration: 1.2, ease: 'easeOut' }}
  />
)}
```

The comet still travels the border to point at the selection — it just does it once and
stops, which is what a selection indicator needs. Without the `key`, React keeps the same
component instance when `selected` moves between rows, and the new `offsetDistance: 0%`
initial value will not re-fire unless the component is keyed. **Verify this behaviour in
the browser** — if the comet stops animating entirely for subsequent selections, the fix
is to keep the `key` but make the transition finite, and say so in the completion report.

**For the strip callers:** reduce the blur radius so the moving element's repaint region
stays small. Halve each value:

- `product-photo-strip.tsx:220-223` — `0 0 14px 3px` → `0 0 8px 1px`
- `product-carousel-modal.tsx:642-645` — `0 0 16px 4px` → `0 0 8px 1px`

Keep both `isDarkTheme` branches. The glow stays visible; it just no longer dominates a
36–64px moving element.

## Repo conventions to follow

- **The file's header comment is the authority on this component.** Any change here must
  keep the change consistent with the notes at `:13-19` — if you reduce the glow, the note
  stays true and needs no edit.
- **Motion imports from `'motion/react'`** — `components/core/border-trail.tsx:4`.
- **`transition` prop overrides the base** via `transition={{ ...baseTransition, ...transition, delay: ... }}`
  (`:56`), so passing `type: 'tween'` and a `duration` overrides the component's default
  infinite loop without touching the component.
- Tailwind v4, CSS-first. No config file to update.

## Steps

1. **`components/workspace-list.tsx:189-191`** — remove `key={row.contentId}`, and change
   the transition to a single finite run as shown in the Target section.

2. **Update the comment at `components/workspace-list.tsx:180-188`.** It currently explains
   the `key`. Replace that explanation with the new reasoning: the comet runs once per
   selection and rests, because an infinite loop restarted on every row change was
   perpetual motion on the app's busiest list. Keep the part explaining *why the comet
   exists* — that is still accurate and still settled.

3. **`components/product-photo-strip.tsx:220-223`** — reduce both `boxShadow` values'
   blur radius and spread to `0 0 8px 1px`.

4. **`components/product-carousel-modal.tsx:642-645`** — same reduction to `0 0 8px 1px`.

5. **Do NOT change `components/core/border-trail.tsx`.** Its default transition
   (`repeat: Infinity`, 5s) is correct for the strip callers, which want a continuous
   comet. Only the Workspace list wants a finite one, and it can get that through the
   existing `transition` prop.

## Boundaries

- Do NOT edit `components/core/border-trail.tsx`. No changes to the component, its props,
  or its default transition.
- Do NOT remove the comet from the Workspace list. It is the documented selection
  indicator for a row that draws no border.
- Do NOT change the strip callers' `duration: 3` or `size` values.
- Do NOT change the comet's gradient colours.
- If `workspace-list.tsx` does not match the structure above, STOP and report.

## Verification

- **Mechanical**:
  - `pnpm tsc --noEmit` → no new errors.
  - `pnpm lint` → no new warnings.
  - `pnpm test` → same pass count. **Do not run while `pnpm dev` is running.**

- **Feel check**:
  - Open the Workspace. Click a row. The comet should travel the border once, in roughly
    1.2s, and then **stop**. It should not re-launch every 4 seconds.
  - Click through five different rows in a row. Watch that the comet behaves sensibly on
    each transition — either restarting cleanly or staying put. If it freezes permanently
    after the first click, that is the case flagged in the Target section: restore the
    `key` and report.
  - Confirm the selected row is still unmistakable when the comet is at rest. This is the
    whole risk of the change — if a resting comet is too subtle to read as "this one is
    chosen", the row needs a static border instead. Report if so; do not invent a new
    visual treatment in this plan.
  - Open a content strip (Register Produk) and the product carousel. The comets there
    should still loop continuously as before, just with a smaller glow.
  - DevTools → Performance, drag a photo to reorder it, and watch the strip's repaint
    cost. It should be visibly cheaper than before.

- **Done when**:
  - The Workspace selection comet completes once and rests.
  - Selecting a new row still reads clearly as a selection.
  - The strip comets still loop, with a reduced glow.
  - No new type or lint failures.
