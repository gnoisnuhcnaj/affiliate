'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Autocomplete } from './autocomplete-combobox'
import { type PicMemberOption } from './gallery-upload-sheet'
import { AffiliateLinkSection } from './affiliate-link-section'
import { CAROUSEL_DRAWER_WIDTH } from './product-detail-drawer'
import { formatDateTime } from '@/lib/format'
import { platformLinkError } from '@/lib/products'
import { useCurrentUser } from '@/hooks/use-current-user'

// Detail drawer for a REGISTRY product (Brand Product page). Visual design
// mirrors ProductDetailDrawer (photo drawer on the Content page) exactly.
//
// Identity fields and the direct catalog links are edited IN PLACE — there is
// no separate edit dialog anymore. Saving happens on blur / selection, one
// field per request, because the drawer is the only place these are edited and
// a "Simpan" button would mean a second click for every small correction.
// Affiliate links stay in their own section (they carry an extra permission).
export interface ProductRegistryDetail {
  id: string
  productName: string
  brand: string
  /** Resolved display name — live member name, legacy text fallback. */
  picName: string
  /** FK to team_members; null on legacy rows (display falls back to picName). */
  picMemberId: string | null
  /** Effective Shopee link shown for reference (affiliate or direct catalog link). */
  affiliateLink: string
  shopeeLink: string | null
  tiktokLink: string | null
  uploadedAt: string
}

interface ProductRegistryDrawerProps {
  product: ProductRegistryDetail | null
  open: boolean
  onClose: () => void
  /** Autocomplete options for the edit dialog. */
  brandOptions?: string[]
  /** Active human team members for the PIC Select in the edit dialog. */
  picMembers?: PicMemberOption[]
}

