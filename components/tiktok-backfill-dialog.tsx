'use client'

import { useEffect, useState } from 'react'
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
import { toast } from 'sonner'
import { ACCOUNTS_API, AUTO_SCHEDULE_BACKFILL_API } from '@/lib/api-paths'
import { samePlatform, toAccountOptions, type PickerAccountOption } from '@/lib/account-options'
import { toDatetimeLocalValue } from '@/lib/wib-time'
import type { BacklogEntry } from './auto-schedule-types'

/** "Now" as a `datetime-local` value, in WIB. */
function nowDatetimeLocal(): string {
  return toDatetimeLocalValue(new Date().toISOString())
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
  const filled = {
    account: accountId !== '',
    link: link.trim().length > 0,
    cart: products.length === 0 || products.every((p) => cartItems.has(p.id)),
  }

  const save = async () => {
    if (!entry) return
    if (!filled.account || !filled.link || !filled.cart) {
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

  return (
    <Dialog open={entry !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle>Isi unggahan TikTok</DialogTitle>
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

          {/* A clock, not just a day — the recorded time is what the step
              subtitles print, and a day-only value can only ever render as
              midnight. Seeded in WIB, because the operator types a Jakarta
              wall clock. */}
          <Field>
            <FieldLabel htmlFor="backfill-date">Tanggal &amp; jam (WIB)</FieldLabel>
            <Input
              id="backfill-date"
              type="datetime-local"
              value={uploadedAt}
              onChange={(e) => setUploadedAt(e.target.value)}
            />
          </Field>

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
