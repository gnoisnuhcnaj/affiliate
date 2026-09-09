'use client'

import {
  CircleAlertIcon,
  CircleCheckIcon,
  CircleXIcon,
  ClockIcon,
  type LucideIcon,
} from 'lucide-react'
import { Field, FieldGroup, FieldLabel, FieldTitle } from '@/components/ui/field'
import { IconTile } from '@/components/reui/icon-tile'
import { PLATFORM_CHIP_ORDER } from '@/lib/auto-schedule'
import { mediaProxyUrl } from '@/lib/photos'
import { cn } from '@/lib/utils'
import { STATUS_LABELS, type QueueContentGroupView, type QueueRowView } from './auto-schedule-types'

/**
 * One Content in the queue list.
 *
 * A Content owing two platforms shows one chip per platform inside ONE card, so
 * it reads as one piece of work rather than two — which is what the old flat
 * table got wrong.
 *
 * The status marker is a reui `IconTile` (`c-icon-tile-8`), not a Checkbox.
 * Two reasons, and the second is the one that matters:
 *
 * 1. A checkbox is an INPUT. This is a readout — it can never be ticked by
 *    hand, so borrowing an input's shape promised something the screen could
 *    not deliver.
 * 2. `IconTile` renders a `<span>`; Radix `Checkbox` renders a `<button>`.
 *    That is what forced the card off `<button>` and onto hand-written
 *    keyboard handlers. With a span the card is a real `<button>` again.
 */

const PANEL_CARD = 'rounded-xl bg-muted p-4'

/**
 * The marker inside each tile — the circle in the middle of the box, which is
 * what the user asked to replace the checkbox's dot with.
 *
 * Four states, and four is all there are:
 *
 * - `CircleCheckIcon` — uploaded, the post is out.
 * - `ClockIcon` — waiting to upload; the account exists so this WILL happen.
 * - `CircleAlertIcon` — the upload failed.
 * - `XIcon` — no account connected, so nothing can ever be uploaded here.
 *
 * `progress` reads as `ClockIcon` too: it is mid-flight and will land on one of
 * the other three. Giving it its own glyph would imply a stable state it is not.
 */
const STATUS_MARKER: Record<string, { icon: LucideIcon; tone: string; label: string }> = {
  completed: { icon: CircleCheckIcon, tone: 'text-success', label: 'Terunggah' },
  pending: { icon: ClockIcon, tone: 'text-warning', label: 'Menunggu' },
  progress: { icon: ClockIcon, tone: 'text-warning', label: 'Dikirim' },
  failed: { icon: CircleAlertIcon, tone: 'text-destructive', label: 'Gagal' },
}

/**
 * `CircleXIcon`, black: this platform has no queue row, so nothing is going out
 * there.
 *
 * Circled like the other three markers — a bare X was the odd one out and read
 * as a dismiss button rather than a status.
 *
 * Deliberately NOT worded as "no account". A row can be missing for reasons
 * that have nothing to do with accounts — the platform already has an
 * Unggahan, or no Akun shares the source username — and the card cannot tell
 * them apart. Claiming a missing ACCOUNT would state something it does not
 * know; the honest claim is that nothing is queued.
 */
const NO_ROW = { icon: CircleXIcon, tone: 'text-foreground', label: 'Tidak ada antrean' }

/**
 * Radix emits `data-state`, not `data-checked` — but `FieldLabel` tints the
 * chip through `has-data-checked`, which is a shadcn custom variant. Passing
 * `data-checked` explicitly is what makes a completed row's chip actually turn
 * primary-tinted instead of staying grey.
 */
function PlatformChip({ platform, row }: { platform: string; row: QueueRowView | null }) {
  // `tiktok` is the SOURCE: a card only exists because the Content is already
  // out there, so it is always uploaded even though it has no queue row of its
  // own. Calling that "no account" would be a lie.
  // One resolution, used for both the glyph and the tooltip: a checkmark that
  // says "no queue" is exactly the kind of drift splitting these causes.
  const state =
    platform === 'tiktok'
      ? { marker: STATUS_MARKER.completed!, label: STATUS_MARKER.completed!.label }
      : row
        ? { marker: STATUS_MARKER[row.status] ?? NO_ROW, label: STATUS_LABELS[row.status] ?? row.status }
        : { marker: NO_ROW, label: NO_ROW.label }
  const { icon: Marker, tone } = state.marker

  return (
    // The reui `c-checkbox-13` chip, verbatim. Every class here is the
    // pattern's own: `FieldLabel className="relative p-0"`, `Field
    // orientation="horizontal" className="justify-center"`, marker at
    // `absolute -top-2 -right-2 size-5 rounded-full border-none shadow-none`,
    // `FieldTitle className="justify-center"`.
    //
    // The only deviation is the marker itself — an `IconTile` carrying a status
    // glyph instead of a `Checkbox` — because that is the whole point of the
    // feature. It renders a `<span>`, which is also what lets the card stay a
    // real `<button>`.
    // `has-[>[data-slot=field]]:w-fit` is the one forced deviation: the native
    // `FieldLabel` sets `w-full` on any chip wrapping a `Field`, which gives
    // every chip the container's full width — fine for the pattern's 2–3 chips
    // in a `max-w-xs` group, but four of them stack into four full-width rows.
    // It must name the SAME variant, because twMerge only dedupes identical
    // variants — a bare `w-fit` loses.
    <FieldLabel
      className="relative p-0 has-[>[data-slot=field]]:w-fit"
      title={`${platform} · ${state.label}`}
    >
      {/* Padding 8px, not the native 10px. The pattern pairs 10px with a 14px
          font (0.71x); at 12px the same ratio is 8px, and keeping 10px around
          smaller text makes the chip look padded rather than sized.

          It has to be written as `[&[data-slot=field]]:p-2`: `FieldLabel` sets
          `*:data-[slot=field]:p-2.5`, and a child selector outranks a plain
          `p-2`, so the utility alone would silently lose. */}
      <Field orientation="horizontal" className="justify-center [&[data-slot=field]]:p-2">
        {/* `outline`, not `soft`: `soft` paints a second circle behind the
            glyph, and the status glyphs are already circles — two rings, one
            inside the other. */}
        <IconTile
          aria-hidden="true"
          className={cn(
            'absolute -top-2 -right-2 size-5 rounded-full border-none bg-transparent shadow-none',
            tone,
          )}
        >
          <Marker />
        </IconTile>
        {/* `px-1.5` is ours, and it is symmetric on purpose. The right padding
            keeps the badge — which overhangs the chip's corner by 8px — off the
            last letters of a long name like "Facebook". The left padding
            matches it so the name stays centred: with `pr-1.5` alone the text
            measured 6px off-centre in every chip (8px of space on the left,
            14px on the right). The pattern needs none of this, because its
            chips are full-width and the text never reaches the corner.

            `capitalize` is also ours — platform names arrive lowercase. */}
        <FieldTitle className="justify-center px-1.5 text-xs capitalize">{platform}</FieldTitle>
      </Field>
    </FieldLabel>
  )
}

