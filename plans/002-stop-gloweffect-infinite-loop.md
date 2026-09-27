# 002 — Stop the GlowEffect's infinite gradient repaint

- **Status**: TODO
- **Commit**: bad32c6
- **Severity**: HIGH
- **Category**: Purpose & frequency / Performance
- **Estimated scope**: 2 files, 2 lines changed

## Problem

`GlowEffect` animates its `background` between complete gradient strings, forever, behind
the primary create button on two pages.

`components/core/glow-effect.tsx:53-58` — the base transition every mode inherits:

```ts
const BASE_TRANSITION: Transition = {
  repeat: Infinity,
  duration: duration,
  ease: 'linear',
};
```

`components/core/glow-effect.tsx:100-111` — the mode actually in use:

```ts
colorShift: {
  background: colors.map((color, index) => {
    const nextColor = colors[(index + 1) % colors.length];
    return `conic-gradient(from 0deg at 50% 50%, ${color} 0%, ${nextColor} 50%, ${color} 100%)`;
  }),
  transition: {
    ...(transition ?? {
      ...BASE_TRANSITION,
      repeatType: 'mirror',
    }),
  },
},
```

Both call sites pass `mode="colorShift"` with `duration={3}`:

- `components/new-product-dialog.tsx:301-307` — "+ New Product", on `/brand-product`
- `components/gallery-upload-sheet.tsx:300-306` — "+ New Content", on `/content`

Three separate problems, in ascending order of cost:

1. **It never stops.** `repeat: Infinity`, no user control, mounted unconditionally
   whenever the page is open. The catalog's rule for constant motion reserves `linear`
   + infinite for a marquee or a progress bar — not a decorative hue cycle on a trigger.

2. **`background` is the most expensive property to animate.** It is a shorthand for
   `background-color` + `background-image` + `background-position` + `background-size` +
   `background-repeat` + `background-origin` + `background-clip` + `background-attachment`.
   Motion steps through complete gradient *strings* here rather than interpolating a
   colour, so every step is a full `background-image` repaint. The catalog's performance
   rule is animate `transform` and `opacity` only; this is neither.

3. **It is blurred, and the blur does not help.** The same element carries
   `blur-sm` (8px) — `components/core/glow-effect.tsx:151-168`. A blurred, full-bleed
   gradient layer re-rasterises every cycle. The `willChange: 'transform'` at `:158` and
   `backfaceVisibility: 'hidden'` at `:159` are hardware hints for a transform this
   element is not performing.

The component already ships the answer. `components/core/glow-effect.tsx:124-126`:

```ts
static: {
  background: `linear-gradient(to right, ${colors.join(', ')})`,
},
```

A `static` mode exists and **is never used anywhere in the repo** — verified:

```
$ grep -rn 'mode="static"\|mode=.\{0,2\}static' components
(no matches)
```

This is also a personality mismatch. A saturated four-colour rainbow
(`#FF5733 #33FF57 #3357FF #F1C40F`) cycling behind a plain ghost button, in an internal
affiliate-ops dashboard that is otherwise deliberately restrained, is the one bouncy
element in a crisp app. The catalog treats that as a finding in its own right.

## Target

Both call sites use `mode="static"`. The infinite loop stops; the button keeps a
multicolour backdrop, just a still one.

```tsx
// target — components/new-product-dialog.tsx:301
<GlowEffect
  colors={['#FF5733', '#33FF57', '#3357FF', '#F1C40F']}
  mode="static"
  blur="soft"
  scale={0.9}
/>
```

Note `duration={3}` is removed — it is meaningless without a loop, and leaving it would
imply the animation is still wanted.

`components/core/glow-effect.tsx` itself is **not** modified. The other modes (`rotate`,
`pulse`, `breathe`, `colorShift`, `flowHorizontal`) are unused but are part of a
verbatim upstream port; the file's own header records that it was ported deliberately
and that the construction was learned the hard way. Deleting modes from a documented port
is out of scope for this fix.

## Repo conventions to follow

- **Leave a comment explaining the choice**, matching how this file already documents
  decisions. The existing call sites carry a recipe comment
  (`components/gallery-upload-sheet.tsx:297`: *"relative wrapper + backdrop GlowEffect —
  same recipe as the ..."*). Extend that comment to record why the mode is static now, so
  the next person does not "restore" the rainbow.
- **`'use client'` components, named exports, kebab-case** — already true in both files.
- The colors array stays as-is. The palette is not the problem; the endless cycling is.

## Steps

1. **`components/new-product-dialog.tsx:301-307`** — change `mode="colorShift"` to
   `mode="static"` and delete the `duration={3}` prop.

2. **`components/gallery-upload-sheet.tsx:300-306`** — the same two changes.

3. **Extend the recipe comment at `components/gallery-upload-sheet.tsx:297`** (and the
   matching one in `new-product-dialog.tsx` if it exists) to state that the glow is
   deliberately static: it animated as a `colorShift` before, repainting a blurred
   gradient forever on a work tool's primary action, and `static` is the fix.

4. **Do not touch `components/core/glow-effect.tsx`.**

## Boundaries

- Do NOT edit `components/core/glow-effect.tsx`. The unused modes and the `static` mode
  both stay; only the call sites change.
- Do NOT change the `colors` arrays.
- Do NOT change `blur`, `scale`, or the wrapper `<span className="relative inline-flex">`
  structure in either call site. The backdrop still needs to paint behind the button.
- Do NOT delete the other `GlowEffect` modes. This is a call-site fix, not a component
  rewrite.
- If the call sites do not match the structure described above, STOP and report instead
  of improvising.

## Verification

- **Mechanical**:
  - `pnpm tsc --noEmit` → no new errors.
  - `pnpm lint` → no new warnings.
  - `pnpm test` → same pass count as before. **Do not run while `pnpm dev` is running** —
    the first test file times out spuriously when the dev server holds the PGlite lock.

- **Feel check**:
  - Open `/brand-product` and `/content`. The create button still has a colourful
    backdrop, but it is **completely still**. Watch it for several seconds and confirm
    no hue changes.
  - DevTools → Performance panel, record ~5 seconds on each page while idle. Before this
    change there should be a repeating repaint; after, the trace should be flat while
    nothing is happening. The element is still present in the DOM — only its animation
    stopped.
  - Click the create button and confirm the dialog opens normally. The glow is
    `pointer-events-none` and `aria-hidden` (`components/core/glow-effect.tsx:150-152`),
    so neither the click nor accessibility should be affected — verify anyway.
  - Switch between light and dark theme and confirm the backdrop still reads correctly.
    `static` produces a `linear-gradient`, not a `conic-gradient`, so its appearance
    differs from the previous animated state. If it looks wrong in either theme, report
    it rather than tuning the colors — that would be a new design decision, not this fix.

- **Done when**:
  - Neither call site passes `mode="colorShift"` anymore.
  - `grep -rn 'mode="colorShift"' components` returns nothing.
  - The create button's backdrop is static on both pages.
  - `pnpm tsc --noEmit` and `pnpm lint` produce no new failures.
