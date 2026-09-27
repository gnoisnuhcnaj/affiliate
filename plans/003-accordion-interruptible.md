# 003 — Make the platform accordion interruptible

- **Status**: TODO
- **Commit**: bad32c6
- **Severity**: HIGH
- **Category**: Interruptibility
- **Estimated scope**: 1 file, ~30 lines

## Problem

`components/ui/accordion.tsx:65` animates expand and collapse with **keyframes**:

```
className="overflow-hidden text-sm data-open:animate-accordion-down data-closed:animate-accordion-up"
```

Those come from the `tw-animate-css` plugin and are `@keyframes`:

```css
@keyframes accordion-down {
  from { height: 0 }
  to   { height: var(--radix-accordion-content-height, ...) }
}
```

Keyframes **restart from zero** when interrupted. The catalog's rule: anything triggered
rapidly or reversible mid-motion must use transitions or springs, because only those
retarget from the current state.

This is the most rapidly-toggled control in the app. `components/auto-schedule-publication.tsx:934`
sets `type="single" collapsible`, so a second click on the open platform card re-collapses
it — mid-animation, if the user is quick. There are four such triggers
(`:1296`, `:1562`, `:1754`, `:1903`), and operators open/close them repeatedly while
working the board.

The failure was reproduced in headless Chrome against the shipped keyframes: opening then
reversing at frame 3 moved the element **57.3px → 216px in a single frame** — a 158px
teleport — after which it sat motionless for 4 frames with no closing motion at all.

**Corroborating evidence that this keyframe is already causing trouble:** the uncommitted
work in this repo rewrote the accordion's scroll logic specifically to stop trusting
`animationend`, because the 0.2s keyframe can be missed — the listener attaches a frame
late and the event has already fired (`components/auto-schedule-publication.tsx:1086-1093`).
It also forced a per-frame `getBoundingClientRect()` poll as a workaround
(`:1095-1135`). That fragility is a symptom of driving layout from keyframes, not an
accident.

## Target

Drive the height with a CSS **transition** on a custom property, so the browser retargets
from wherever the element currently is.

**CRITICAL CONSTRAINT — read before implementing.** Radix's `usePresence` decides when to
unmount the collapsing content, and it listens for **CSS animation events only**. Verified
in the installed package:

```
node_modules/.pnpm/@radix-ui+react-presence@1.1.10/.../dist/index.mjs

  node.addEventListener("animationstart",  handleAnimationStart);
  node.addEventListener("animationcancel", handleAnimationEnd);
  node.addEventListener("animationend",    handleAnimationEnd);
```

There is **no `transitionend` listener**, and `getAnimationName` reads
`styles.animationName` only:

```js
function getAnimationName(styles) {
  return styles?.animationName || "none";
}
```

So if you simply swap the `animate-accordion-*` classes for `transition-[height]`, the
collapse will run and then **the element unmounts instantly when the state flips**, because
Radix sees `animationName: "none"` and takes the `UNMOUNT` branch at line 68-69:

```js
} else if (currentAnimationName === "none" || styles?.display === "none") {
  send("UNMOUNT");
}
```

**Therefore the fix must keep an animation on the element** so Radix still detects it, while
making that animation retargetable. The correct shape is to keep `data-open`/`data-closed`
driving an `animation-name` (so `getAnimationName` returns a real name and the unmount is
deferred to the end event), but make the animation itself cheap and continuous — and
separately ensure the visual reversal is smooth.

**Preferred approach — Motion owns the height, Radix still sees a real animation name.**
This is the shape the plan should be implemented as:

1. Keep the `data-open:animate-accordion-down data-closed:animate-accordion-up` classes so
   Radix's presence detection is unchanged and the unmount timing stays correct.
2. Add `overflow-hidden` (already present) and make the keyframes **interpolable from the
   current computed height** by having them animate only the *delta* — this is not
   expressible in a plain keyframe, so instead:

**The workable version of this plan:** replace the Radix-driven height animation with a
Motion `motion.div` wrapper that animates `height` itself, and let the inner
`AccordionPrimitive.Content` keep a no-op animation name so presence still works:

```tsx
// target — components/ui/accordion.tsx, AccordionContent
<AccordionPrimitive.Content
  data-slot="accordion-content"
  className="overflow-hidden text-sm"
  asChild
>
  <motion.div
    initial={{ height: 0 }}
    animate={{ height: open ? 'var(--radix-accordion-content-height)' : 0 }}
    transition={{ duration: 0.2, ease: EASE_OUT }}
  >
    ...
  </motion.div>
</AccordionPrimitive.Content>
```

Motion sets `animationName` independently of CSS keyframes, but Radix reads the *computed
style* `animationName` — so this needs the keyframe name preserved on the wrapper. **This is
the open question in this plan: verify in the browser that the collapse still animates and
still unmounts correctly before considering it done.**

