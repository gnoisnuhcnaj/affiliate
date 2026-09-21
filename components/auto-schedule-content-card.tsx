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
import { BorderTrail } from '@/components/core/border-trail'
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

/**
 * No grey fill. A `bg-muted` card made the whole list read as a column of grey
 * slabs; the card's job is to be a row you can pick, so a border carries the
 * shape instead and only hover/selection add colour.
 */
const PANEL_CARD = 'rounded-xl border border-border p-4'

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
        // `items-end`: the chip block sits on the cover's baseline rather than
        // floating in its middle. Centred, the two chip rows left 24px above and
        // 16px below, which read as neither aligned nor deliberate.
        // Hover keeps a wash of `muted` — a card with no fill at all gives the
        // pointer nothing to land on — but only on hover, never at rest.
        // Selection adds NO border and NO ring: every frame tried here read as a
        // defect (`border-primary` is near-black in light mode), so the moving
        // border trail IS the selection indicator and the resting border stays
        // exactly as it is.
        'relative flex w-full cursor-pointer items-end gap-3 text-left transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
      )}
    >
      {/* Selected-card beacon: the same comet that rides the selected thumb in
          the media strip, so "this one is chosen" reads identically everywhere.
          Only ever ONE instance is mounted — the list renders it for the
          selected card alone, which is what keeps the animation cheap.

          No glow on purpose. `BorderTrail` puts its `style` on the comet SQUARE,
          not on the 2px trail: on a 36px thumb a soft shadow is invisible, but
          on a full-width card the same shadow renders as a dark 48px block
          sliding along the border. The trail is already legible without it. */}
      {selected && <BorderTrail size={36} transition={{ duration: 4 }} />}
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
          className="aspect-[4/5] w-20 shrink-0 rounded-lg object-cover"
        />
      ) : (
        <div className="aspect-[4/5] w-20 shrink-0 rounded-lg bg-muted-foreground/10" />
      )}

      {/* `h-25` = the cover's 100px (w-20 x 5/4), so the column spans the full
          cover height and can pin the code to its TOP and the chips to its
          BOTTOM at the same time. Without an explicit height the column is only
          as tall as its content and `items-end` on the card pushed its top 16px
          below the cover's. */}
      <div className="flex h-25 min-w-0 flex-1 flex-col justify-between">
        {/* No vertical padding: the code should start level with the cover's top
            edge. (An earlier `pt-2` here existed only to clear the chip badges
            when a "No Content" label sat above it; with the label gone it just
            pushed the code 8px down.) */}
        <Field className="gap-0 p-0">
          {/* Code and PIC on ONE line: both identify the Content, and the row
              has the width for them — the code is 5 characters, so the name
              starts well inside the card and `min-w-0 truncate` absorbs a long
              one instead of wrapping the row.

              The name is pushed right with `ml-auto`, which also keeps the code
              exactly where it has always sat. A PIC that is not recorded adds
              nothing at all (see QueueContentGroup.picName). */}
          <div className="flex min-w-0 items-baseline gap-2">
            <FieldTitle className="font-mono text-base leading-none">
              {group.contentCode ?? '—'}
            </FieldTitle>
            {group.picName && (
              <span className="ml-auto min-w-0 truncate text-xs text-muted-foreground">
                {group.picName}
              </span>
            )}
          </div>
        </Field>

        {/* Chips beside the cover, in the fixed platform order, wrapping.

            Two classes here differ from the pattern, both forced by four chips
            in a pane the original never had to survive:

            - `max-w-xs` is dropped. It caps the group at 320px, and since the
              native chip is `w-full`, four of them became four full-width rows.
            - `gap-x-2` (8px) replaces `gap-4`, and it must be written
              explicitly: `FieldGroup` ships `gap-5` (20px), and `gap-y-3` alone
              only overrides the row gap — the 20px column gap stayed and was
              what wrapped the chips.

            At 8px the four chips need 312px in a 305px group, so the last one
            wraps to a second row. That is deliberate — legible spacing beats a
            cramped single row. `pt-2` leaves room for the corner marker, which
            overhangs each chip. */}
        <FieldGroup className="min-w-0 flex-row flex-wrap gap-x-2 gap-y-3 pt-2">
          {platformChips(group.rows).map(({ platform, row }) => (
            <PlatformChip key={platform} platform={platform} row={row} />
          ))}
        </FieldGroup>
      </div>
    </button>
  )
}
