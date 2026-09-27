'use client'

import { cn } from '@/lib/utils'
import { BorderTrail } from '@/components/core/border-trail'
import { GalleryCardMedia } from './gallery-grid'
import { useBusinessNow } from './use-business-now'
import { logoInvertsOnDark, platformLogo } from '@/lib/platform-logo'
import type { ChipState, WorkspaceRow } from '@/lib/workspace-rows'

/**
 * The Workspace's left pane (ADR-0028): one small card per Content, the WHOLE
 * library, newest first.
 *
 * The card is square-ish and vertical — a thumbnail with the platform chips
 * under it — because the pane is only ~18% of the workspace. The wide card the
 * queue page uses would leave two rows visible here.
 *
 * The chip state is NOT computed here: it arrives on `row.chips`, shaped by the
 * pure `lib/workspace-rows.ts` that the endpoint also uses. A rule that only
 * lived in this component could not be tested at all in this repo.
 */

/**
 * One chip: the platform's own brand mark inside a ring coloured by status.
 *
 * The mark, not a Lucide glyph. An icon that merely suggests "a shop" or "a
 * share arrow" does not represent the brand, and this row is scanned platform
 * by platform — the mark is the fastest thing to recognise (see
 * `lib/platform-logo.ts`, which holds the same rule for every other surface).
 *
 * The ring carries the STATUS, so the four statuses stay readable without a
 * label. Colours follow the right-hand panel's badges one for one
 * (`TONE_TO_BADGE` in `auto-schedule-publication.tsx`), so the same state never
 * reads as two different colours depending on where the operator looks:
 *
 * - completed  → success (green) — same as `Completed`
 * - pending    → warning (yellow) — same as `Waiting`
 * - progress   → info (violet) — same as `In progress`
 * - failed     → destructive (red) — same as `Failed`
 * - waiting    → warning (yellow) — the panel renders this as `Waiting`
 * - no-account → destructive (red) — the panel renders this as `No Account`
 *
 * Both late additions keep the panel's colour rather than inventing a third
 * vocabulary: an operator learns one set of colours, and the chip and the row
 * beside it never disagree about what a colour means (2026-09-26).
 *
 * The size is one step up from the icon it replaces — 18px against 14px — and
 * the ring carries `p-0.5`, so the mark sits INSIDE the circle with a 2px gap
 * rather than butting against the border. Both were asked for together: a
 * bigger mark AND breathing room, which only works if the ring grows with it.
 * At 14px the two pull against each other — enlarging the mark would eat the
 * gap, and adding the gap would shrink the mark.
 */
const CHIP_RING: Record<ChipState, string> = {
  completed: 'border-success',
  pending: 'border-warning',
  progress: 'border-info',
  failed: 'border-destructive',
  waiting: 'border-warning',
  'no-account': 'border-destructive',
}

/** What each ring colour means, for the tooltip and the screen-reader text. */
const CHIP_LABEL: Record<ChipState, string> = {
  completed: 'Terunggah',
  pending: 'Menunggu',
  progress: 'Dikirim',
  failed: 'Gagal',
  // An Akun for this identity exists here; the post simply has not gone out.
  waiting: 'Menunggu',
  // Nobody registered an Akun for this identity on this platform. The fix is
  // registration, not posting — which is the whole reason this is not the same
  // state as `waiting`.
  'no-account': 'Tidak ada akun',
}

