'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Autocomplete } from './autocomplete-combobox'
import { AffiliateLinkSection } from './affiliate-link-section'
import { type PicMemberOption } from './gallery-upload-sheet'
import { Button } from '@/components/ui/button'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { ScrollArea } from '@/components/ui/scroll-area'
import { platformLinkError } from '@/lib/products'
import { formatDateTime } from '@/lib/format'

export interface EditableRegistryProduct {
  id: string
  productName: string
  brand: string
  /** Resolved display name — live member name, legacy text fallback. */
  picName: string
  /** FK to team_members; null on legacy rows. */
  picMemberId: string | null
  shopeeLink: string | null
  tiktokLink: string | null
  /** Creation timestamp — display only (Date Register). */
  uploadedAt: string
}

/**
 * Edit panel for one registry product, mounted in the SAME floating column as
 * Quick Report — to the RIGHT of the photo, never over it.
 *
 * This replaces the registry drawer that used to open on Edit: the drawer
 * covered the photo, so there was no way to see (let alone manage) the image
 * while editing. Structure mirrors QuickReportPanel exactly: header, scrolling
 * body, footer actions.
 *
 * Nothing is written until Simpan is pressed — see ProductRegistryDrawer for
 * why save-on-blur was abandoned.
 */
export function ProductEditPanel({
  product,
  brandOptions,
  picMembers,
  onClose,
}: {
  product: EditableRegistryProduct
  brandOptions: string[]
  picMembers: PicMemberOption[]
  onClose: () => void
}) {
  const router = useRouter()
  const [saving, setSaving] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [name, setName] = useState(product.productName)
  const [brand, setBrand] = useState<string | null>(product.brand || null)
  const [shopeeLink, setShopeeLink] = useState(product.shopeeLink ?? '')
  const [tiktokLink, setTiktokLink] = useState(product.tiktokLink ?? '')
  const [picMemberId, setPicMemberId] = useState(product.picMemberId)

  // Re-seed when the carousel moves to a different product, and whenever the
  // row's stored values change (a save round-trips through router.refresh).
  //
  // Deliberately NOT a useEffect: the panel is remounted per product by its
  // host, and an effect keyed on `product.id` alone would keep stale drafts
  // after a save. This is React's "adjust state during render" pattern — the
  // reset is derived from a prop change, not scheduled after paint.
  const [seededFrom, setSeededFrom] = useState('')
  const seedKey = [
    product.id,
    product.productName,
    product.brand,
    product.picMemberId ?? '',
    product.shopeeLink ?? '',
    product.tiktokLink ?? '',
  ].join('|')

  if (seededFrom !== seedKey) {
    setSeededFrom(seedKey)
    setName(product.productName)
    setBrand(product.brand || null)
    setShopeeLink(product.shopeeLink ?? '')
    setTiktokLink(product.tiktokLink ?? '')
    setPicMemberId(product.picMemberId)
    setAttempted(false)
  }

  const shopeeError = platformLinkError('shopee', shopeeLink)
  const tiktokError = platformLinkError('tiktok', tiktokLink)

  const hasChanges =
    name.trim() !== product.productName ||
    (brand ?? '').trim() !== product.brand ||
    shopeeLink.trim() !== (product.shopeeLink ?? '') ||
    tiktokLink.trim() !== (product.tiktokLink ?? '') ||
    picMemberId !== product.picMemberId

  const resetDrafts = () => {
    setName(product.productName)
    setBrand(product.brand || null)
    setShopeeLink(product.shopeeLink ?? '')
    setTiktokLink(product.tiktokLink ?? '')
    setPicMemberId(product.picMemberId)
    setAttempted(false)
  }

  const handleSave = async () => {
    setAttempted(true)
    if (!name.trim() || !brand?.trim() || !shopeeLink.trim() || !picMemberId) return
    if (shopeeError !== null || tiktokError !== null) return

    setSaving(true)
    try {
      const res = await fetch(`/api/products/${product.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          brand: brand.trim(),
          shopeeLink: shopeeLink.trim(),
          tiktokLink: tiktokLink.trim() || null,
          picMemberId,
        }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        toast.error(data?.error ?? 'Gagal menyimpan produk')
        return
      }
      toast.success('Produk disimpan')
      setAttempted(false)
      router.refresh()
    } catch {
      toast.error('Gagal menyimpan produk')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex h-full w-full flex-col overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-lg">
      <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
        <p className="text-sm font-semibold leading-none">Edit Produk</p>
        <Button variant="ghost" size="icon-sm" aria-label="Tutup panel" onClick={onClose}>
          ✕
        </Button>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <FieldGroup className="p-4">
          <Field data-invalid={(attempted && !name.trim()) || undefined}>
            <FieldLabel htmlFor="edit-panel-name">Nama Produk</FieldLabel>
            <Input
              id="edit-panel-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-invalid={(attempted && !name.trim()) || undefined}
              disabled={saving}
            />
            {attempted && !name.trim() && <FieldError>Nama produk wajib diisi.</FieldError>}
          </Field>

          <Field data-invalid={(attempted && !brand?.trim()) || undefined}>
            <FieldLabel>Brand</FieldLabel>
            <Autocomplete
              options={brandOptions}
              value={brand}
              onChange={setBrand}
              placeholder="Pilih brand atau ketik yang baru"
              allowCreate
              invalid={attempted && !brand?.trim()}
            />
            {attempted && !brand?.trim() && <FieldError>Brand wajib diisi.</FieldError>}
          </Field>

          <Field data-invalid={(attempted && (shopeeError !== null || !shopeeLink.trim())) || undefined}>
            <FieldLabel htmlFor="edit-panel-shopee">Link produk Shopee</FieldLabel>
            <div className="flex items-center gap-2">
              <Input
                id="edit-panel-shopee"
                value={shopeeLink}
                onChange={(e) => setShopeeLink(e.target.value)}
                aria-invalid={(attempted && (shopeeError !== null || !shopeeLink.trim())) || undefined}
                className="flex-1 truncate font-mono text-xs"
                placeholder="Belum diisi"
                disabled={saving}
              />
            </div>
            {shopeeError !== null && <FieldError>{shopeeError}</FieldError>}
            {attempted && !shopeeLink.trim() && !shopeeError && (
              <FieldError>Link produk Shopee wajib diisi.</FieldError>
            )}
          </Field>

          <Field data-invalid={tiktokError !== null || undefined}>
            <FieldLabel htmlFor="edit-panel-tiktok">Link produk TikTok</FieldLabel>
            <Input
              id="edit-panel-tiktok"
              value={tiktokLink}
              onChange={(e) => setTiktokLink(e.target.value)}
              aria-invalid={tiktokError !== null || undefined}
              className="truncate font-mono text-xs"
              placeholder="Opsional"
              disabled={saving}
            />
            {tiktokError !== null && <FieldError>{tiktokError}</FieldError>}
          </Field>

          <Separator />

          {/* Per-platform affiliate links — same component, same gating. */}
          <AffiliateLinkSection productId={product.id} />

          <Separator />

          {/* Registration facts last, as one pair — they are metadata ABOUT the
              row, not product data being edited. Mirrors the registry drawer. */}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel>Date Register</FieldLabel>
              <span className="text-sm text-muted-foreground">
                {formatDateTime(product.uploadedAt)}
              </span>
            </Field>

            <Field data-invalid={(attempted && !picMemberId) || undefined}>
              <FieldLabel>PIC Register</FieldLabel>
              <Select value={picMemberId ?? undefined} onValueChange={setPicMemberId} disabled={saving}>
                <SelectTrigger className="w-full" aria-invalid={(attempted && !picMemberId) || undefined}>
                  <SelectValue placeholder="Pilih PIC" />
                </SelectTrigger>
                <SelectContent>
                  {picMembers.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {attempted && !picMemberId && <FieldError>PIC wajib dipilih.</FieldError>}
            </Field>
          </div>
        </FieldGroup>
      </ScrollArea>

      <div className="flex items-center justify-end gap-2 border-t px-4 py-3">
        {hasChanges && (
          <Button variant="ghost" onClick={resetDrafts} disabled={saving}>
            Batal
          </Button>
        )}
        <Button onClick={() => void handleSave()} disabled={saving}>
          {saving ? 'Menyimpan...' : 'Simpan'}
        </Button>
      </div>
    </div>
  )
}
