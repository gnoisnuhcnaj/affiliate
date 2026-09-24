'use client'

import { useEffect, useState } from 'react'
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
import { toast } from 'sonner'
import { AUTO_SCHEDULE_API } from '@/lib/api-paths'
import { detectPlatform } from '@/lib/api-unggahan'
import { toDatetimeLocalValue } from '@/lib/wib-time'
import type { StageKind } from '@/lib/publication-stages'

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
  products?: Array<{ id: string; name: string }>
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
  const [publishedAt, setPublishedAt] = useState('')
  // Ticked product ids for the cart confirmation. `null` when the dialog's
  // target carries no cart requirement — only a Shopee main record does.
  const [cartItems, setCartItems] = useState<Set<string> | null>(null)
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)

  // Re-seed when a different target opens, or a re-open would show the previous
  // stage's values as if they belonged to this one.
  useEffect(() => {
    if (!target) return
    setUrl(target.resultUrl ?? '')
    setPublishedAt(target.resultAt ? toDatetimeLocalValue(target.resultAt) : toDatetimeLocalValue(new Date().toISOString()))
    setCartItems(target.products ? new Set() : null)
    setAttempted(false)
  }, [target])

  const isShopeeMain = target?.platform === 'shopee' && target?.kind === 'main'
  const cartProducts = isShopeeMain ? (target?.products ?? []) : []

  /**
   * The link's platform mismatch, live — the same gate the server applies
   * (recordManualStage): a host that clearly belongs to another platform is
   * refused before submit, while unrecognized hosts (shp.ee, bit.ly) pass so a
   * pasted shortener still works. Both stages are gated: the comment goes out
   * through the same identity as the post.
   */
  const urlMismatch = (() => {
    if (!target || url.trim().length === 0) return false
    try {
      const parsed = new URL(url.trim())
      if (parsed.protocol !== 'https:') return false
    } catch {
      return false
    }
    const detected = detectPlatform(url.trim())
    return detected !== null && detected !== target.platform
  })()

  const filled = {
    url: url.trim().length > 0 && !urlMismatch,
    time: publishedAt.trim().length > 0,
    cart: !isShopeeMain || (cartItems?.size ?? 0) === cartProducts.length,
  }
  const valid = filled.url && filled.time && filled.cart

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
        <DialogTitle>{dialogTitle}</DialogTitle>
        {/* Nothing here: the form says what it wants, and a paragraph about
            recording work done by hand only repeated the button that opened
            this (removed 2026-09-24). `DialogDescription` is kept but empty so
            the primitive keeps its aria wiring. */}
        <DialogDescription className="sr-only">
          {correcting ? 'Memperbaiki catatan yang sudah tercatat.' : 'Mencatat hasil yang sudah kamu kerjakan sendiri.'}
        </DialogDescription>

        <FieldGroup>
          <Field data-invalid={attempted && !filled.url}>
            <FieldLabel>Link {target?.kind === 'comment' ? 'komentar' : 'postingan'}</FieldLabel>
            <Input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://..."
              aria-invalid={attempted && !filled.url}
              id="manual-url"
            />
            {attempted && url.trim().length === 0 && <FieldError>Link wajib diisi</FieldError>}
            {attempted && url.trim().length > 0 && urlMismatch && (
              <FieldError>Link harus berasal dari {target?.platform}</FieldError>
            )}
          </Field>

          <Field data-invalid={attempted && !filled.time}>
            <FieldLabel>Tanggal & jam (WIB)</FieldLabel>
            <Input
              type="datetime-local"
              value={publishedAt}
              onChange={(e) => setPublishedAt(e.target.value)}
              aria-invalid={attempted && !filled.time}
              id="manual-time"
            />
            {attempted && !filled.time && <FieldError>Tanggal dan jam wajib diisi</FieldError>}
          </Field>

          {isShopeeMain && (
            <Field data-invalid={attempted && !filled.cart}>
              <FieldLabel>Keranjang produk</FieldLabel>
              {/* One tick per product, not one "all" attestation (request
                  2026-09-23): the operator confirms each item they actually put
                  in the cart, and an unticked name says WHICH item is missing. */}
              <div className="flex flex-col gap-2">
                {cartProducts.map((product) => {
                  const checked = cartItems?.has(product.id) ?? false
                  return (
                    <div key={product.id} className="flex items-start gap-2">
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
              {attempted && !filled.cart && (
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