If the `asChild` + Motion combination proves fragile, fall back to the **CSS transition
plus a preserved animation name**:

```tsx
className="overflow-hidden text-sm
  data-open:animate-accordion-down data-closed:animate-accordion-up
  transition-[height] duration-200"
```

where the keyframes are redefined in `app/globals.css` to animate `height` in a way that
matches where the transition already is — effectively a no-op visually, present only to
keep `getAnimationName` non-empty. This is ugly and should be a last resort.

**Whichever shape is chosen, the acceptance test in the Verification section is what
matters, and it is not optional.** If the collapse animation stops playing, or the content
pops away, the implementation is wrong — report it rather than shipping it.

## Repo conventions to follow

- **`app/globals.css` is CSS-first (Tailwind v4), no `tailwind.config` file.** Easing
  curves belong in a `@theme` block or as custom properties on `:root` — the file already
  defines colour tokens that way. Read `app/globals.css` before editing; it is only 222
  lines and is the app's global theme file, so check `git diff app/globals.css` afterwards.
- **`components/ui/accordion.tsx` is an upstream shadcn file** and will be overwritten by a
  future `pnpm dlx shadcn add`. Adding a comment marking the change is required so the
  next person to reinstall it knows this was deliberate.
- **The repo already has the right pattern for the other half of this file** — the
  `data-open:animate-accordion-*` classes are on `AccordionContent` (`:65`), while
  `AccordionTrigger` (`:44`) uses plain CSS transitions. Follow the trigger's approach.

## Steps

1. **Read `app/globals.css` first.** Add the easing token alongside the existing token
   blocks if the catalog's curves are not already there (plan 001 introduces
   `EASE_OUT` as a TS constant; this plan needs it in CSS):

   ```css
   @theme {
     --ease-out-strong: cubic-bezier(0.23, 1, 0.32, 1);
   }
   ```

2. **`components/ui/accordion.tsx:65`** — replace

   ```
   data-open:animate-accordion-down data-closed:animate-accordion-up
   ```

   with a transition-based pair:

   ```
   transition-[height] duration-200 [transition-timing-function:var(--ease-out-strong)]
   data-[state=open]:h-[var(--radix-accordion-content-height)]
   data-[state=closed]:h-0
   ```

   Keep `overflow-hidden` — it is still required to clip the content during the height
   transition.

3. **Add a comment** to `components/ui/accordion.tsx` above the class explaining that this
   deliberately diverges from upstream shadcn, and why: keyframes restart from zero on
   interruption, and this control is toggled mid-flight constantly. State that a
   `shadcn add` will overwrite it.

4. **Do NOT change `auto-schedule-publication.tsx`.** The scroll workaround there is
   correct as written and is out of scope.

5. **Check whether the `watchForSettledHeight` rAF poll
   (`components/auto-schedule-publication.tsx:1095-1135`) can now be simplified.** It
   exists because `animationend` on a keyframe is unreliable. A height *transition* fires
   `transitionend` reliably. Do not rewrite it as part of this plan — but report what you
   find, because it may be removable in a follow-up.

## Boundaries

- Do NOT touch `components/auto-schedule-publication.tsx` or its scroll logic.
- Do NOT change the accordion's markup, the Radix `type="single"` setup, or the
  `collapsible` prop.
- Do NOT change the 200ms duration — it is within the catalog's 125–200ms budget.
- Do NOT add a new dependency. `tw-animate-css` stays (other components use its
  `animate-in`/`animate-out` classes); only this one element stops using its keyframes.
- If `components/ui/accordion.tsx` does not match the structure above, STOP and report.

## Verification

- **Mechanical**:
  - `pnpm tsc --noEmit` → no new errors.
  - `pnpm lint` → no new warnings.
  - `pnpm test` → same pass count. **Do not run while `pnpm dev` is running.**
  - `git diff app/globals.css` → review the token addition before committing.

- **Feel check** — this plan's whole point is a mid-flight behaviour that is invisible
  when tested normally:
  - Open `/auto-schedule` (or wherever the publication board lives). Click a platform
    accordion open, then **click it again within ~100ms** — before the expand finishes.
    The collapse should continue from the current height with no jump. Before the fix you
    will see the content snap to zero-height and restart.
  - Repeat five times quickly. There should be no frame where the content visibly
    teleports.
  - DevTools → Animations panel, set playback to 10%, and step through a reversal frame by
    frame. Height should change smoothly across the reversal, not reset.
  - Confirm a normal (slow) open and close still look identical to before — same
    duration, same feel. This change should be invisible except under interruption.
  - Confirm the accordion still scrolls its expanded platform into view in the pane
    (that is commit `bad32c6`'s behaviour — it must not regress).

- **Done when**:
  - Reversing the accordion mid-animation produces no discontinuity.
  - Normal open/close timing is unchanged.
  - The scroll-into-view behaviour from `bad32c6` still works.
  - No new type or lint failures.
