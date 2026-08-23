'use client'

import { toast } from 'sonner'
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
import { CAROUSEL_DRAWER_WIDTH } from './product-detail-drawer'
import { formatDateTime } from '@/lib/format'

// Detail drawer for a REGISTRY product (Brand Product page). Visual design
// mirrors ProductDetailDrawer (photo drawer on the Content page) exactly,
// but it is read-only: product edit/delete flows don't exist yet, and the
// photo drawer's PATCH/DELETE hit /api/photos/{id} — the wrong target here.
export interface ProductRegistryDetail {
  id: string
  productName: string
  brand: string
  picName: string
  affiliateLink: string
  shopeeLink: string | null
  tiktokLink: string | null
  uploadedAt: string
}

interface ProductRegistryDrawerProps {
  product: ProductRegistryDetail | null
  open: boolean
  onClose: () => void
}

export function ProductRegistryDrawer({ product, open, onClose }: ProductRegistryDrawerProps) {
  if (!product) return null

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(`${label} disalin!`)
    } catch {
      toast.error('Gagal menyalin')
    }
  }

  return (
    <Drawer open={open} onOpenChange={(next) => !next && onClose()}>
      <DrawerContent className={`mx-auto ${CAROUSEL_DRAWER_WIDTH}`}>
        <DrawerHeader className="text-center">
          <DrawerTitle>Detail Produk</DrawerTitle>
          <DrawerDescription>Informasi lengkap produk dan link affiliate</DrawerDescription>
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
              <FieldLabel htmlFor="registry-drawer-shopee">Shopee Link</FieldLabel>
              <div className="flex items-center gap-2">
                <Input
                  id="registry-drawer-shopee"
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
                <FieldLabel htmlFor="registry-drawer-tiktok">TikTok Link</FieldLabel>
                <div className="flex items-center gap-2">
                  <Input
                    id="registry-drawer-tiktok"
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
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  )
}
