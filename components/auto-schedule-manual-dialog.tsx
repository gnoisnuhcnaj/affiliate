'use client'

import { useEffect, useMemo, useState } from 'react'
import { useTouchedField } from '@/hooks/use-touched-field'
import { format } from 'date-fns'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { toast } from 'sonner'
import { AUTO_SCHEDULE_API } from '@/lib/api-paths'
import { detectPlatformByMarker, requireSafeLink } from '@/lib/link-validation'
import { toDatetimeLocalValue } from '@/lib/wib-time'
import { platformLogo } from '@/lib/platform-logo'
import { Pattern as MonthYearPicker } from './examples/c-calendar-26'
import type { StageKind } from '@/lib/publication-stages'

/** One active team member, as the PIC picker offers them. */
interface MemberOption {
  id: string
  name: string
  type: string
}

/**
 * Record — or correct — one stage of a publication done by hand.
 *
 * Each stage is recorded separately, because a main post can be published long
 * before its comment exists. Shopee's main record additionally carries the cart
 * confirmation, since a Shopee publication without its product cart earns
 * nothing.
 *
 * Validation follows the repo rule: the button is never disabled for an empty
 * form. Clicking marks `attempted` and shows a FieldError per missing field.
 */

export interface ManualTarget {
  rowId: string
  platform: string
  kind: StageKind
  /** Existing result URL, when correcting a stage already recorded. */
  resultUrl?: string | null
  resultAt?: string | null
  /**
   * Products whose cart must be confirmed, when this is a Shopee main record.
   * One entry per featured product — the operator ticks each item instead of
   * attesting "all" with one box (request 2026-09-23).
   */
  products?: Array<{ id: string; name: string; brand: string }>
}

/**
 * The dialog title for each stage, appended to the platform name.
 *
 * "Manual" is the word that matters to the operator — it is what the row's
 * menu item says, so the title now names the same action ("Shopee Manual
 * Posting") rather than describing the step in the abstract ("Postingan
 * utama", which is the stepper's label, not the action being taken).
 */
const TITLES: Record<StageKind, string> = {
  main: 'Manual Posting',
  comment: 'Manual Comment',
  cart: 'Manual Cart',
}

/**
 * Hour and minute options, zero-padded so they sort and compare as text.
 *
 * 24-hour clock, matching the WIB instants this app stores — 0–23 and 0–59.
 */
const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'))

/**
 * Put the selected value in the MIDDLE of an open list (2026-09-24).
 *
 * Radix scrolls it just into view with `block: "nearest"`, which for hour 18
 * in a 24-row list lands it at 92% of the way down — the operator opens the
 * hour list to check the current value and has to look at the very bottom
 * edge to find it. Centring says "this one" at a glance.
 *
 * Runs on `requestAnimationFrame` because Radix measures and scrolls inside
 * its own open animation; scrolling in the same tick would be overwritten by
 * that. Clamped to the scrollable range, since the first and last rows cannot
 * be centred without blank space appearing above or below them.
 */
function centreSelectedOption(container: HTMLElement | null): void {
  if (!container) return
  requestAnimationFrame(() => {
    const viewport = container.querySelector<HTMLElement>('[data-radix-select-viewport]')
    const selected = viewport?.querySelector<HTMLElement>('[data-state="checked"]')
    if (!viewport || !selected) return
    const max = viewport.scrollHeight - viewport.clientHeight
    const target = selected.offsetTop - (viewport.clientHeight - selected.offsetHeight) / 2
    viewport.scrollTop = Math.min(Math.max(target, 0), max)
  })
}

