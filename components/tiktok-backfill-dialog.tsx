'use client'

import { useEffect, useMemo, useState } from 'react'
import { useTouchedField } from '@/hooks/use-touched-field'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { platformLogo } from '@/lib/platform-logo'
import { detectPlatformByMarker, requireSafeLink } from '@/lib/link-validation'
import { normalizeUsername } from '@/lib/auto-schedule'
import { ACCOUNTS_API, AUTO_SCHEDULE_BACKFILL_API } from '@/lib/api-paths'
import { samePlatform, toAccountOptions } from '@/lib/account-options'
import { toDatetimeLocalValue } from '@/lib/wib-time'
import { Pattern as MonthYearPicker } from './examples/c-calendar-26'
import type { BacklogEntry } from './auto-schedule-types'

/** "Now" as a `datetime-local` value, in WIB. */
function nowDatetimeLocal(): string {
  return toDatetimeLocalValue(new Date().toISOString())
}

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'))

/** The `HH:mm` half of a `datetime-local` value, or `--:--`. */
function timeOfDay(value: string): string {
  return value.split('T')[1] ?? ''
}

/** The date half, for the month picker. */
function dateOf(value: string): Date | undefined {
  const day = value.split('T')[0]
  if (!day) return undefined
  const parsed = new Date(`${day}T00:00:00`)
  return Number.isNaN(parsed.getTime()) ? undefined : parsed
}

/** The trigger's placeholder is `--`; that is an empty field, not a value. */
function chosen(part: string | undefined, fallback: string): string {
  return part === undefined || part === '--' ? fallback : part
}

/** The same value with a different clock, so a pick never touches the date. */
function withTime(value: string, hour: string, minute: string): string {
  return `${value.split('T')[0] ?? ''}T${hour}:${minute}`
}

/**
 * Record — or correct — one TikTok post done by hand.
 *
 * The form of it is the Manual dialog on every other platform, deliberately:
 * same title shape, same date + clock, same cart attestation. It used to be a
 * form of its own with an Akun picker and a paragraph about why the record
 * exists (2026-09-26).
 *
 * Opened from the TikTok row's Post menu in the Workspace. There is no Akun
 * field: the handle the Content already posts as decides it, and the registry
 * holds one row per platform, so there is exactly one Akun it can be. Asking
 * again would only give the form a second opinion about an identity the panel
 * had already settled (2026-09-26).
 *
 * Validation follows the repo rule: submitting an incomplete form is allowed and
 * shows a FieldError per missing field, rather than disabling the button. Blur
 * reveals each message early (2026-09-24).
 */
