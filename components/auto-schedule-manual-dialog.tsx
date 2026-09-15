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
}

const TITLES: Record<StageKind, string> = {
  main: 'Postingan utama',
  comment: 'Komentar sendiri',
  cart: 'Keranjang produk',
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
  const [cartConfirmed, setCartConfirmed] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)

  // Re-seed when a different target opens, or a re-open would show the previous
  // stage's values as if they belonged to this one.
  useEffect(() => {
    if (!target) return
    setUrl(target.resultUrl ?? '')
    setPublishedAt(target.resultAt ? toDatetimeLocalValue(target.resultAt) : toDatetimeLocalValue(new Date().toISOString()))
    setCartConfirmed(false)
    setAttempted(false)
  }, [target])

  const isShopeeMain = target?.platform === 'shopee' && target?.kind === 'main'
  // A link is always required now: the only stage that had none — Shopee's cart
  // — is no longer a step, so it can never be the dialog's target.
  const filled = {
    url: url.trim().length > 0,
    time: publishedAt.trim().length > 0,
    cart: !isShopeeMain || cartConfirmed,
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

  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle>
          {correcting ? 'Perbaiki' : 'Catat'} {target ? TITLES[target.kind] : ''} — {target?.platform}
        </DialogTitle>
        <DialogDescription>
          Mencatat hasil yang sudah kamu kerjakan sendiri. Waktu dalam WIB. Koreksi memperbaiki catatan
          yang sama, bukan menambah publikasi baru.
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
            {attempted && !filled.url && <FieldError>Link wajib diisi</FieldError>}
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
              <div className="flex items-start gap-2">
                <Checkbox
                  id="manual-cart"
                  checked={cartConfirmed}
                  onCheckedChange={(v) => setCartConfirmed(v === true)}
                  aria-invalid={attempted && !filled.cart}
                />
                <FieldLabel htmlFor="manual-cart">
                  Semua produk sudah dimasukkan ke keranjang
                </FieldLabel>
              </div>
              {attempted && !filled.cart && (
                <FieldError>Konfirmasi keranjang wajib dicentang</FieldError>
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