export function ProductRegistryDrawer({ product, open, onClose, brandOptions = [], picMembers = [] }: ProductRegistryDrawerProps) {
  const router = useRouter()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [saving, setSaving] = useState(false)
  /** Set on a failed Simpan — drives the per-field error messages. */
  const [attempted, setAttempted] = useState(false)

  // Field drafts. They are re-seeded whenever a different product is opened,
  // and deliberately NOT re-seeded after a successful save: overwriting the
  // draft mid-typing would fight the operator's cursor.
  const [name, setName] = useState(product?.productName ?? '')
  const [brand, setBrand] = useState<string | null>(product?.brand ?? null)
  const [shopeeLink, setShopeeLink] = useState(product?.shopeeLink ?? '')
  const [tiktokLink, setTiktokLink] = useState(product?.tiktokLink ?? '')
  const [picMemberId, setPicMemberId] = useState(product?.picMemberId ?? null)
  /**
   * Which product the drafts were seeded from, AND whether the drawer was open
   * at the time. Tracking `open` too is what makes a re-open discard abandoned
   * edits: keying on the id alone would keep a stale draft after the operator
   * closed the drawer without saving, then opened the same product again.
   */
  const [seededFor, setSeededFor] = useState<string | null>(null)
  const seedKey = product && open ? `${product.id}:${open}` : null

  if (seedKey !== null && seededFor !== seedKey) {
    setName(product!.productName)
    setBrand(product!.brand || null)
    setShopeeLink(product!.shopeeLink ?? '')
    setTiktokLink(product!.tiktokLink ?? '')
    setPicMemberId(product!.picMemberId)
    setSeededFor(seedKey)
  }

  // Viewer sees the drawer read-only; editor and above may edit the ordinary
  // product fields. Affiliate links carry their own, narrower permission.
  const { user: currentUser } = useCurrentUser()
  const canEdit = currentUser === null || currentUser.role !== 'viewer'

  if (!product) return null

  const shopeeError = platformLinkError('shopee', shopeeLink)
  const tiktokError = platformLinkError('tiktok', tiktokLink)

  /**
   * Nothing is written until Simpan is pressed. Save-on-blur was tried first
   * and rejected: every field became its own request, and there was no way to
   * abandon a half-typed correction.
   */
  const hasChanges =
    name.trim() !== product.productName ||
    (brand ?? '').trim() !== product.brand ||
    shopeeLink.trim() !== (product.shopeeLink ?? '') ||
    tiktokLink.trim() !== (product.tiktokLink ?? '') ||
    picMemberId !== product.picMemberId

  const blocked = shopeeError !== null || tiktokError !== null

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
    if (blocked) return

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
        toast.error(data?.error ?? 'Gagal menyimpan perubahan')
        return
      }
      toast.success('Produk disimpan')
      setAttempted(false)
      router.refresh()
    } catch {
      toast.error('Gagal menyimpan perubahan')
    } finally {
      setSaving(false)
    }
  }

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(`${label} disalin!`)
    } catch {
      toast.error('Gagal menyalin')
    }
  }

  const handleDelete = async () => {
    setConfirmDelete(false)
    setDeleting(true)
    try {
      const res = await fetch(`/api/products/${product.id}`, { method: 'DELETE' })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Gagal menghapus produk')
        return
      }
      toast.success(`Produk "${product.productName}" dihapus`)
      onClose()
      router.refresh()
    } catch {
      toast.error('Gagal menghapus produk')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <Drawer open={open} onOpenChange={(next) => !next && onClose()}>
      <DrawerContent className={`mx-auto ${CAROUSEL_DRAWER_WIDTH}`}>
        <DrawerHeader className="text-center">
          <DrawerTitle>Detail Produk</DrawerTitle>
          <DrawerDescription>Informasi produk, link produk langsung, dan link affiliate</DrawerDescription>
        </DrawerHeader>

        <div className="max-h-[60vh] overflow-y-auto px-4 pb-2">
          <FieldGroup>
            {/* Identity fields — editable in place when the role allows it.
                Read-only below still renders the value, just as plain text. */}
            <Field>
              <FieldLabel htmlFor="registry-drawer-name">Nama Produk</FieldLabel>
              {canEdit ? (
                <Input
                  id="registry-drawer-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  aria-invalid={(attempted && !name.trim()) || undefined}
                  disabled={saving}
                />
              ) : (
                <span className="text-sm font-medium">{product.productName}</span>
              )}
              {canEdit && attempted && !name.trim() && (
                <FieldError>Nama produk wajib diisi.</FieldError>
              )}
            </Field>

            <Field data-invalid={(attempted && !brand?.trim()) || undefined}>
              <FieldLabel>Brand</FieldLabel>
              {canEdit ? (
                <Autocomplete
                  options={brandOptions}
                  value={brand}
                  onChange={setBrand}
                  placeholder="Pilih brand atau ketik yang baru"
                  allowCreate
                  invalid={attempted && !brand?.trim()}
                />
              ) : (
                <span className="text-sm font-medium">{product.brand}</span>
              )}
              {canEdit && attempted && !brand?.trim() && (
                <FieldError>Brand wajib diisi.</FieldError>
              )}
            </Field>

            <Separator />

            <Field data-invalid={shopeeError !== null || undefined}>
              <FieldLabel htmlFor="registry-drawer-shopee">Link produk Shopee</FieldLabel>
              <div className="flex items-center gap-2">
                <Input
                  id="registry-drawer-shopee"
                  value={shopeeLink}
                  readOnly={!canEdit}
                  onChange={(e) => canEdit && setShopeeLink(e.target.value)}
                  aria-invalid={(attempted && (shopeeError !== null || !shopeeLink.trim())) || undefined}
                  className="flex-1 truncate font-mono text-xs"
                  placeholder="Belum diisi"
                />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleCopy(shopeeLink, 'Link produk Shopee')}
                  disabled={!shopeeLink}
                >
                  Salin
                </Button>
              </div>
              {shopeeError !== null && <FieldError>{shopeeError}</FieldError>}
              {canEdit && attempted && !shopeeLink.trim() && !shopeeError && (
                <FieldError>Link produk Shopee wajib diisi.</FieldError>
              )}
            </Field>

            <Field data-invalid={tiktokError !== null || undefined}>
              <FieldLabel htmlFor="registry-drawer-tiktok">Link produk TikTok</FieldLabel>
              <div className="flex items-center gap-2">
                <Input
                  id="registry-drawer-tiktok"
                  value={tiktokLink}
                  readOnly={!canEdit}
                  onChange={(e) => canEdit && setTiktokLink(e.target.value)}
                  aria-invalid={tiktokError !== null || undefined}
                  className="flex-1 truncate font-mono text-xs"
                  placeholder="Opsional"
                />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleCopy(tiktokLink, 'Link produk TikTok')}
                  disabled={!tiktokLink}
                >
                  Salin
                </Button>
              </div>
              {tiktokError !== null && <FieldError>{tiktokError}</FieldError>}
            </Field>

            {/* Per-platform affiliate links, owned by an Akun Affiliate */}
            <AffiliateLinkSection productId={product.id} />

            <Separator />

            {/* Registration facts sit side by side: both are metadata ABOUT
                the row rather than editable product data, so they read as one
                footer pair. Two columns fit because the drawer is ~480px and
                neither value is long; below sm they stack. */}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel>Date Register</FieldLabel>
                <span className="text-sm text-muted-foreground">
                  {formatDateTime(product.uploadedAt)}
                </span>
              </Field>

              <Field>
                <FieldLabel>PIC Register</FieldLabel>
                {canEdit ? (
                  <Select value={picMemberId ?? undefined} onValueChange={setPicMemberId} disabled={saving}>
                    <SelectTrigger
                      className="w-full"
                      aria-invalid={(attempted && !picMemberId) || undefined}
                    >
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
                ) : (
                  // Legacy rows carry a name but no FK — show the resolved text.
                  <span className="text-sm">{product.picName || '—'}</span>
                )}
                {canEdit && attempted && !picMemberId && <FieldError>PIC wajib dipilih.</FieldError>}
              </Field>
            </div>
          </FieldGroup>
        </div>

        <DrawerFooter className="flex-row justify-center gap-2 border-t">
          {canEdit && hasChanges ? (
            <>
              {/* Batal restores the stored values — it does not close, so the
                  operator can see what they are discarding. */}
              <Button variant="outline" onClick={resetDrafts} disabled={saving}>
                Batal
              </Button>
              <Button variant="destructive" onClick={() => setConfirmDelete(true)} disabled={saving || deleting}>
                Hapus Produk
              </Button>
              {/* Never disabled for validation — repo convention: let the click
                  land, then show what is missing. Disabled only while in-flight. */}
              <Button onClick={() => void handleSave()} disabled={saving}>
                {saving ? 'Menyimpan...' : 'Simpan'}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={onClose}>
                Tutup
              </Button>
              <Button variant="destructive" onClick={() => setConfirmDelete(true)} disabled={deleting}>
                Hapus Produk
              </Button>
            </>
          )}
        </DrawerFooter>

        <AlertDialog open={confirmDelete} onOpenChange={(open) => !open && setConfirmDelete(false)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Hapus produk ini?</AlertDialogTitle>
              <AlertDialogDescription>
                “{product.productName}” ({product.brand}) dihapus permanen dari registry beserta objek fotonya di
                storage. Foto gallery yang terhubung tetap ada, hanya kehilangan koneksi ke produk ini. Tindakan
                ini tidak bisa dibatalkan.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Batal</AlertDialogCancel>
              <AlertDialogAction onClick={() => void handleDelete()}>Ya, hapus</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DrawerContent>
    </Drawer>
  )
}
