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
import { ACCOUNTS_API, AUTO_SCHEDULE_BACKFILL_API } from '@/lib/api-paths'
import { samePlatform, toAccountOptions, type PickerAccountOption } from '@/lib/account-options'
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

/** The same value with a different clock, so a pick never touches the date. */
function withTime(value: string, hour: string, minute: string): string {
  return `${value.split('T')[0] ?? ''}T${hour}:${minute}`
}

/**
 * Fill in the TikTok publication an old Content is missing.
 *
 * This is how the backlog drains: old Content predates the TikTok link being
 * part of the form, so it has no TikTok Unggahan — and Auto Schedule copies FROM
 * that publication, making the Content invisible to the queue until this is done.
 *
 * Opened from the Workspace list, where each Content still owing a TikTok
 * publication carries a mark — the same backlog the old /auto-schedule page
 * listed in a card at the bottom, now reachable from the Content itself.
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
  const [accounts, setAccounts] = useState<PickerAccountOption[]>([])
  const [accountId, setAccountId] = useState('')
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
  const accountField = useTouchedField(setAccountId)
  const linkField = useTouchedField(setLink)
  // The cart is a checkbox group driven straight into `cartItems`, so the hook
  // is used for its flags alone — `markTouched` on the first tick, never
  // `handlers`, and a no-op setter so the signature is satisfied.
  const cartField = useTouchedField(() => {})
  const { reset: resetAccountField } = accountField
  const { reset: resetLinkField } = linkField
  const { reset: resetCartField } = cartField

  useEffect(() => {
    if (!entry) return
    setAccountId('')
    setLink('')
    setUploadedAt(nowDatetimeLocal())
    setCartItems(new Set())
    setAttempted(false)
    resetAccountField()
    resetLinkField()
    resetCartField()
  }, [entry, resetAccountField, resetLinkField, resetCartField])

  useEffect(() => {
    if (!entry) return
    void (async () => {
      try {
        const res = await fetch(ACCOUNTS_API)
        if (!res.ok) return
        const data = (await res.json()) as { accounts?: Array<{ id: string; username: string; platform: string; archivedAt: string | null }> }
        setAccounts(toAccountOptions((data.accounts ?? []).filter((a) => samePlatform(a.platform, 'tiktok'))))
      } catch {
        // The picker is an aid; a failed fetch must not block the form.
      }
    })()
  }, [entry])

  const products = entry?.products ?? []
  const [hourValue, minuteValue] = (uploadedAt.split('T')[1] ?? '--:--').split(':')
  const selectedDate = useMemo(() => dateOf(uploadedAt), [uploadedAt])
  const filled = {
    account: accountId !== '',
    link: link.trim().length > 0,
    // The clock is seeded when the dialog opens, so it is filled unless the
    // operator cleared it — same two flags the Manual dialog checks.
    date: (uploadedAt.split('T')[0] ?? '') !== '',
    time: hourValue !== '--' && minuteValue !== '--',
    cart: products.length === 0 || products.every((p) => cartItems.has(p.id)),
  }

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
        <DialogTitle className="flex items-center gap-2">
          {logo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt="" aria-hidden className="size-5 shrink-0" />
          )}
          Isi unggahan TikTok
        </DialogTitle>
        <DialogDescription>
          Catat unggahan TikTok Content ini supaya bisa disalin ke platform lain.
        </DialogDescription>

        <FieldGroup>
          <Field data-invalid={accountField.invalid(!filled.account, attempted)}>
            <FieldLabel>Akun TikTok</FieldLabel>
            <Select
              value={accountId || undefined}
              onValueChange={(value) => {
                accountField.handlers.onChange(value)
                // No typing phase here, so `handlers.onBlur` could never fire:
                // `edited` only turns true within this tick. The pick itself is
                // the completion.
                accountField.markTouched()
              }}
            >
              <SelectTrigger className="w-full" aria-invalid={accountField.invalid(!filled.account, attempted)}>
                <SelectValue placeholder="Pilih akun TikTok" />
              </SelectTrigger>
              <SelectContent>
                {accounts.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {accountField.show(!filled.account, attempted) && (
              <FieldError>Akun TikTok wajib dipilih</FieldError>
            )}
          </Field>

          <Field data-invalid={linkField.invalid(!filled.link, attempted)}>
            <FieldLabel htmlFor="backfill-link">Link TikTok</FieldLabel>
            <Input
              id="backfill-link"
              value={link}
              onChange={(e) => linkField.handlers.onChange(e.target.value)}
              onBlur={linkField.handlers.onBlur}
              placeholder="Tempel URL postingan TikTok..."
              aria-invalid={linkField.invalid(!filled.link, attempted)}
            />
            {linkField.show(!filled.link, attempted) && <FieldError>Link TikTok wajib diisi</FieldError>}
          </Field>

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
                  onValueChange={(v) => setUploadedAt(withTime(uploadedAt, v, minuteValue ?? '00'))}
                >
                  <SelectTrigger id="backfill-hour" aria-label="Jam" className="w-16" aria-invalid={attempted && !filled.time}>
                    <SelectValue placeholder="--" />
                  </SelectTrigger>
                  <SelectContent>
                    {HOURS.map((h) => (
                      <SelectItem key={h} value={h}>
                        {h}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={minuteValue}
                  onValueChange={(v) => setUploadedAt(withTime(uploadedAt, hourValue ?? '00', v))}
                >
                  <SelectTrigger id="backfill-minute" aria-label="Menit" className="w-16">
                    <SelectValue placeholder="--" />
                  </SelectTrigger>
                  <SelectContent>
                    {MINUTES.map((m) => (
                      <SelectItem key={m} value={m}>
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
