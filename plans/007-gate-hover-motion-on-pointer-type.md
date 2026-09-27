# 007 — Gate hover motion on pointer type, not viewport width

- **Status**: TODO
- **Commit**: bad32c6
- **Severity**: MEDIUM
- **Category**: Accessibility
- **Estimated scope**: 1 CSS block, 3 class strings

## Problem

Three surfaces reveal on hover without a pointer-type guard. On touch, tapping fires a
phantom hover that sticks until the next tap elsewhere.

**1. Carousel Edit button — `components/product-carousel-modal.tsx:884`**

```tsx
className={`h-auto rounded-full border shadow-lg backdrop-blur-md backdrop-saturate-150
  px-4 py-2 text-sm font-medium shrink-0 opacity-0 transition-opacity
  group-hover:opacity-100 focus-visible:opacity-100 max-sm:opacity-100 ${…}`}
```

`max-sm:opacity-100` forces it visible below 640px, so phones are fine. But **`sm` is a
width breakpoint, not a pointer-type one.** A tablet in landscape (≥640px, touch screen)
takes the hover path: tap the card, the phantom hover sticks, and the button stays visible
until the user taps elsewhere.

**2 & 3. Strip thumbnails — `components/product-carousel-modal.tsx:617-618` and
`components/product-photo-strip.tsx:190`**

```tsx
`opacity-60 ${draggingFilename === filename ? '' : 'blur-[1px]'} hover:opacity-100 hover:blur-none`
```

Same two problems:

- No pointer-type gate, so tapping a thumb un-blurs it and lifts it to full opacity.
- These are also **drag surfaces** (`touch-none cursor-grab`) — the interaction is a drag
  gesture, not a hover target. A hover state is the wrong affordance for the element
  entirely on touch.
- The transition is `transition-[box-shadow,opacity,filter]` (`:611` / `:181`), so each
  hover triggers a 1px-blur re-rasterisation of a photo-bearing thumbnail. The class list
  itself is well chosen and property-specific; the *gate* is what's missing.

**What is already right, and should not change:** the catalog's property-scoped
transition lists on both strips (`components/product-photo-strip.tsx:181` documents why
`transition-all` was deliberately removed there), and the fact that the animated property
is `opacity` rather than a transform. A full-repo sweep found **zero** hover-triggered
transforms — `hover:` combined with `scale|translate|rotate|skew` returns nothing. The
sticky-hover bug class is limited to these three sites.

## Target

Wrap all three in the catalog's guard:

```css
@media (hover: hover) and (pointer: fine) {
  .element:hover { … }
}
```

In Tailwind v4 this is a variant — `@media` variants such as `[@media(hover:hover)_and_(pointer:fine)]:`
work, but the readable form is a small named utility in `app/globals.css`. Define a
`hoverable` variant, then apply it to the three hover classes.

```css
/* target — app/globals.css */
@custom-variant hoverable {
  @media (hover: hover) and (pointer: fine) {
    &:hover {
      @slot;
    }
  }
}
```

Then rewrite each hover class with the `hoverable:` prefix:

```
group-hoverable:opacity-100        /* was group-hover:opacity-100 */
hoverable:opacity-100 hoverable:blur-none   /* both strip thumbs */
```

## Repo conventions to follow

- **`app/globals.css` is the app's global theme file** — it is 222 lines, uses Tailwind v4
  CSS-first config (`@theme inline` at `:7`, `:root` at `:66`, `@layer base` at `:160`),
  and has **no `tailwind.config` file**. Custom variants belong here. Always run
  `git diff app/globals.css` after editing — it is a shared file and ReUI/shadcn installers
  have modified it before.
- **Verify the variant actually generates CSS.** Tailwind v4 scans source for class names;
  a variant used only in a template string can be missed. After adding the variant, grep
  the built CSS to confirm the `@media (hover: hover)` block is present. This repo has
  been bitten by dynamic Tailwind classes before — `cond && 'dark:invert'` passed tests
  but was absent from the production CSS.
- **Do not remove the existing fallbacks.** `focus-visible:opacity-100` and
  `max-sm:opacity-100` on the Edit button must stay; they are what keeps the button
  reachable by keyboard and on narrow phones. The `hoverable:` gate is *additional*.
- Named exports, kebab-case — no new component files.

## Steps

1. **Read `app/globals.css`** to see where a custom variant should live relative to the
   existing `@theme inline` and `@layer` blocks.

2. **Add the `hoverable` custom variant** as shown in the Target section.

3. **`components/product-carousel-modal.tsx:884`** — change `group-hover:opacity-100` to
   `group-hoverable:opacity-100`. Keep `focus-visible:opacity-100` and
   `max-sm:opacity-100` exactly as they are.

4. **`components/product-carousel-modal.tsx:617-618`** — change
   `hover:opacity-100 hover:blur-none` to
   `hoverable:opacity-100 hoverable:blur-none`.

5. **`components/product-photo-strip.tsx:190`** — the same change as step 4.

6. **Verify the generated CSS.** Build or start the dev server, then confirm the class
   appears in the output:

   ```bash
   grep -r "hover: hover" .next/static/ | head
   ```

   If the media query is absent, the variant name is not being picked up — investigate the
   variant syntax before reporting success.

7. **Document the strip-hover question.** On touch, the strip thumbs' hover state is
   arguably wrong regardless of gating, because they are drag targets. With the gate in
   place, touch users simply never see the un-blur — which is the correct outcome — but
   note in the completion report whether touch users still need a way to see the selected
   thumb clearly. Do not add a new affordance in this plan.

## Boundaries

- Do NOT remove `focus-visible:opacity-100` or `max-sm:opacity-100`. They are accessibility
  affordances, not hover hacks.
- Do NOT change the `transition-[box-shadow,opacity,filter]` lists. They are correct and
  property-specific, and the repo has documented reasons for them.
- Do NOT change the hover *values* (opacity-60 → 100, blur-[1px] → none). Only the gate.
- Do NOT add hover gating anywhere else in this plan. The full-repo sweep found no other
  ungated hover motion.
- Do NOT touch `components/product-photo-strip.tsx:181`'s transition list.
- If the three class strings do not match what is described, STOP and report.

## Verification

- **Mechanical**:
  - `pnpm tsc --noEmit` → no new errors.
  - `pnpm lint` → no new warnings.
  - `pnpm test` → same pass count. **Do not run while `pnpm dev` is running.**
  - `git diff app/globals.css` → review before committing.
  - `grep -r "hover: hover" .next/static/` → the media query must be present.

- **Feel check** — the primary test is on a real touch device, not a desktop browser with
  device emulation:
  - On a phone: open the product carousel, tap a photo. The Edit button should be
    permanently visible (via `max-sm:opacity-100`) and must not flicker in and out as you
    tap around the card.
  - On a phone: open the content strip and tap near a thumb. It should not un-blur and
    stick. The drag should just work.
  - On a tablet in **landscape** (this is the case that was broken): open the carousel and
    tap a card. The Edit button should not become stuck visible from a phantom hover.
  - With a mouse: hover a strip thumb. It should un-blur and reach full opacity, exactly
    as before. Hover the carousel card — the Edit button should fade in. If either does
    not respond to a real mouse, the gate is too narrow.
  - Keyboard only: Tab to the Edit button. It must become visible via
    `focus-visible:opacity-100` with no mouse involved.

- **Done when**:
  - No hover-driven state changes on a touch device.
  - All three surfaces still respond correctly to a real mouse and to keyboard focus.
  - The generated CSS contains the pointer-type media query.
  - No new type or lint failures.
