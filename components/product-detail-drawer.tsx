'use client'

import { useEffect, useState } from 'react'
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
import { Separator } from '@/components/ui/separator'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  CREATION_METHODS,
  CREATION_METHOD_LABELS,
  parseCreationMethod,
  type CreationMethod,
} from '@/lib/photos'
import type { GalleryPhoto } from './gallery-grid'
import { ContentProductsTable } from '@/components/content-products-table'
import type { UploadableProduct } from '@/components/gallery-upload-sheet'
import { formatDateTime } from '@/lib/format'

// The 9:16 carousel card is sized by viewport height, so its rendered width is
// dynamic. The drawer mirrors that with the same formula (9/16 of the card's
// height budget) so the two stay visually aligned.
export const CAROUSEL_CARD_WIDTH = 'max-w-[calc(100%-2rem)] sm:max-w-[480px]'
export const CAROUSEL_CARD_HEIGHT = 'h-[min(calc(100dvh-120px),853px)]'
export const CAROUSEL_DRAWER_WIDTH =
  'w-[min(calc((100dvh-120px)*9/16),480px,calc(100%-2rem))]'

export interface ProductDetail extends GalleryPhoto {
  productName: string
  brand: string
}

interface ProductDetailDrawerProps {
  product: ProductDetail | null
  open: boolean
  onClose: () => void
  onDeleted: (product: ProductDetail) => void
}