/**
 * One chip per platform in the fixed order, always — including platforms that
 * owe nothing.
 *
 * Rendering only the rows the Content happens to have made the columns mean
 * something different on every card. A fixed four means the eye learns the
 * layout once; a dimmed chip says "nothing owed here" instead of "gone".
 *
 * `tiktok` is in the order but never in `rows` — it is the source platform, so
 * it has no queue row of its own. A card only exists once the Content is out on
 * TikTok (`buildQueue` requires it), so that chip is genuinely always done.
 */
function platformChips(rows: QueueRowView[]) {
  return PLATFORM_CHIP_ORDER.map((platform) => ({
    platform,
    // Same platform twice can only come from stale duplicate rows; the newest
    // sorted row wins, and `buildQueue` no longer creates them.
    row: rows.find((r) => r.platform === platform) ?? null,
  }))
}

export function AutoScheduleContentCard({
  group,
  selected,
  onSelect,
}: {
  group: QueueContentGroupView
  selected: boolean
  onSelect: () => void
}) {
  // A real `<button>`: the status markers are `IconTile`s, which render spans,
  // so there is no nested `<button>` to trip React 19's `buttonTagInScope`
  // check and no hand-written keyboard handler to keep in sync.
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={selected}
      className={cn(
        PANEL_CARD,
        'flex w-full cursor-pointer items-center gap-3 text-left transition-colors hover:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
        selected && 'ring-2 ring-primary',
      )}
    >
      {group.previewFilename ? (
        // `mediaProxyUrl` rather than a hardcoded /photos path: a reel's media
        // lives behind /videos, and pointing at /photos would 404 every reel.
        //
        // 4:5 — the shape a social cover is actually posted in, so the list
        // previews what will go out instead of a square crop of it.
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={mediaProxyUrl(group.previewFilename)}
          alt=""
          className="aspect-[4/5] w-24 shrink-0 rounded-lg object-cover"
        />
      ) : (
        <div className="aspect-[4/5] w-24 shrink-0 rounded-lg bg-muted-foreground/10" />
      )}

      {/* Chips beside the cover, as asked — one per platform in the fixed
          order, side by side. `FieldGroup` is what the reui pattern wraps its
          chips in; `pt-2 pr-2` leaves room for each chip's corner marker, which
          overhangs and would otherwise be clipped. */}
      {/* `max-w-xs` dropped (it capped the group at 320px, forcing four
          full-width chips onto four rows) and `gap-4` tightened to `gap-2`
          (the pattern spaces for a roomy 320px; at 305px with four chips that
          gap alone is what pushes the last one onto a second row).

          `pr-2` was mine, and it is gone: it cost 8px the chips did not have.

          `gap-1.5` rather than the pattern's `gap-4`: measured, the four chips
          plus three gaps need 309px in a 305px group, so even `gap-2` (24px of
          gaps) leaves them 4px short and drops the last chip onto a second row.
          At 6px the gaps take 18px and all four fit. */}
      {/* `gap-x-1`, and it MUST be explicit: `FieldGroup` ships `gap-5` (20px),
          and a bare `gap-y-3` only overrides the row gap — the column gap stayed
          at 20px, so four chips (301px) plus three gaps (60px) needed 361px in
          a 305px group. That, not the chip width, is what was wrapping. */}
      <FieldGroup className="flex min-w-0 flex-1 flex-row flex-wrap gap-x-1 gap-y-3 pt-2">
        {platformChips(group.rows).map(({ platform, row }) => (
          <PlatformChip key={platform} platform={platform} row={row} />
        ))}
      </FieldGroup>
    </button>
  )
}