export function TiktokBackfillDialog({
  entry,
  onClose,
  onSaved,
}: {
  entry: BacklogEntry | null
  onClose: () => void
  onSaved: () => void
}) {
  /**
   * The Akun id for the handle this Content already posts as, or '' when no
   * handle is set or none of that name exists in the registry. Derived rather
   * than asked (2026-09-26): the Account field above chose the identity, and a
   * second picker could only ever disagree with it.
   */
  const [accountId, setAccountId] = useState('')
  /** False while the registry is still loading, so we do not report 'no account' too early. */
  const [resolved, setResolved] = useState(false)
  const [link, setLink] = useState('')
  const [uploadedAt, setUploadedAt] = useState(nowDatetimeLocal())
  // Ticked product ids for the cart confirmation. Empty when the Content
  // carries no products — the section hides and no attestation is sent.
  const [cartItems, setCartItems] = useState<Set<string>>(new Set())
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)

  // Blur reveals the problem, submit still forces it (2026-09-24). The account
  // and cart are picked rather than typed, so they use `markTouched` — a
  // deliberate pick IS the completion, and there is no typing phase to blur
  // out of. `reset` is destructured because the hook returns a fresh object
  // every render, so depending on `accountField` itself would re-run the reset
  // effect below on every keystroke.
  const linkField = useTouchedField(setLink)
  // The cart is a checkbox group driven straight into `cartItems`, so the hook
  // is used for its flags alone — `markTouched` on the first tick, never
  // `handlers`, and a no-op setter so the signature is satisfied.
  const cartField = useTouchedField(() => {})
  const { reset: resetLinkField } = linkField
  const { reset: resetCartField } = cartField

  useEffect(() => {
    if (!entry) return
    setLink('')
    setUploadedAt(nowDatetimeLocal())
    setCartItems(new Set())
    setResolved(false)
    setAttempted(false)
    resetLinkField()
    resetCartField()
  }, [entry, resetLinkField, resetCartField])

  useEffect(() => {
    if (!entry) return
    void (async () => {
      try {
        const res = await fetch(ACCOUNTS_API)
        if (!res.ok) return
        const data = (await res.json()) as { accounts?: Array<{ id: string; username: string; platform: string; archivedAt: string | null }> }
        const tiktok = toAccountOptions((data.accounts ?? []).filter((a) => samePlatform(a.platform, 'tiktok')))
        // The Akun is FOUND, not chosen: the handle is the one the Content
        // already posts as, and the registry holds it once per platform, so
        // there is exactly one row it can be. `normalizeUsername` folds the
        // platform's `@` convention away — TikTok and Threads write the same
        // handle two different ways, and comparing raw found nothing.
        const wanted = normalizeUsername(entry.accountUsername ?? '')
        setAccountId(wanted === '' ? '' : (tiktok.find((a) => normalizeUsername(a.name) === wanted)?.id ?? ''))
        setResolved(true)
      } catch {
        // A failed registry read must not block the form; `accountId` stays ''
        // and the field below says the Akun is missing.
        setResolved(true)
      }
    })()
  }, [entry])

  const products = entry?.products ?? []
  const [hourValue, minuteValue] = (uploadedAt.split('T')[1] ?? '--:--').split(':')
  const selectedDate = useMemo(() => dateOf(uploadedAt), [uploadedAt])
  /**
   * The link's verdict, live and in the order the rules apply.
   *
   * The same two rules the Manual dialog applies, imported rather than copied:
   * when the client re-implemented only "wrong platform", a bad link passed the
   * form, POSTed, and came back as a toast. A Shopee link pasted here now says
   * so while it is being typed (2026-09-26).
   */
  const linkError = (() => {
    const shapeError = requireSafeLink(link)
    if (shapeError) return shapeError
    const detected = detectPlatformByMarker(link)
    if (detected !== null && detected !== 'tiktok') return 'Link harus berasal dari tiktok'
    return null
  })()
  const filled = {
    account: accountId !== '',
    link: link.trim().length > 0 && linkError === null,
    // The clock is seeded when the dialog opens, so it is filled unless the
    // operator cleared it — same two flags the Manual dialog checks.
    date: (uploadedAt.split('T')[0] ?? '') !== '',
    time: hourValue !== '--' && minuteValue !== '--',
    cart: products.length === 0 || products.every((p) => cartItems.has(p.id)),
  }
  const showLinkError = linkField.show(linkError, attempted)

  const save = async () => {
    if (!entry) return
    if (!filled.account || !filled.link || !filled.date || !filled.time || !filled.cart) {
      setAttempted(true)
      return
    }
    setSaving(true)
    try {
      const res = await fetch(AUTO_SCHEDULE_BACKFILL_API, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          contentId: entry.contentId,
          accountId,
          link: link.trim(),
          uploadedAt,
          ...(products.length > 0 ? { cartConfirmed: true } : {}),
        }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null
        toast.error(data?.error ?? 'Gagal mencatat unggahan TikTok')
        return
      }
      onSaved()
    } catch {
      toast.error('Gagal mencatat unggahan TikTok')
    } finally {
      setSaving(false)
    }
  }

  const logo = platformLogo('tiktok')

  return (
    <Dialog open={entry !== null} onOpenChange={(open) => !open && onClose()}>
      {/* `z-[60]` and the logo in the title are what the Manual dialog on every
          other platform already does. This dialog is reachable from the TikTok
          row's Post menu, which sits inside a Dialog already — without the z the
          backdrop paints over it and clicking "Manual" appears to do nothing
          (the exact failure recorded 2026-09-24 for this form). Same shape, same
          stacking: one form, one look, whatever platform it is recording. */}
      <DialogContent className="z-[60]">
        {/* The logo names the shop the record is about, so it sits with the title
            rather than inside the link field — the field is for typing, and the
            title is what the eye lands on first. */}
        {/* "Manual Posting", not "Isi unggahan TikTok" (2026-09-26). The row
            this opens from already says TikTok, and the other three platforms
            name their dialog the same way — so the old title made the one form
            that a different kind of form, and said "Isi" where the others say
            "Manual". */}
        <DialogTitle className="flex items-center gap-2">
          {logo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt="" aria-hidden className="size-5 shrink-0" />
          )}
          TikTok Manual Posting
        </DialogTitle>
        {/* Nothing here: the form says what it wants. The old paragraph explained
            what the record was FOR, which the panel below already shows by
            asking the same question. `DialogDescription` stays, empty, so the
            primitive keeps its aria wiring (same call as the Manual dialog). */}
        <DialogDescription className="sr-only">
          Mencatat hasil yang sudah kamu kerjakan sendiri.
        </DialogDescription>

        {/* The same empty line the Manual dialog puts here (2026-09-27). The
            `sr-only` description above is invisible to the eye, so it gives the
            title NO separation at all and the first field read as the title's
            label. This is that space, and it is why the two dialogs look
            different. */}
        <div className="h-2" aria-hidden />

        <FieldGroup>
          {/* The link, and the only field the operator has to think about: the
              Akun is already decided by the Content's handle, and the date and
              clock are seeded (2026-09-26). */}
          <Field data-invalid={linkField.invalid(linkError, attempted)}>
            <FieldLabel htmlFor="backfill-link">Link TikTok</FieldLabel>
            <Input
              id="backfill-link"
              value={link}
              onChange={(e) => linkField.handlers.onChange(e.target.value)}
              onBlur={linkField.handlers.onBlur}
              placeholder="tiktok.com/@akunmu/video/..."
              aria-invalid={linkField.invalid(linkError, attempted)}
            />
            {/* The format verdict outranks "wajib diisi": a pasted Shopee link
                IS filled, and telling the operator it is missing while also
                calling it the wrong platform would be two complaints about one
                thing. */}
            {showLinkError && linkError ? (
              <FieldError>{linkError}</FieldError>
            ) : (
              linkField.show(!filled.link, attempted) && <FieldError>Link TikTok wajib diisi</FieldError>
            )}
          </Field>

          {/* Why there is no Akun picker (2026-09-26). Only shown when the
              handle is missing or names no TikTok Akun — otherwise this would
              be a control explaining itself for no reason, which is the noise
              the old paragraph was. */}
          {attempted && !accountId && resolved && (
            <FieldError>
              {entry?.accountUsername
                ? `Belum ada Akun TikTok dengan username ${entry.accountUsername}. Daftarkan dulu di halaman Akun.`
                : 'Pilih username di atas Caption terlebih dahulu.'}
            </FieldError>
          )}

          {/* Tanggal and Jam as SEPARATE controls, the way the Manual dialog on
              every other platform already does it (2026-09-26). A single
              `datetime-local` asks the operator to find a clock inside a
              calendar widget, and the date half of it is a native picker that
              puts the year last and buries it behind three more clicks.

              A clock, not just a day — the recorded time is what the step
              subtitles print, and a day-only value can only ever render as
              midnight. Seeded in WIB, because the operator types a Jakarta
              wall clock. */}
          <div className="grid grid-cols-[1fr_auto] gap-6">
            <Field data-invalid={attempted && !filled.date}>
              <FieldLabel htmlFor="backfill-date">Tanggal</FieldLabel>
              <MonthYearPicker
                id="backfill-date"
                date={selectedDate}
                onSelect={(next) => {
                  if (!next) return
                  // Only the DAY moves: the clock belongs to the moment the
                  // dialog opened, not to whichever day is picked later.
                  setUploadedAt(`${format(next, 'yyyy-MM-dd')}T${timeOfDay(uploadedAt)}`)
                }}
                invalid={attempted && !filled.date}
              />
              {attempted && !filled.date && <FieldError>Tanggal wajib diisi</FieldError>}
            </Field>
            <Field data-invalid={attempted && !filled.time}>
              <FieldLabel>Jam</FieldLabel>
              {/* Two lists, not a native time input — the same call the Manual
                  dialog makes: the native control is a spinner pair with no
                  visible options, so "14.30" had to be typed blind. */}
              <div className="grid grid-cols-2 gap-2">
                <Select
                  value={hourValue}
                  onValueChange={(v) => setUploadedAt(withTime(uploadedAt, v, chosen(minuteValue, '00')))}
                >
                  <SelectTrigger id="backfill-hour" aria-label="Jam" className="w-16" aria-invalid={attempted && !filled.time}>
                    <SelectValue placeholder="--" />
                  </SelectTrigger>
                  {/* Every class here is load-bearing, copied from the Manual
                      dialog's own hour/minute lists rather than re-derived
                      (2026-09-26):

                      - `side="top"` — the trigger sits low in this dialog, so
                        Radix's automatic choice opened the list DOWNWARD and it
                        hung out below the card that opened it.
                      - `z-[70]` — the shared SelectContent ships z-50, and this
                        form is z-[60] to clear the Workspace, so a plain list
                        renders BEHIND the dialog it belongs to.
                      - `max-h-44` — sized so a 24-hour list fits above without
                        spilling out of the card.
                      - hiding the scroll arrows — 24 items with arrows at the
                        edges reads as a spinner, not a list.
                      - `justify-center` + a bolded checked item — the values are
                        two digits, so a checkmark on the right leaves them
                        floating; centring and weight say "selected" instead.
                      - `showIndicator={false}` — the space that checkmark
                        reserves, now unused. */}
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
                  onValueChange={(v) => setUploadedAt(withTime(uploadedAt, chosen(hourValue, '00'), v))}
                >
                  <SelectTrigger id="backfill-minute" aria-label="Menit" className="w-16">
                    <SelectValue placeholder="--" />
                  </SelectTrigger>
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
            </Field>
          </div>

          {products.length > 0 && (
            <Field data-invalid={cartField.invalid(!filled.cart, attempted)}>
              <FieldLabel>Keranjang produk</FieldLabel>
              {/* One tick per product, matching the Shopee manual dialog (request
                  2026-09-23): the operator confirms each item they put in the
                  TikTok cart, and an unticked name says WHICH item is missing. */}
              <div className="flex flex-col gap-2">
                {products.map((product) => {
                  const checked = cartItems.has(product.id)
                  return (
                    <div key={product.id} className="flex items-start gap-2">
                      <Checkbox
                        id={`backfill-cart-${product.id}`}
                        checked={checked}
                        onCheckedChange={(v) => {
                          setCartItems((prev) => {
                            const next = new Set(prev)
                            if (v === true) next.add(product.id)
                            else next.delete(product.id)
                            return next
                          })
                          // Ticking is the whole interaction, so the group counts
                          // as touched from the first tick — no blur to wait for.
                          cartField.markTouched()
                        }}
                      />
                      <FieldLabel htmlFor={`backfill-cart-${product.id}`} className="font-normal">
                        {product.name}
                      </FieldLabel>
                    </div>
                  )
                })}
              </div>
              {cartField.show(!filled.cart, attempted) && (
                <FieldError>Semua produk harus dicentang</FieldError>
              )}
            </Field>
          )}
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