export function ProductDetailDrawer({
  product,
  open,
  onClose,
  onDeleted,
}: ProductDetailDrawerProps) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [attempted, setAttempted] = useState(false)
  /**
   * Has the product table been touched? (2026-09-24)
   *
   * The picker is a table of buttons, not an input, so there is no blur to
   * hang the message on: adding or removing a row IS the touch. One flag for
   * the table, because the message is about the table ("minimal satu produk").
   */
  const [productsTouched, setProductsTouched] = useState(false)

  // Form state (edit mode). Featured products are EDITED as a whole table via
  // ContentProductsTable (same widget as + New Content) and saved through
  // PATCH productIds — a wholesale snapshot replace per ADR-0008. Labels
  // therefore come from the registry; free-text renaming of a single snapshot
  // row was retired in favor of picking real products.
  const [selectedProducts, setSelectedProducts] = useState<UploadableProduct[]>([])
  /**
   * Metode creation draft. Null means "no change" — which is also how a legacy
   * row with no method renders — so the initial state can't accidentally
   * overwrite NULL with a guess.
   */
  const [creationMethod, setCreationMethod] = useState<CreationMethod | null>(null)
  // Registered catalog for the picker — refetched on every open (see the
  // effect below for why a "fetched once" ref was the bug).
  const [catalog, setCatalog] = useState<UploadableProduct[]>([])

  const primaryRef = product?.products[0]

  // Sync form state whenever the drawer opens for a product. Opening the
  // drawer IS entering edit mode — there is no separate edit toggle.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (open && product) {
      setSelectedProducts(
        product.products.map((ref) => ({
          id: ref.productId ?? '',
          brand: ref.brand,
          name: ref.productName,
          shopeeLink: ref.shopeeLink,
          tiktokLink: ref.tiktokLink,
        })),
      )
      setEditing(true)
      setAttempted(false)
      setProductsTouched(false)
      // Seed from the stored value so the control shows what is saved. Routed
      // through parseCreationMethod because the field is OPTIONAL on the prop
      // type (some callers omit it) — this normalises undefined to null, so a
      // legacy row still reads as "no change" instead of pre-picking a method
      // the operator never chose.
      setCreationMethod(parseCreationMethod(product.creationMethod))
    }
  }, [open, product])
  /* eslint-enable react-hooks/set-state-in-effect */

  /**
   * The registered catalog, refetched every time the drawer opens.
   *
   * Deliberately NOT guarded by a "fetched once" ref, which is what it used to
   * be. Two things were wrong with that guard:
   *
   * 1. **It broke under StrictMode.** React double-invokes effects in dev: the
   *    first pass set the ref and started a fetch, the cleanup then marked that
   *    fetch dead, and the second pass saw the ref already set and returned
   *    early. The one response that arrived was discarded, so the catalog stayed
   *    EMPTY for the drawer's whole life.
   * 2. **It went stale in production too.** Opening the drawer is a fresh visit,
   *    and skipping the fetch meant a product added earlier in the session never
   *    appeared in the picker. Same bug as `ContentEditPanel` (measured there
   *    2026-09-21: picker said "Tidak ada produk cocok" while `/api/products`
   *    returned two products).
   */
  useEffect(() => {
    if (!open) return
    // `alive` guards the late response: closing the drawer before this lands
    // would otherwise call setState on an unmounted component.
    let alive = true
    fetch('/api/products')
      .then((res) => res.json())
      .then((data) => {
        if (!alive) return
        setCatalog(
          ((data.products ?? []) as Array<{ id: string; brand?: string; name?: string; shopeeLink?: string; tiktokLink?: string | null }>).map((p) => ({
            id: p.id,
            brand: p.brand ?? '',
            name: p.name ?? '',
            shopeeLink: p.shopeeLink ?? '',
            tiktokLink: p.tiktokLink ?? null,
          })),
        )
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [open])

  if (!product) return null

  // PIC is fixed at register/+ New Content time (picked from the staff list) —
  // it is display-only here, never part of the PATCH payload.
  const productsFilled = selectedProducts.length > 0

  const handleSave = async () => {
    setSaving(true)
    try {
      const res = await fetch(`/api/contents/${product.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...(primaryRef ? { productIds: selectedProducts.map((p) => p.id).filter(Boolean) } : {}),
          // Only sent when it actually changed. Omitting the key leaves the
          // stored value alone — so opening a legacy row and saving without
          // touching this control keeps NULL instead of inventing a method.
          ...(creationMethod !== null && creationMethod !== product.creationMethod
            ? { creationMethod }
            : {}),
        }),
      })
      if (!res.ok) {
        toast.error('Gagal menyimpan perubahan')
        return
      }
      toast.success('Perubahan disimpan')
      setEditing(false)
      router.refresh()
    } catch {
      toast.error('Gagal menyimpan perubahan')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    setDeleting(true)
    try {
      const res = await fetch(`/api/contents/${product.id}`, { method: 'DELETE' })
      if (!res.ok) {
        toast.error('Gagal menghapus foto')
        return
      }
      toast.success('Foto dihapus')
      setConfirmOpen(false)
      onClose()
      onDeleted(product)
    } catch {
      toast.error('Gagal menghapus foto')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <>
      <Drawer open={open} onOpenChange={(next) => !next && onClose()}>
        <DrawerContent className={`mx-auto ${CAROUSEL_DRAWER_WIDTH}`}>
          <DrawerHeader className="text-center">
            <DrawerTitle>Detail Content</DrawerTitle>
            <DrawerDescription>
              {editing ? 'Ubah informasi content' : 'Informasi lengkap content dan link affiliate'}
            </DrawerDescription>
          </DrawerHeader>
          <div className="max-h-[60vh] overflow-y-auto px-4 pb-2">
            <FieldGroup>
              {/* Metode creation — DELIBERATELY not a required field here,
                  unlike in + New Content. This panel is the tool for
                  BACKFILLING legacy rows whose method is NULL; making it
                  mandatory would block the very correction it exists for.
                  Leaving it unset sends nothing, so the stored value is
                  untouched (verified: PATCH without the key is a no-op). */}
              <Field>
                <FieldLabel>Metode Creation</FieldLabel>
                {editing ? (
                  <Select
                    value={creationMethod ?? undefined}
                    onValueChange={(v) => setCreationMethod(v as CreationMethod)}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Belum diisi" />
                    </SelectTrigger>
                    <SelectContent>
                      {CREATION_METHODS.map((m) => (
                        <SelectItem key={m} value={m}>
                          {CREATION_METHOD_LABELS[m]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <span className="text-sm">
                    {product.creationMethod
                      ? CREATION_METHOD_LABELS[product.creationMethod]
                      : 'Belum diisi'}
                  </span>
                )}
              </Field>

              {/* Same field widget as the + New Content form: the ordered
                  products mini-table with its brand-grouped picker. Editing
                  saves a wholesale snapshot replace (PATCH productIds) —
                  labels come from the registry per ADR-0008. */}
              <Field data-invalid={editing && (productsTouched || attempted) && primaryRef && !productsFilled ? '' : undefined}>
                <FieldLabel>Produk</FieldLabel>
                {editing && primaryRef ? (
                  <>
                    <ContentProductsTable
                      products={catalog}
                      selected={selectedProducts}
                      onChange={(next) => {
                        setSelectedProducts(next)
                        setProductsTouched(true)
                      }}
                    />
                    {(productsTouched || attempted) && !productsFilled && (
                      <FieldError>Minimal satu produk harus dipilih.</FieldError>
                    )}
                  </>
                ) : (
                  <ContentProductsTable
                    products={[]}
                    selected={selectedProducts}
                    readOnly
                  />
                )}
              </Field>

              {!primaryRef && (
                <p className="text-xs text-muted-foreground">
                  Konten ini belum terhubung ke produk terdaftar — nama dan brand tidak bisa diubah.
                </p>
              )}

              <Separator />

              {/* Same footer pair as the Brand Product registry drawer: both
                  values are metadata ABOUT the row (when / who registered it),
                  not editable content data. Two columns fit ~480px; they stack
                  below sm. */}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel>Date Register</FieldLabel>
                  <span className="text-sm text-muted-foreground">
                    {formatDateTime(product.uploadedAt)}
                  </span>
                </Field>

                <Field>
                  <FieldLabel>PIC Register</FieldLabel>
                  <span className="text-sm">{product.picName || '—'}</span>
                </Field>
              </div>
            </FieldGroup>
          </div>

          <DrawerFooter className="flex-row justify-center gap-2 border-t">
            {editing ? (
              <>
                <Button variant="outline" onClick={() => setEditing(false)} disabled={saving}>
                  Batal
                </Button>
                <Button onClick={handleSave} disabled={saving}>
                  {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
                </Button>
              </>
            ) : (
              <>
                <Button variant="outline" onClick={onClose}>
                  Tutup
                </Button>
                <Button variant="destructive" onClick={() => setConfirmOpen(true)}>
                  Hapus
                </Button>
              </>
            )}
          </DrawerFooter>
        </DrawerContent>
      </Drawer>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus foto ini?</AlertDialogTitle>
            <AlertDialogDescription>
              Foto akan dihapus dari gallery dan semua album.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Batal</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={handleDelete} disabled={deleting}>
              Hapus
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