export function AutoScheduleManualDialog({
  target,
  onClose,
  onSaved,
}: {
  target: ManualTarget | null
  onClose: () => void
  onSaved: () => void
}) {
  const [url, setUrl] = useState('')
  // Date and time are separate fields (2026-09-24): one `datetime-local` made
  // both halves unreadable, and the operator types the day far more often than
  // the minute. Stored back as the single "YYYY-MM-DDTHH:mm" the API takes.
  const [publishedDate, setPublishedDate] = useState('')
  const [publishedTime, setPublishedTime] = useState('')
  // Ticked product ids for the cart confirmation. `null` when the dialog's
  // target carries no cart requirement — only a Shopee main record does.
  const [cartItems, setCartItems] = useState<Set<string> | null>(null)
  const [attempted, setAttempted] = useState(false)
  // Blur speaks up on a bad link; Simpan still forces the message (2026-09-24).
  // The two flags behind this live in hooks/use-touched-field.ts.
  const urlField = useTouchedField(setUrl)
  const [saving, setSaving] = useState(false)
  /**
   * Who recorded this stage (2026-10-01).
   *
   * Added with /uploaded's `PIC Post` / `PIC Komentar` columns: a publication
   * routinely has two different people on it — an engine posts, a person writes
   * the comment — so the two POCs live on the two things that were actually
   * done. Without this the stage recorded nobody and `PIC Komentar` was
   * permanently blank, which is not the same as "nobody did it".
   */
  const [picMemberId, setPicMemberId] = useState('')
  const [members, setMembers] = useState<MemberOption[]>([])

  // Re-seed when a different target opens, or a re-open would show the previous
  // stage's values as if they belonged to this one.
  useEffect(() => {
    if (!target) return
    setUrl(target.resultUrl ?? '')
    const seeded = target.resultAt ? target.resultAt : new Date().toISOString()
    const local = toDatetimeLocalValue(seeded)
    setPublishedDate(local.slice(0, 10))
    setPublishedTime(local.slice(11, 16))
    setCartItems(target.products ? new Set() : null)
    setAttempted(false)
    // The stored PIC of a re-recorded stage, when there is one. Re-recording
    // corrects a record, and silently blanking the person on it would be a
    // second correction nobody asked for.
    setPicMemberId('')
    urlField.reset()
  }, [target])

  // The team roster, for the PIC picker. Fetched once per dialog open rather
  // than per target: the list does not change while the dialog is up, and
  // /uploaded's two PIC columns read from the same roster.
  useEffect(() => {
    if (!target) return
    let alive = true
    void (async () => {
      try {
        const res = await fetch('/api/options?scope=content')
        if (!res.ok) return
        const data = await res.json()
        if (!alive) return
        setMembers(
          ((data.members ?? []) as Array<{ id: string; name: string; type: string; status: string }>)
            .filter((m) => m.status === 'active')
            .map((m) => ({ id: m.id, name: m.name, type: m.type })),
        )
      } catch {
        // The picker stays empty; the stage still records, just without a name.
      }
    })()
    return () => {
      alive = false
    }
  }, [target])

  // Re-centre whichever list Radix just opened (2026-09-24).
  //
  // The list is PORTALLED to <body>, so watching the Select element itself
  // would never see it appear; the observer watches the document and acts on
  // any list that transitions to open. The helper's own `requestAnimationFrame`
  // waits out Radix's open animation before measuring — scrolling in the same
  // tick would simply be overwritten by Radix's own scroll-to-selected.
  useEffect(() => {
    if (!target) return
    // Remember which list has already been centred. The observer watches the
    // whole document with `subtree`, so moving the highlight with the keyboard
    // or scrolling fires it again — and re-centring on each of those snapped
    // the list back to the middle the moment the operator tried to look at a
    // different hour. Once per LIST, not once per mutation.
    let centred: Element | null = null
    const observer = new MutationObserver(() => {
      const open = document.querySelector<HTMLElement>(
        '[data-slot="select-content"][data-state="open"]',
      )
      if (open && open !== centred) {
        centred = open
        centreSelectedOption(open)
      }
    })
    observer.observe(document.body, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [target])

  const isShopeeMain = target?.platform === 'shopee' && target?.kind === 'main'
  const cartProducts = isShopeeMain ? (target?.products ?? []) : []
  const logo = platformLogo(target?.platform)

  /**
   * The cart list grouped by brand, in the order brands first appear.
   *
   * A brandless product gets its own group rather than a shared blank heading,
   * so a missing brand in the registry cannot silently merge two vendors into
   * one list.
   */
  const cartGroups = (() => {
    const groups = new Map<string, typeof cartProducts>()
    for (const product of cartProducts) {
      const key = product.brand.trim() || 'Tanpa brand'
      const bucket = groups.get(key)
      if (bucket) bucket.push(product)
      else groups.set(key, [product])
    }
    return [...groups.entries()]
  })()

  /**
   * Why the link field is unhappy, or null when it is fine.
   *
   * One message, computed live, in the ORDER the rules apply — so the field
   * explains itself while typing instead of waiting for a round trip. The
   * shape rules come from the server's own `requireSafeLink`, imported rather
   * than copied: when the client re-implemented only "wrong platform", a bad
   * link passed the form, POSTed, and came back as a toast.
   */
  const urlError = (() => {
    if (!target) return null
    const shapeError = requireSafeLink(url)
    if (shapeError) return shapeError
    // Substring match, not a domain list (2026-09-24): Shopee appears as
    // .co.id, .com, a country domain, a Tokopedia storefront, or its own
    // shp.ee shortener. Only a link that NAMES another platform is refused;
    // one that names none (bit.ly) simply has no claim either way.
    const detected = detectPlatformByMarker(url)
    if (detected !== null && detected !== target.platform) {
      return `Link harus berasal dari ${target.platform}`
    }
    return null
  })()

  const filled = {
    url: url.trim().length > 0 && urlError === null,
    date: publishedDate.trim().length > 0,
    time: publishedTime.trim().length > 0,
    cart: !isShopeeMain || (cartItems?.size ?? 0) === cartProducts.length,
  }
  // The verdict is always live; this decides when the operator may see it.
  const showUrlError = urlField.show(urlError, attempted)
  const valid = filled.url && filled.date && filled.time && filled.cart
  const publishedAt = `${publishedDate}T${publishedTime}`

  // The two Selects read and write ONE stored "HH:mm" string; this is the
  // split between them.
  //
  // Radix Select refuses an empty string as an item value, so each half is
  // passed `undefined` when unchosen — that renders the placeholder instead of
  // a blank row, and it is why a half-picked time must not be written back as
  // "":30" or "14:".
  const hourValue = publishedTime.slice(0, 2) || undefined
  const minuteValue = publishedTime.slice(3, 5) || undefined

  /**
   * The stored "YYYY-MM-DD" back into a Date for the calendar.
   *
   * Parsed as UTC midnight rather than local midnight on purpose: `new Date("2026-09-19")`
   * is UTC, and in any zone west of Greenwich that renders as the 18th in WIB.
   */
  const selectedDate = useMemo(() => {
    if (!filled.date) return undefined
    const parsed = new Date(`${publishedDate}T00:00:00Z`)
    return Number.isNaN(parsed.getTime()) ? undefined : parsed
  }, [publishedDate, filled.date])

  const save = async () => {
    if (!target) return
    if (!valid) {
      setAttempted(true)
      return
    }
    setSaving(true)
    try {
      const res = await fetch(`${AUTO_SCHEDULE_API}/report-manual`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          queueId: target.rowId,
          stage: target.kind,
          url: url.trim(),
          publishedAt: publishedAt.trim(),
          // Written onto the STAGE (`recordedByMemberId`), so /uploaded's
          // `PIC Komentar` has a person to print. The route already accepted
          // this field — the dialog was the half that never sent it.
          ...(picMemberId ? { picMemberId } : {}),
          ...(isShopeeMain ? { cartConfirmed: true } : {}),
        }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null
        toast.error(data?.error ?? 'Gagal mencatat hasil')
        return
      }
      onSaved()
    } catch {
      toast.error('Gagal mencatat hasil')
    } finally {
      setSaving(false)
    }
  }

  const correcting = Boolean(target?.resultUrl)

  /**
   * "{Platform} Manual Posting" — the platform first, then the action, which is
   * what the row menu called it.
   *
   * Correcting an existing record says so: the operator picked "Perbaiki" from
   * the same menu, and the form is otherwise identical, so a plain title would
   * read as a second publication.
   */
  const dialogTitle = !target
    ? ''
    : `${target.platform[0].toUpperCase()}${target.platform.slice(1)} ${TITLES[target.kind]}` +
      (correcting ? ' (koreksi)' : '')

  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && onClose()}>
      {/* Above the Workspace, not beside it.
          The Workspace is itself a modal Dialog whose portalled container is
          appended to <body> LATER than this one (it mounts when the card is
          selected, this dialog only once "Manual" is picked), and both sit at
          z-50. At equal z-index the later sibling paints on top, so the
          Workspace covered this form completely — it looked like clicking
          "Manual" did nothing.
          This dialog is reachable only from inside the Workspace, so it always
          has to win. */}
      <DialogContent className="z-[60]">
        {/* The logo names the shop the record is about, so it sits with the
            title rather than inside the link field — the field is for typing,
            and the title is what the eye lands on first. */}
        <DialogTitle className="flex items-center gap-2">
          {logo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt="" aria-hidden className="size-5 shrink-0" />
          )}
          {dialogTitle}
        </DialogTitle>
        {/* Nothing here: the form says what it wants, and a paragraph about
            recording work done by hand only repeated the button that opened
            this (removed 2026-09-24). `DialogDescription` is kept but empty so
            the primitive keeps its aria wiring. */}
        <DialogDescription className="sr-only">
          {correcting ? 'Memperbaiki catatan yang sudah tercatat.' : 'Mencatat hasil yang sudah kamu kerjakan sendiri.'}
        </DialogDescription>

        {/* An empty line between the title and the first field, so the title
            reads as its own block instead of a label for the link field
            (requested 2026-09-24). */}
        <div className="h-2" aria-hidden />

        <FieldGroup>
          <Field data-invalid={showUrlError}>
            <FieldLabel>Link {target?.kind === 'comment' ? 'komentar' : 'postingan'}</FieldLabel>
            <div className="relative">
              <Input
                value={url}
                onChange={(e) => urlField.handlers.onChange(e.target.value)}
                onBlur={urlField.handlers.onBlur}
                placeholder={target ? `link ${target.platform}...` : 'link...'}
                aria-invalid={showUrlError}
                id="manual-url"
              />
            </div>
            {showUrlError && <FieldError>{urlError}</FieldError>}
          </Field>

          {/* Date and time side by side, time on the right (2026-09-24). The
              date is the ReUI month/year picker rather than a native input:
              a native date field puts the year last and buries it behind three
              more clicks, and this form is mostly corrections to records made
              months ago. */}
          {/* Date gets the wide column; the time column is only as wide as two
              two-digit numbers need (2026-09-24) — the Selects were each
              squeezed to 76px in a half-width column, and "23" is not a value
              that deserves a resize handle. */}
          <div className="grid grid-cols-[1fr_auto] gap-6">
            <Field data-invalid={attempted && !filled.date}>
              <FieldLabel htmlFor="manual-date">Tanggal</FieldLabel>
              <MonthYearPicker
                id="manual-date"
                date={selectedDate}
                onSelect={(next) => {
                  if (!next) return
                  setPublishedDate(format(next, 'yyyy-MM-dd'))
                  // Picking a day when the form was never filled in must not
                  // silently move the clock — the time was seeded when the
                  // dialog opened and belongs to that moment, not to the pick.
                }}
                invalid={attempted && !filled.date}
              />
              {attempted && !filled.date && <FieldError>Tanggal wajib diisi</FieldError>}
            </Field>
            <Field data-invalid={attempted && !filled.time}>
              <FieldLabel>Jam</FieldLabel>
              {/* Two lists, not a native time input (2026-09-24): the native
                  control is a spinner pair with no visible options, so
                  "14.30" had to be typed blind. Hour 0–23 and minute 0–59,
                  each readable in one glance. */}
              <div className="grid grid-cols-2 gap-2">
                <Select
                  value={hourValue}
                  onValueChange={(v) => setPublishedTime(`${v}:${minuteValue ?? '00'}`)}
                >
                  <SelectTrigger
                    id="manual-hour"
                    aria-label="Jam"
                    aria-invalid={attempted && !filled.time}
                    className="w-16"
                  >
                    <SelectValue placeholder="--" />
                  </SelectTrigger>
                  {/* z-[70] like the calendar: the shared SelectContent ships
                      z-50 while this form is z-[60] to clear the Workspace, so
                      the list painted UNDERNEATH the form and every click below
                      the dialog's bottom edge landed on the Workspace instead. */}
                  {/* side="top", not Radix's automatic choice (2026-09-24): the trigger sits
                      low in the form, so Radix opened the list DOWNWARD and it
                      hung out below the dialog - out of the card that opened
                      it. max-h-44 is sized to the gap between the trigger and
                      the dialog's top edge, so a 24-hour list fits above
                      without spilling out of the card. */}
                  <SelectContent
                    side="top"
                    align="start"
                    className="z-[70] min-w-16 max-h-44 [&>[data-slot=select-scroll-up-button]]:hidden [&>[data-slot=select-scroll-down-button]]:hidden"
                  >
                    {HOURS.map((h) => (
                      <SelectItem
                        key={h}
                        value={h}
                        showIndicator={false}
                        className="justify-center data-[state=checked]:bg-accent data-[state=checked]:font-semibold"
                      >
                        {h}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={minuteValue}
                  onValueChange={(v) => setPublishedTime(`${hourValue ?? '00'}:${v}`)}
                >
                  <SelectTrigger
                    id="manual-time"
                    aria-label="Menit"
                    aria-invalid={attempted && !filled.time}
                    className="w-16"
                  >
                    <SelectValue placeholder="--" />
                  </SelectTrigger>
                  {/* side="top", not Radix's automatic choice (2026-09-24): the trigger sits
                      low in the form, so Radix opened the list DOWNWARD and it
                      hung out below the dialog - out of the card that opened
                      it. max-h-44 is sized to the gap between the trigger and
                      the dialog's top edge, so a 24-hour list fits above
                      without spilling out of the card. */}
                  <SelectContent
                    side="top"
                    align="start"
                    className="z-[70] min-w-16 max-h-44 [&>[data-slot=select-scroll-up-button]]:hidden [&>[data-slot=select-scroll-down-button]]:hidden"
                  >
                    {MINUTES.map((m) => (
                      <SelectItem
                        key={m}
                        value={m}
                        showIndicator={false}
                        className="justify-center data-[state=checked]:bg-accent data-[state=checked]:font-semibold"
                      >
                        {m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {attempted && !filled.time && <FieldError>Jam wajib diisi</FieldError>}
            </Field>
          </div>

          {isShopeeMain && (
            <Field data-invalid={attempted && !filled.cart}>
              <FieldLabel>Keranjang produk</FieldLabel>
              {/* Grouped by brand (2026-09-24): a Content often carries several
                  products from one brand, and a flat list made "which one did I
                  miss?" a scan of every line. Brandless products keep their own
                  group rather than being filed under a blank heading. */}
              <div className="flex flex-col gap-3">
                {cartGroups.map(([brand, items]) => (
                  <div key={brand} className="flex flex-col gap-1.5">
                    <p className="text-xs font-medium text-muted-foreground">{brand}</p>
                    {/* Wraps to the next row only when a name no longer fits
                        (2026-09-24): a strict two-column grid split "Aluna Top"
                        and "Row Pants" onto separate rows because the second
                        column started where the first ended, leaving the row
                        half empty. */}
                    <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                      {items.map((product) => {
                        const checked = cartItems?.has(product.id) ?? false
                        return (
                          <div key={product.id} className="flex items-center gap-2">
                            <Checkbox
                              id={`manual-cart-${product.id}`}
                              checked={checked}
                              onCheckedChange={(v) =>
                                setCartItems((prev) => {
                                  const next = new Set(prev ?? [])
                                  if (v === true) next.add(product.id)
                                  else next.delete(product.id)
                                  return next
                                })
                              }
                            />
                            <FieldLabel htmlFor={`manual-cart-${product.id}`} className="font-normal">
                              {product.name}
                            </FieldLabel>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
              {attempted && !filled.cart && (
                <FieldError>Semua produk harus dicentang</FieldError>
              )}
            </Field>
          )}

          {/* Who recorded this stage. Optional, never gated: an unnamed stage is
              still a true record, and demanding a name would block the very
              thing this dialog exists for. It just leaves `PIC Komentar`
              without a name to print. */}
          <Field>
            <FieldLabel>PIC</FieldLabel>
            <Select value={picMemberId || undefined} onValueChange={setPicMemberId}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Pilih anggota team" />
              </SelectTrigger>
              <SelectContent>
                {members.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.name}
                    {m.type === 'agent' ? ' · Agent' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {members.length === 0 && (
              <p className="text-xs text-muted-foreground">Belum ada anggota team aktif — daftarkan di /Team.</p>
            )}
          </Field>
        </FieldGroup>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button onClick={() => void save()} disabled={saving}>
            Simpan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
