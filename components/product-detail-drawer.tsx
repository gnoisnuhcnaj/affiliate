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
import { Input } from '@/components/ui/input'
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

  // Form fields (edit mode)
  const [productName, setProductName] = useState('')
  const [brand, setBrand] = useState('')
  const [picName, setPicName] = useState('')

  // Sync form state whenever the drawer opens for a product
  useEffect(() => {
    if (open && product) {
      setProductName(product.productName ?? '')
      setBrand(product.brand ?? '')
      setPicName(product.picName ?? '')
      setEditing(false)
      setAttempted(false)
    }
  }, [open, product])

  if (!product) return null

  // Linked photos inherit name/brand from the product registry (ADR-0001):
  // editing them on the photo would be silently overridden by the registry,
  // so they stay read-only. PIC lives only on the photo — always editable.
  const linkedToProduct = product.productId !== null

  const picNameFilled = picName.trim().length > 0

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(`${label} disalin!`)
    } catch {
      toast.error('Gagal menyalin')
    }
  }

  const startEdit = () => {
    setProductName(product.productName ?? '')
    setBrand(product.brand ?? '')
    setPicName(product.picName ?? '')
    setAttempted(false)
    setEditing(true)
  }

  const handleSave = async () => {
    setAttempted(true)
    if (!picNameFilled) return
    setSaving(true)
    try {
      const res = await fetch(`/api/photos/${product.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...(linkedToProduct ? {} : { productName: productName.trim(), brand: brand.trim() }),
          picName: picName.trim(),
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
              <Field>
                <FieldLabel htmlFor="drawer-product-name">Nama Produk</FieldLabel>
                {editing && !linkedToProduct ? (
                  <>
                    <Input
                      id="drawer-product-name"
                      value={productName}
                      onChange={(e) => setProductName(e.target.value)}
                      aria-invalid={attempted && !productName.trim()}
                    />
                    {attempted && !productName.trim() && (
                      <FieldError>Nama produk wajib diisi</FieldError>
                    )}
                  </>
                ) : (
                  <span className="text-sm font-medium">{product.productName}</span>
                )}
              </Field>

              <Field>
                <FieldLabel htmlFor="drawer-brand">Brand</FieldLabel>
                {editing && !linkedToProduct ? (
                  <>
                    <Input
                      id="drawer-brand"
                      value={brand}
                      onChange={(e) => setBrand(e.target.value)}
                      aria-invalid={attempted && !brand.trim()}
                    />
                    {attempted && !brand.trim() && <FieldError>Brand wajib diisi</FieldError>}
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

              {editing && linkedToProduct && (
                <p className="text-xs text-muted-foreground">
                  Nama produk, brand, dan link mengikuti produk terdaftar — ubah lewat halaman Produk.
                </p>
              )}

              <Separator />

              {/* Links are snapshots of the linked product (ADR-0001) — always read-only */}
              <Field>
                <FieldLabel htmlFor="drawer-shopee">Shopee Link</FieldLabel>
                <div className="flex items-center gap-2">
                  <Input
                    id="drawer-shopee"
                    value={product.affiliateLink || ''}
                    readOnly
                    className="flex-1 truncate font-mono text-xs bg-secondary"
                    placeholder="Tidak ada link"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleCopy(product.affiliateLink, 'Link Shopee')}
                    disabled={!product.affiliateLink}
                  >
                    Salin
                  </Button>
                </div>
              </Field>

              {product.tiktokLink && (
                <Field>
                  <FieldLabel htmlFor="drawer-tiktok">TikTok Link</FieldLabel>
                  <div className="flex items-center gap-2">
                    <Input
                      id="drawer-tiktok"
                      value={product.tiktokLink}
                      readOnly
                      className="flex-1 truncate font-mono text-xs bg-secondary"
                    />
                    <Button size="sm" variant="outline" onClick={() => handleCopy(product.tiktokLink!, 'Link TikTok')}>
                      Salin
                    </Button>
                  </div>
                </Field>
              )}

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
