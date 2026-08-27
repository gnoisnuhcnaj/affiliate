'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Autocomplete } from '@/components/autocomplete-combobox'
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

  // Form fields (edit mode). Name/brand edit the PRIMARY row's snapshot text
  // (ADR-0008) — the registry row itself is untouched; the registry keeps its
  // own name and a later re-snapshot resets this label.
  const [productName, setProductName] = useState('')
  const [brand, setBrand] = useState<string | null>(null)
  // Brand suggestions come from the registered catalog, fetched once when the
  // drawer first enters edit mode (same widget as + New Product).
  const [brandOptions, setBrandOptions] = useState<string[]>([])
  const catalogFetched = useRef(false)
  const [picName, setPicName] = useState('')
  const [comment, setComment] = useState('')

  const primaryRef = product?.products[0]

  // Sync form state whenever the drawer opens for a product
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (open && product) {
      setProductName(primaryRef?.productName ?? product.productName ?? '')
      setBrand(primaryRef?.brand || null)
      setPicName(product.picName ?? '')
      setComment(product.comment ?? '')
      setEditing(false)
      setAttempted(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, product])
  /* eslint-enable react-hooks/set-state-in-effect */

  if (!product) return null

  const picNameFilled = picName.trim().length > 0
  const productNameFilled = productName.trim().length > 0
  const brandFilled = brand !== null && brand.trim().length > 0

  const startEdit = () => {
    setProductName(primaryRef?.productName ?? product.productName ?? '')
    setBrand(primaryRef?.brand || null)
    setPicName(product.picName ?? '')
    setComment(product.comment ?? '')
    setAttempted(false)
    setEditing(true)
    if (!catalogFetched.current) {
      catalogFetched.current = true
      fetch('/api/products')
        .then((res) => res.json())
        .then((data) => {
          const brands = [...new Set(((data.products ?? []) as Array<{ brand?: string }>).map((p) => (p.brand ?? '').trim()).filter(Boolean))]
          brands.sort((a, b) => a.localeCompare(b))
          setBrandOptions(brands)
        })
        .catch(() => {})
    }
  }

  const handleSave = async () => {
    setAttempted(true)
    if (!picNameFilled) return
    if (primaryRef && (!productNameFilled || !brandFilled)) return
    setSaving(true)
    try {
      const res = await fetch(`/api/photos/${product.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          picName: picName.trim(),
          comment: comment.trim(),
          ...(primaryRef ? { productName: productName.trim(), brand: brand!.trim() } : {}),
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
              {/* Same field widgets as the + New Product form: free-text name
                  input, brand Autocomplete over registered brands. Editing
                  writes the PRIMARY row snapshot only — registry untouched. */}
              <Field data-invalid={editing && attempted && !productNameFilled ? '' : undefined}>
                <FieldLabel htmlFor="drawer-product-name">Nama Produk</FieldLabel>
                {editing && primaryRef ? (
                  <>
                    <Input
                      id="drawer-product-name"
                      value={productName}
                      onChange={(e) => setProductName(e.target.value)}
                      aria-invalid={attempted && !productNameFilled}
                    />
                    {attempted && !productNameFilled && <FieldError>Nama produk wajib diisi.</FieldError>}
                  </>
                ) : (
                  <span className="text-sm font-medium">{product.productName || '—'}</span>
                )}
              </Field>

              <Field data-invalid={editing && attempted && !brandFilled ? '' : undefined}>
                <FieldLabel>Brand</FieldLabel>
                {editing && primaryRef ? (
                  <>
                    <Autocomplete
                      options={brandOptions}
                      value={brand}
                      onChange={setBrand}
                      placeholder="Pilih brand atau ketik yang baru"
                      allowCreate
                      invalid={attempted && !brandFilled}
                    />
                    {attempted && !brandFilled && (
                      <FieldError>Pilih brand dari daftar, atau ketik nama baru lalu pilih “Baru: …”.</FieldError>
                    )}
                  </>
                ) : (
                  <span className="text-sm font-medium">{product.brand}</span>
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
                <Button onClick={startEdit}>Edit</Button>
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
