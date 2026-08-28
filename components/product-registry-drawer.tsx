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
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import { type PicMemberOption } from './gallery-upload-sheet'
import { AffiliateLinkSection } from './affiliate-link-section'
import { EditProductDialog } from './edit-product-dialog'
import { CAROUSEL_DRAWER_WIDTH } from './product-detail-drawer'
import { formatDateTime } from '@/lib/format'

// Detail drawer for a REGISTRY product (Brand Product page). Visual design
// mirrors ProductDetailDrawer (photo drawer on the Content page) exactly.
// The direct catalog links and identity fields are read-only here — use the
// Edit dialog; affiliate links are managed per platform in this drawer.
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
  const [editing, setEditing] = useState(false)

  if (!product) return null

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
          <DrawerDescription>Informasi produk, link katalog langsung, dan link afiliasi</DrawerDescription>
        </DrawerHeader>

        <div className="max-h-[60vh] overflow-y-auto px-4 pb-2">
          <FieldGroup>
            <Field>
              <FieldLabel>Nama Produk</FieldLabel>
              <span className="text-sm font-medium">{product.productName}</span>
            </Field>

            <Field>
              <FieldLabel>Brand</FieldLabel>
              <span className="text-sm font-medium">{product.brand}</span>
            </Field>

            <Field>
              <FieldLabel>PIC</FieldLabel>
              <span className="text-sm">{product.picName || '—'}</span>
            </Field>

            <Separator />

            <Field>
              <FieldLabel htmlFor="registry-drawer-shopee">Link produk Shopee</FieldLabel>
              <div className="flex items-center gap-2">
                <Input
                  id="registry-drawer-shopee"
                  value={product.shopeeLink || ''}
                  readOnly
                  className="flex-1 truncate font-mono text-xs bg-secondary"
                  placeholder="Belum diisi"
                />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleCopy(product.shopeeLink ?? '', 'Link produk Shopee')}
                  disabled={!product.shopeeLink}
                >
                  Salin
                </Button>
              </div>
            </Field>

            <Field>
              <FieldLabel htmlFor="registry-drawer-tiktok">Link produk TikTok</FieldLabel>
              <div className="flex items-center gap-2">
                <Input
                  id="registry-drawer-tiktok"
                  value={product.tiktokLink ?? ''}
                  readOnly
                  className="flex-1 truncate font-mono text-xs bg-secondary"
                  placeholder="Belum diisi"
                />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleCopy(product.tiktokLink ?? '', 'Link produk TikTok')}
                  disabled={!product.tiktokLink}
                >
                  Salin
                </Button>
              </div>
            </Field>

            {/* Per-platform affiliate links, owned by an Akun Affiliate */}
            <AffiliateLinkSection productId={product.id} />

            <Separator />

            <Field>
              <FieldLabel>Dibuat</FieldLabel>
              <span className="text-sm text-muted-foreground">
                {formatDateTime(product.uploadedAt)}
              </span>
            </Field>
          </FieldGroup>
        </div>

        <DrawerFooter className="flex-row justify-center gap-2 border-t">
          <Button variant="outline" onClick={onClose}>
            Tutup
          </Button>
          <Button onClick={() => setEditing(true)}>Edit Produk</Button>
          <Button variant="destructive" onClick={() => setConfirmDelete(true)} disabled={deleting}>
            Hapus Produk
          </Button>
        </DrawerFooter>

      <EditProductDialog
        product={
          product
            ? {
                id: product.id,
                brand: product.brand,
                name: product.productName,
                shopeeLink: product.shopeeLink ?? '',
                tiktokLink: product.tiktokLink ?? null,
                picName: product.picName,
                picMemberId: product.picMemberId,
              }
            : null
        }
        open={editing}
        onClose={() => setEditing(false)}
        brandOptions={brandOptions}
        picMembers={picMembers}
      />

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
