'use client'

import { useEffect, useRef, useState } from 'react'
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
import { Textarea } from '@/components/ui/textarea'
import { Separator } from '@/components/ui/separator'
import type { GalleryPhoto } from './gallery-grid'
import { ContentProductsTable } from '@/components/content-products-table'
import type { UploadableProduct } from '@/components/gallery-upload-sheet'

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

  // Form state (edit mode). Featured products are EDITED as a whole table via
  // ContentProductsTable (same widget as + New Content) and saved through
  // PATCH productIds — a wholesale snapshot replace per ADR-0008. Labels
  // therefore come from the registry; free-text renaming of a single snapshot
  // row was retired in favor of picking real products.
  const [selectedProducts, setSelectedProducts] = useState<UploadableProduct[]>([])
  // Registered catalog for the picker, fetched once when the drawer opens.
  const [catalog, setCatalog] = useState<UploadableProduct[]>([])
  const catalogFetched = useRef(false)
  const [picName, setPicName] = useState('')
  const [comment, setComment] = useState('')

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
      setPicName(product.picName ?? '')
      setComment(product.comment ?? '')
      setEditing(true)
      setAttempted(false)
    }
  }, [open, product])
  /* eslint-enable react-hooks/set-state-in-effect */

  // The picker needs the full registered catalog, fetched once per session
  // when the drawer first opens (same widget as + New Content).
  useEffect(() => {
    if (!open || catalogFetched.current) return
    catalogFetched.current = true
    fetch('/api/products')
      .then((res) => res.json())
      .then((data) => {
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
  }, [open])

  if (!product) return null

  const picNameFilled = picName.trim().length > 0
  const productsFilled = selectedProducts.length > 0

  const handleSave = async () => {
    setAttempted(true)
    if (!picNameFilled) return
    if (primaryRef && !productsFilled) return
    setSaving(true)
    try {
      const res = await fetch(`/api/photos/${product.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          picName: picName.trim(),
          comment: comment.trim(),
          ...(primaryRef ? { productIds: selectedProducts.map((p) => p.id).filter(Boolean) } : {}),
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
      const res = await fetch(`/api/photos/${product.id}`, { method: 'DELETE' })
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

  const formatDate = (dateString?: string) => {
    if (!dateString) return '—'
    try {
      return new Date(dateString).toLocaleDateString('id-ID', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    } catch {
      return dateString
    }
  }

  return (
    <>
      <Drawer open={open} onOpenChange={(next) => !next && onClose()}>
        <DrawerContent className={`mx-auto ${CAROUSEL_DRAWER_WIDTH}`}>
          <DrawerHeader className="text-center">
            <DrawerTitle>Detail Produk</DrawerTitle>
            <DrawerDescription>
              {editing ? 'Ubah informasi foto produk' : 'Informasi lengkap foto dan link affiliate'}
            </DrawerDescription>
          </DrawerHeader>
          <div className="max-h-[60vh] overflow-y-auto px-4 pb-2">
            <FieldGroup>
              {/* Same field widget as the + New Content form: the ordered
                  products mini-table with its brand-grouped picker. Editing
                  saves a wholesale snapshot replace (PATCH productIds) —
                  labels come from the registry per ADR-0008. */}
              <Field data-invalid={editing && attempted && primaryRef && !productsFilled ? '' : undefined}>
                <FieldLabel>Produk</FieldLabel>
                {editing && primaryRef ? (
                  <>
                    <ContentProductsTable
                      products={catalog}
                      selected={selectedProducts}
                      onChange={setSelectedProducts}
                    />
                    {attempted && !productsFilled && (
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

              <Field data-invalid={editing && attempted && !picNameFilled ? '' : undefined}>
                <FieldLabel htmlFor="drawer-pic">PIC</FieldLabel>
                {editing ? (
                  <>
                    <Input
                      id="drawer-pic"
                      value={picName}
                      onChange={(e) => setPicName(e.target.value)}
                      aria-invalid={attempted && !picNameFilled}
                    />
                    {attempted && !picNameFilled && <FieldError>PIC wajib diisi</FieldError>}
                  </>
                ) : (
                  <span className="text-sm">{product.picName || '—'}</span>
                )}
              </Field>

              {!primaryRef && (
                <p className="text-xs text-muted-foreground">
                  Konten ini belum terhubung ke produk terdaftar — nama dan brand tidak bisa diubah.
                </p>
              )}

              <Separator />

              {/* Comment replaces the old Shopee/TikTok link fields on this
                  drawer — links live in Brand Product; here the team annotates
                  the photo. Textarea is resizable (shadcn native). */}
              <Field>
                <FieldLabel htmlFor="drawer-comment">Comment</FieldLabel>
                {editing ? (
                  <Textarea
                    id="drawer-comment"
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder="Catatan untuk konten ini..."
                    className="min-h-20 resize-y"
                  />
                ) : (
                  <span className="whitespace-pre-wrap text-sm">{product.comment || '—'}</span>
                )}
              </Field>

              <Separator />

              <Field>
                <FieldLabel>Ditambahkan</FieldLabel>
                <span className="text-sm text-muted-foreground">
                  {formatDate(product.uploadedAt)}
                </span>
              </Field>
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