function PlatformChip({ platform, state }: { platform: string; state: ChipState }) {
  const logo = platformLogo(platform)
  const label = CHIP_LABEL[state]
  return (
    <span
      title={`${platform} · ${label}`}
      className={cn(
        // `rounded-full` turns the square mark into a circle, which is what the
        // ring is drawn around. `overflow-hidden` is what actually clips the
        // square logo to it — without it the mark paints over the rounded
        // corners and the chip reads as a square again.
        //
        // `p-0.5` is the gap between ring and mark. It lives on the RING, not
        // on the image: padding on the image would shrink the painted logo
        // without ever moving it away from the border, which is the opposite of
        // what the gap is for.
        'inline-flex size-4.5 shrink-0 items-center justify-center overflow-hidden rounded-full border p-0.5',
        CHIP_RING[state],
      )}
    >
      {logo ? (
        // `size-full` now fills the ring's CONTENT box — 18px minus the 1px
        // border and the 2px padding on each side, so a 12px mark.
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={logo}
          alt=""
          className={cn(
            'size-full rounded-full object-cover',
            logoInvertsOnDark(platform) ? 'dark:invert' : '',
          )}
        />
      ) : (
        // An unknown platform gets no invented mark — `platformLogo` returns
        // null on purpose so the caller decides. A neutral dot keeps the chip
        // in the row without pretending to be a brand.
        <span className="size-1.5 rounded-full bg-muted-foreground" aria-hidden="true" />
      )}
      <span className="sr-only">
        {platform}: {label}
      </span>
    </span>
  )
}

