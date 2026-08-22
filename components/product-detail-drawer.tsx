'use client'

import { useState } from 'react'
import { copyToClipboard } from '@/lib/utils'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Separator } from '@/components/ui/separator'
import { Badge } from '@/components/ui/badge'
import type { GalleryPhoto } from './gallery-grid'

export interface ProductDetail extends GalleryPhoto {
  productName: string
  brand: string
  shopeeLink?: string | null
  tiktokLink?: string | null
  createdAt?: string
}

interface ProductDetailDrawerProps {
  product: ProductDetail | null
  open: boolean
  onClose: () => void
  onEdit?: (product: ProductDetail) => void
  onDelete?: (product: ProductDetail) => void
}

export function ProductDetailDrawer({
  product,
  open,
  onClose,
  onEdit,
  onDelete,
}: ProductDetailDrawerProps) {
  const [deleting, setDeleting] = useState(false)
  const [editing, setEditing] = useState(false)

  if (!product) return null

  const handleCopyShopee = async () => {
    if (!product.affiliateLink) return
    await copyToClipboard(product.affiliateLink)
    toast.success('Link Shopee disalin!')
  }

  const handleCopyTiktok = async () => {
    if (!product.tiktokLink) return
    await copyToClipboard(product.tiktokLink)
    toast.success('Link TikTok disalin!')
  }

  const handleDelete = async () => {
    setDeleting(true)
    try {
      // TODO: Call delete API endpoint
      console.log('Deleting product:', product.id)

      // Simulate async operation
      await new Promise(resolve => setTimeout(resolve, 500))

      toast.success('Foto dihapus')
      onClose()
      onDelete?.(product)
    } catch {
      toast.error('Gagal menghapus foto')
    } finally {
      setDeleting(false)
    }
  }

  const handleEdit = () => {
    setEditing(true)
    onEdit?.(product)
  }

  const handleSave = async () => {
    // TODO: Save edited changes
    console.log('Saving product:', product.id)
    setEditing(false)
    toast.success('Perubahan disimpan')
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
    <Sheet open={open} onOpenChange={onClose}>
      <SheetContent
        side="bottom"
        className="sm:max-w-[600px] max-w-[calc(100%-32px)] h-[300px] rounded-t-xl overflow-y-auto bg-white/80 dark:bg-black/80 backdrop-blur-sm border-0 mx-auto shadow-lg"
      >
        {/* Custom drag handle */}
        <div className="flex items-center justify-center pt-2 pb-4">
          <div className="w-12 h-1.5 bg-muted-foreground/30 rounded-full" />
        </div>

        <SheetHeader className="pb-4 px-4">
          <SheetTitle className="text-xl text-center">Detail Produk</SheetTitle>
          <SheetDescription className="text-center">
            Informasi lengkap foto dan link affiliate
          </SheetDescription>
        </SheetHeader>

        <Separator />

        {/* Field-based layout - no photo */}
        <div className="p-4 space-y-4">
          <FieldGroup className="space-y-4">
            {/* Brand */}
            <Field>
              <FieldLabel>Brand</FieldLabel>
              <div className="flex items-start gap-2">
                <span className="font-medium text-sm">{product.brand}</span>
                <Badge variant="secondary" className="ml-2">
                  {product.brand}
                </Badge>
              </div>
            </Field>

            {/* Product Name */}
            <Field>
              <FieldLabel>Nama Produk</FieldLabel>
              <div className="font-medium text-sm">{product.productName}</div>
            </Field>

            {/* PIC Name */}
            <Field>
              <FieldLabel>PIC</FieldLabel>
              <div className="text-sm">{product.picName || '—'}</div>
            </Field>

            <Separator />

            {/* Affiliate Link (primary) */}
            <Field>
              <FieldLabel>Shopee Link</FieldLabel>
              <div className="flex items-center gap-2">
                <Input
                  value={product.affiliateLink || ''}
                  readOnly
                  className="flex-1 truncate font-mono text-xs bg-secondary"
                  placeholder="Tidak ada link"
                />
                <Button size="sm" onClick={handleCopyShopee} disabled={!product.affiliateLink}>
                  Salin
                </Button>
              </div>
            </Field>

            {/* TikTok Link (optional) */}
            {product.tiktokLink && (
              <>
                <Separator />
                <Field>
                  <FieldLabel>TikTok Link</FieldLabel>
                  <div className="flex items-center gap-2">
                    <Input
                      value={product.tiktokLink}
                      readOnly
                      className="flex-1 truncate font-mono text-xs bg-secondary"
                    />
                    <Button size="sm" onClick={handleCopyTiktok}>
                      Salin
                    </Button>
                  </div>
                </Field>
              </>
            )}

            <Separator />

            {/* Created At */}
            <Field>
              <FieldLabel>Ditambahkan</FieldLabel>
              <div className="text-sm text-muted-foreground">
                {formatDate(product.uploadedAt)}
              </div>
            </Field>
          </FieldGroup>
        </div>

        <SheetFooter className="mt-4 pt-4 border-t px-4 pb-4">
          <div className="flex gap-2 w-full justify-center">
            <Button variant="outline" onClick={onClose} disabled={deleting || editing}>
              Batal
            </Button>

            {editing ? (
              <Button onClick={handleSave}>
                Simpan Perubahan
              </Button>
            ) : (
              <>
                <Button onClick={handleEdit}>
                  Edit
                </Button>
                <Button variant="destructive" onClick={handleDelete} disabled={deleting}>
                  Hapus
                </Button>
              </>
            )}
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
