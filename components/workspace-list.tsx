'use client'

import { useMemo, useState } from 'react'
import { TriangleAlertIcon } from 'lucide-react'
import { Badge } from '@/components/reui/badge'
import { cn } from '@/lib/utils'
import { BorderTrail } from '@/components/core/border-trail'
import { ContentCardMedia } from './content-grid'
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
  'auto-ig': 'border-info',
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
  // Instagram cross-post automatically publishes this platform for this identity.
  'auto-ig': 'Auto dari IG',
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
  issueContentIds,
}: {
  rows: WorkspaceRow[]
  selectedId: string | null
  onSelect: (contentId: string) => void
  /** Contents with at least one failed or uncertain (`unknown`) upload stage. */
  issueContentIds?: ReadonlySet<string>
}) {
  // Null until the client settles "today", so the freshness badge never causes
  // a hydration mismatch (same rule as the grid).
  const now = useBusinessNow()
  const [onlyIssues, setOnlyIssues] = useState(false)

  const rowHasIssue = useMemo(
    () => (row: WorkspaceRow) =>
      issueContentIds
        ? issueContentIds.has(row.contentId)
        : row.chips.some((chip) => chip.state === 'failed'),
    [issueContentIds],
  )

  const issueCount = useMemo(
    () => rows.filter(rowHasIssue).length,
    [rows, rowHasIssue],
  )

  const visibleRows = useMemo(
    () => (onlyIssues ? rows.filter(rowHasIssue) : rows),
    [onlyIssues, rows, rowHasIssue],
  )

  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">Belum ada konten di library.</p>
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {(issueCount > 0 || onlyIssues) && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setOnlyIssues(false)}
            aria-pressed={!onlyIssues}
            className={cn(
              'rounded-md border px-2 py-1 text-xs font-medium transition-colors',
              !onlyIssues
                ? 'border-foreground/20 bg-accent text-foreground'
                : 'border-border bg-background text-muted-foreground hover:text-foreground',
            )}
          >
            Semua ({rows.length})
          </button>
          <button
            type="button"
            onClick={() => setOnlyIssues(true)}
            aria-pressed={onlyIssues}
            className={cn(
              'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition-colors',
              onlyIssues
                ? 'border-destructive/40 bg-destructive/15 text-destructive'
                : 'border-destructive/30 bg-background text-destructive hover:bg-destructive/10',
            )}
          >
            <TriangleAlertIcon className="size-3" aria-hidden="true" />
            Gagal ({issueCount})
          </button>
        </div>
      )}
      {visibleRows.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Tidak ada konten berstatus gagal atau perlu cek HP.
        </p>
      ) : (
    <div className="-mr-6 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-4">
      {visibleRows.map((row) => {
        const selected = row.contentId === selectedId
        const hasIssue = rowHasIssue(row)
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
            {/* Keyed on the row so a new selection remounts the comet rather
                than inheriting the previous row's finished animation. */}
            {selected && <BorderTrail key={row.contentId} size={36} transition={{ type: 'tween', repeat: Infinity, duration: 4, ease: 'linear' }} />}
            {/* The SAME card as the gallery's — media and the
                ID/jenis/metode/freshness overlay — because a Content should
                not look like a different thing depending on where you see it.
                `relative` + `overflow-hidden` is what the overlay anchors to
                and what keeps it inside the rounded corner.

                `@container/card` is what lets the badges inside size themselves
                against THIS thumbnail: it is ~162px here against ~259px in the
                gallery, and a pill that reads as a label on one is a banner on
                the other. See BADGE_SIZE in content-grid.tsx. */}
            <div className="relative w-full overflow-hidden rounded-lg @container/card">
              <ContentCardMedia photo={row.photo} now={now} />
            </div>

            {/* Every platform, always, in the project's fixed order: the eye
                learns the column once instead of re-reading each card. */}
            <div className="flex flex-wrap items-center gap-2 px-2 pb-1">
              {row.chips.map((chip) => (
                <PlatformChip key={chip.platform} platform={chip.platform} state={chip.state} />
              ))}
              {hasIssue && (
                <Badge variant="destructive-light" size="xs" className="ml-auto">
                  Gagal
                </Badge>
              )}
            </div>
            </button>
          </div>
        )
      })}
    </div>
      )}
    </div>
  )
}