export function WorkspaceList({
  rows,
  selectedId,
  onSelect,
}: {
  rows: WorkspaceRow[]
  selectedId: string | null
  onSelect: (contentId: string) => void
}) {
  // Null until the client settles "today", so the freshness badge never causes
  // a hydration mismatch (same rule as the grid).
  const now = useBusinessNow()

  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">Belum ada konten di library.</p>
  }

  return (
    // The scrollbar sits ON the pane's border: the scroller is pulled out by
    // the pane's whole right padding (`-mr-6`), so the bar's right edge lands
    // on the border line rather than floating 14px inside it.
    //
    // `pr-4` is then the SMALLEST padding that keeps the card's own 24px
    // intact: the bar (10px) plus this (14px) together fill the 24px, so the
    // card still stops at the same place from either edge — measured 25/25.
    // Padding for the bar without pulling the scroller out would count it twice
    // and push the card 10px too far left; pulling the scroller out without
    // padding would run the card underneath the bar.
    <div className="-mr-6 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-4">
      {rows.map((row) => {
        const selected = row.contentId === selectedId
        return (
          // A wrapper, not the button itself: the backlog mark below is a SECOND
          // control, and a button inside a button is invalid — measured, the
          // badge's own click then bubbled into the row's, so it opened the
          // Workspace underneath the dialog and a second click closed the dialog
          // it had just opened. A sibling is what makes the two independent.
          //
          // `@container/card` sits on the WRAPPER as well as on the card inside
          // it: the mark is positioned against this box, and its size tiers
          // (`BADGE_SIZE`) must resolve against the same width the card's own
          // badges do. The wrapper is exactly as wide as the card (`w-full`), so
          // the two containers agree.
          <div key={row.contentId} className="relative @container/card">
            <button
              type="button"
              onClick={() => onSelect(row.contentId)}
              aria-current={selected}
              className={cn(
                // No box at all: no background, no border. The row IS the
                // thumbnail and its chips, so nothing grey can sit outside the
                // image — the grey box the operator saw was this element's own
                // `bg-muted` on the selected row.
                // ONE explicit transition-property list, not
                // `transition-colors` + `transition-transform`: both utilities
                // declare the SAME property, and Tailwind emits
                // `transition-transform` after `transition-colors`, so the pair
                // collapses and the colour transition dies. The list keeps both
                // in a single rule that cannot lose the cascade.
                //
                // `scale`, not `transform`: `active:scale-[0.98]` compiles to the
                // standalone `scale: 0.98` property, so a list ending in
                // `transform` would transition a property that never changes and
                // the press would jump.
                'relative flex w-full flex-col gap-2 rounded-xl text-left transition-[color,background-color,border-color,scale] active:scale-[0.98] duration-150 ease-out',
              )}
            >
            {/* Selected-row beacon: the same comet that rides the selected
                thumb in the queue list and the media strip, so "this one is
                chosen" reads identically everywhere.

                It IS the selection indicator here — the row draws no border and
                no ring, for the reason the queue card records: every static
                frame tried there read as a defect.

                ONE instance is ever mounted, for the selected row alone, which
                is what keeps the animation cheap (see BorderTrail's notes). */}
            {/* The selection beacon: a comet riding the selected row's border.
                It runs on the component's own 5s default — a comet that circles
                a 36px square any faster reads as a flicker, not a beacon. An
                earlier pass here set 1.2s to make the loop feel less ambient on
                a list that stays mounted for the whole session; in the browser
                it just looked frantic, so the default is back.

                How the loop is stopped: it ISN'T, and that is a deliberate
                outcome, not an oversight. `BorderTrail` merges its caller
                transition as `{ ...baseTransition, ...transition }` with a base
                of `{ repeat: Infinity, duration: 5, ease: 'linear' }`, so an
                override that omits `repeat` inherits the loop. Two ways of
                asking for a single run were tried and MEASURED IN THE BROWSER:

                - `repeat: 0` does not work. Motion reads a zero repeat as "no
                  iterations to run" and skips the animation entirely —
                  `animationName` stayed `none` and `offsetDistance` was pinned
                  at `100%`. The comet did not move at all.
                - Dropping `repeat` from the base and letting this call site be
                  the one that omits it also does not work. Without a repeat
                  count Motion mounted the element and started no animation:
                  `getAnimations()` returned 0 and the comet sat frozen.

                Both attempts shipped a DEAD comet, which is worse than a
                looping one, so the loop stayed. A continuous beacon on the
                selected row is the accepted cost.

                No `key` here, and none needed: changing selection unmounts the
                comet from the row that lost it and mounts a fresh one in the row
                that gained it, so `initial={{ offsetDistance: '0%' }}` re-fires
                on every new selection. The old `key` was asking for a remount
                the conditional was already doing. (If the comet ever does fail
                to re-run, the fix is to restore the `key` — it is free, since
                the comet is finite now and nothing is inherited on remount.)

                `ease: 'linear'`, and that is NOT an oversight — an earlier pass
                here put `EASE_OUT` on the comet, reasoning that it is an
                entrance so entrances take ease-out. Wrong on both counts,
                measured in the browser. This is a CONTINUOUS LOOP, and the
                catalog's own rule for those is linear: `EASE_OUT` covers 87% of
                its distance in the first 10% of its time, so the comet rocketed
                to the corner and then sat motionless for 90% of every lap —
                measured at 98.7% → 99.9% → 4.9% → 43% over 2.5s. The rule
                "entrance → ease-out" is for a transition that RUNS ONCE and
                lands; an orbit that restarts forever is constant motion, and
                decelerating into a corner it immediately leaves reads as a
                hitch, not an arrival.
            */}
            {selected && <BorderTrail size={36} transition={{ type: 'tween', duration: 5, ease: 'linear' }} />}
            {/* The SAME card as the gallery's — media and the
                ID/jenis/metode/freshness overlay — because a Content should
                not look like a different thing depending on where you see it.
                `relative` + `overflow-hidden` is what the overlay anchors to
                and what keeps it inside the rounded corner.

                `@container/card` is what lets the badges inside size themselves
                against THIS thumbnail: it is ~162px here against ~259px in the
                gallery, and a pill that reads as a label on one is a banner on
                the other. See BADGE_SIZE in gallery-grid.tsx. */}
            <div className="relative w-full overflow-hidden rounded-lg @container/card">
              <GalleryCardMedia photo={row.photo} now={now} />
            </div>

            {/* Every platform, always, in the project's fixed order: the eye
                learns the column once instead of re-reading each card. */}
            <div className="flex items-center gap-2 px-2 pb-1">
              {row.chips.map((chip) => (
                <PlatformChip key={chip.platform} platform={chip.platform} state={chip.state} />
              ))}
            </div>
            </button>
          </div>
        )
      })}
    </div>
  )
}
