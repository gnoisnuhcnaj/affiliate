'use client'

import { useState } from 'react'
import { useTouchedField } from '@/hooks/use-touched-field'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Autocomplete } from './autocomplete-combobox'
import { AffiliateLinkSection } from './affiliate-link-section'
import { type PicMemberOption } from './content-upload-sheet'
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
import { mediaProxyUrl } from '@/lib/photos'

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
 * One photo in the editor's queue.
 *
 * `file` is set only for photos picked in this session — they exist as blob
 * URLs in the browser and are NOT in storage yet. Upload happens on Simpan,
 * so Batal can still discard them. Existing slides carry only `filename`
 * (their storage key) and are served through /photos/[filename].
 */
export interface EditPhoto {
  url: string
  /** Storage key for slides that already exist; null for freshly picked files. */
  filename: string | null
  file?: File
}

/**
 * Edit panel for one registry product, mounted in the floating column to the
 * RIGHT of the photo, never over it.
 *
 * This replaces the registry drawer that used to open on Edit: the drawer
 * covered the photo, so there was no way to see (let alone manage) the image
 * while editing. Header, scrolling body, footer actions.
 *
 * Nothing is written until Simpan is pressed — see ProductRegistryDrawer for
 * why save-on-blur was abandoned.
 */
export function ProductEditPanel({
  product,
  brandOptions,
  picMembers,
  photos,
  onPhotosChange,
  photoOrderDirty = false,
  originalPhotos,
  onResetPhotos,
  onSavingChange,
  pendingFiles,
  onPendingFilesChange,
  onSaved,
  onClose,
}: {
  product: EditableRegistryProduct
  brandOptions: string[]
  picMembers: PicMemberOption[]
  /**
   * The photo queue, owned by the host (carousel) because the strip renders
   * beside the photo — outside this panel. Slot 0 is the cover.
   */
  photos: EditPhoto[]
  onPhotosChange: (next: EditPhoto[]) => void
  /** The operator reordered the queue; committed after the upload succeeds. */
  photoOrderDirty?: boolean
  originalPhotos: string[]
  onResetPhotos: () => void
  onSavingChange: (saving: boolean) => void
  /** Files picked in this session, not yet uploaded. Owned by the host. */
  pendingFiles: File[]
  onPendingFilesChange: (next: File[]) => void
  onSaved?: () => void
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

  // Blur reveals the problem, submit still forces it (2026-09-24). The brand
  // and PIC are committed by picking rather than by finishing a typing pass —
  // `Autocomplete` exposes no onBlur and the Select has no typing phase — so
  // both use `markTouched` on the pick itself. The TikTok link gets a touched
  // state now too (2026-10-01) — it used to keep none, on the grounds that its
  // format error "always showed the moment it exists", which is precisely the
  // behaviour that reddened the field mid-word.
  const nameField = useTouchedField(setName)
  const brandField = useTouchedField((value) => setBrand(value || null))
  const shopeeField = useTouchedField(setShopeeLink)
  const tiktokField = useTouchedField(setTiktokLink)
  const picField = useTouchedField(setPicMemberId)
  const { reset: resetNameField } = nameField
  const { reset: resetBrandField } = brandField
  const { reset: resetShopeeField } = shopeeField
  const { reset: resetTiktokField } = tiktokField
  const { reset: resetPicField } = picField

  if (seededFrom !== seedKey) {
    setSeededFrom(seedKey)
    setName(product.productName)
    setBrand(product.brand || null)
    setShopeeLink(product.shopeeLink ?? '')
    setTiktokLink(product.tiktokLink ?? '')
    setPicMemberId(product.picMemberId)
    setAttempted(false)
    // The drafts just went back to the stored values, so any message the
    // operator already earned for them is stale too.
    resetNameField()
    resetBrandField()
    resetShopeeField()
    resetTiktokField()
    resetPicField()
  }

  const shopeeError = platformLinkError('shopee', shopeeLink)
  const tiktokError = platformLinkError('tiktok', tiktokLink)

  // Blur-then-save, like every other field in this form (2026-10-01). Both
  // errors are computed above as raw values — they exist from the first
  // keystroke — so what decides whether they are SHOWN is this pair, and the
  // border, the label and the message all read these two rather than the raw
  // error. Three elements reading one flag is what keeps them from disagreeing
  // about whether the row is wrong.
  const badShopeeLink = shopeeField.show(shopeeError, attempted)
  const badShopeeRequired = shopeeField.show(!shopeeLink.trim(), attempted) && shopeeError === null
  const badTiktokLink = tiktokField.show(tiktokError, attempted)

  const hasChanges =
    name.trim() !== product.productName ||
    (brand ?? '').trim() !== product.brand ||
    shopeeLink.trim() !== (product.shopeeLink ?? '') ||
    tiktokLink.trim() !== (product.tiktokLink ?? '') ||
    picMemberId !== product.picMemberId ||
    pendingFiles.length > 0 ||
    photoOrderDirty

  const resetDrafts = () => {
    setName(product.productName)
    setBrand(product.brand || null)
    setShopeeLink(product.shopeeLink ?? '')
    setTiktokLink(product.tiktokLink ?? '')
    setPicMemberId(product.picMemberId)
    setAttempted(false)
    // Re-seeding the values invalidates whatever the operator had been told.
    resetNameField()
    resetBrandField()
    resetShopeeField()
    resetPicField()
    // Restore the saved queue, including removed slides and the cover order.
    onResetPhotos()
  }

  const handleSave = async () => {
    setAttempted(true)
    if (!name.trim() || !brand?.trim() || !shopeeLink.trim() || !picMemberId) return
    if (shopeeError !== null || tiktokError !== null) return

    setSaving(true)
    onSavingChange(true)
    // Filenames for the order request. Fresh uploads only get their storage
    // key from the upload response, so this is filled in step 2.
    let finalOrder: string[] | null = null
    try {
      // 1. Write the text fields first. If this fails, nothing has been
      //    uploaded — so a rejected save never leaves orphaned objects.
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

      // 2. Upload the files picked in this session. Only now do they reach
      //    storage — until Simpan they were local blob URLs.
      if (pendingFiles.length > 0) {
        const form = new FormData()
        for (const file of pendingFiles) form.append('photos', file)
        const photoRes = await fetch(`/api/products/${product.id}/photos`, {
          method: 'POST',
          body: form,
        })
        const photoData = (await photoRes.json().catch(() => null)) as { photos?: string[]; error?: string } | null
        if (!photoRes.ok) {
          toast.error(photoData?.error ?? 'Gagal mengunggah foto')
          return
        }
        // The server assigns the storage keys; the queue's local blobs are
        // replaced by them so the order below names real filenames.
        const uploaded = photoData?.photos ?? []
        if (uploaded.length !== pendingFiles.length) {
          toast.error('Hasil unggah foto tidak lengkap. Muat ulang produk sebelum mencoba lagi.')
          return
        }
        const uploadedByFile = new Map(pendingFiles.map((file, index) => [file, uploaded[index]]))
        const uploadedPhotos = photos.map((p) => {
          if (!p.file) return p
          const filename = uploadedByFile.get(p.file)!
          URL.revokeObjectURL(p.url)
          return { url: mediaProxyUrl(filename), filename }
        })
        onPhotosChange(uploadedPhotos)
        onPendingFilesChange([])
        finalOrder = uploadedPhotos.map((p) => p.filename).filter((f): f is string => f !== null)
      }

      const removedPhotos = originalPhotos.filter((filename) => !photos.some((p) => p.filename === filename))
      // 3. Commit the queue order — only possible now, because photos picked
      //    in this session had no server position until they were uploaded.
      if (photoOrderDirty || finalOrder || removedPhotos.length > 0) {
        const order = finalOrder ?? photos.map((p) => p.filename).filter((f): f is string => f !== null)
        if (order.length > 0) {
          const orderRes = await fetch(`/api/products/${product.id}`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ photoOrder: order, removedPhotos }),
          })
          if (!orderRes.ok) {
            const orderData = await orderRes.json().catch(() => null)
            toast.error(orderData?.error ?? 'Gagal menyimpan urutan foto')
            return
          }
        }
      }

      for (const p of photos) {
        if (p.file) URL.revokeObjectURL(p.url)
      }
      onPendingFilesChange([])
      toast.success('Produk disimpan')
      setAttempted(false)
      router.refresh()
      onSaved?.()
    } catch {
      toast.error('Gagal menyimpan produk')
    } finally {
      setSaving(false)
      onSavingChange(false)
    }
  }

  return (
    // Surface, title and paddings mirror the Register Produk / Register Content
    // dialogs (2026-10-07): same `ring-1 ring-foreground/10` instead of a hard
    // `border`, same `p-6 pb-4` header with an 18px title, same `p-6 pb-2` body
    // and `p-6 pt-4 bg-muted/50` footer. The two surfaces sit one click apart —
    // the dialog registers, this edits — and used to read as different
    // components: this one was 384px with a 14px title against the dialog's
    // 416px and 18px, so opening Edit after registering felt like landing
    // somewhere else.
    <div className="flex h-full w-full flex-col overflow-hidden rounded-xl bg-popover text-popover-foreground ring-1 ring-foreground/10 shadow-lg">
      <div className="flex items-start justify-between gap-3 border-b p-6 pb-4">
        <p className="text-lg font-medium leading-none">Edit Produk</p>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Tutup panel"
          className="mt-0.5 shrink-0 text-muted-foreground hover:text-foreground"
          onClick={onClose}
        >
          ✕
        </Button>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <FieldGroup className="p-6 pb-2">
          {/* Brand first, then the name: the operator picks (or types) the brand
              they are cataloguing under and only then identifies the product
              inside it — the same top-down order the brand filter implies. */}
          <Field data-invalid={brandField.invalid(!brand?.trim(), attempted)}>
            <FieldLabel>Brand</FieldLabel>
            <Autocomplete
              options={brandOptions}
              value={brand}
              onChange={(value) => {
                brandField.handlers.onChange(value ?? '')
                // The combobox commits on pick/Enter and has no onBlur of its
                // own to hand us, so the commit is what marks it touched.
                brandField.markTouched()
              }}
              placeholder="Pilih brand atau ketik yang baru"
              allowCreate
              invalid={brandField.show(!brand?.trim(), attempted)}
            />
            {brandField.show(!brand?.trim(), attempted) && <FieldError>Brand wajib diisi.</FieldError>}
          </Field>

          <Field data-invalid={nameField.invalid(!name.trim(), attempted)}>
            <FieldLabel htmlFor="edit-panel-name">Nama Produk</FieldLabel>
            <Input
              id="edit-panel-name"
              value={name}
              onChange={(e) => nameField.handlers.onChange(e.target.value)}
              onBlur={nameField.handlers.onBlur}
              aria-invalid={nameField.invalid(!name.trim(), attempted)}
              disabled={saving}
            />
            {nameField.show(!name.trim(), attempted) && <FieldError>Nama produk wajib diisi.</FieldError>}
          </Field>

          {/* The rule separates identity (brand + name, above) from the
              catalogue links below — one divider, not two. AffiliateLinkSection
              no longer draws its own, so the pair below stays single. */}
          <Separator />

          <Field data-invalid={badShopeeLink || badShopeeRequired || undefined}>
            <FieldLabel htmlFor="edit-panel-shopee">Link produk Shopee</FieldLabel>
            <div className="flex items-center gap-2">
              <Input
                id="edit-panel-shopee"
                value={shopeeLink}
                onChange={(e) => shopeeField.handlers.onChange(e.target.value)}
                onBlur={shopeeField.handlers.onBlur}
                aria-invalid={badShopeeLink || badShopeeRequired || undefined}
                className="flex-1 truncate font-mono text-xs"
                placeholder="Belum diisi"
                disabled={saving}
              />
            </div>
            {/* Blur-then-save, like every other field here (2026-10-01). This
                pair used to read the RAW error, so it reddened from the first
                keystroke — the message under it said so immediately too. A
                half-typed `shopee.co.id/...` is mid-typing, not a wrong link. */}
            {badShopeeLink && <FieldError>{shopeeError}</FieldError>}
            {badShopeeRequired && (
              <FieldError>Link produk Shopee wajib diisi.</FieldError>
            )}
          </Field>

          <Field data-invalid={badTiktokLink || undefined}>
            <FieldLabel htmlFor="edit-panel-tiktok">Link produk TikTok</FieldLabel>
            <Input
              id="edit-panel-tiktok"
              value={tiktokLink}
              onChange={(e) => tiktokField.handlers.onChange(e.target.value)}
              onBlur={tiktokField.handlers.onBlur}
              aria-invalid={badTiktokLink || undefined}
              className="truncate font-mono text-xs"
              placeholder="Opsional"
              disabled={saving}
            />
            {badTiktokLink && <FieldError>{tiktokError}</FieldError>}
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

            <Field data-invalid={picField.invalid(!picMemberId, attempted)}>
              <FieldLabel>PIC Register</FieldLabel>
              <Select
                value={picMemberId ?? undefined}
                onValueChange={(value) => {
                  picField.handlers.onChange(value)
                  picField.markTouched()
                }}
                disabled={saving}
              >
                <SelectTrigger className="w-full" aria-invalid={picField.invalid(!picMemberId, attempted)}>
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
              {picField.show(!picMemberId, attempted) && <FieldError>PIC wajib dipilih.</FieldError>}
            </Field>
          </div>
        </FieldGroup>
      </ScrollArea>

      {/* Same footer shape as the Register Produk dialog: muted strip, 24px
          side padding, actions against the right edge. `Simpan` leads with the
          primary variant; Batal appears only when there is something to
          discard, so a settled panel shows one control. */}
      <div className="flex items-center justify-end gap-2 border-t bg-muted/50 p-6 pt-4">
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
