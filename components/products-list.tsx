'use client'

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { ProductForGallery } from './product-gallery'
import {
  ProductCarouselModal,
  type ProductForCarousel,
} from './product-carousel-modal'
import { ProductRegistryDrawer } from './product-registry-drawer'
import { useMemo, useState } from 'react'
import { formatDateTime } from '@/lib/format'
import { type PicMemberOption } from './gallery-upload-sheet'

// List view on Brand Product. Filtering happens in ProductViewSwitcher
// (shared with Gallery view); this component renders the slice it receives.
// Row click mirrors the Gallery view: a photo product opens the same 9:16
// carousel (Edit → registry drawer); a photo-less product opens the
// registry drawer directly.
export function ProductsList({
  products,
  extraFilenames,
  picMembers,
}: {
  products: ProductForGallery[]
  /** Product-OWNED extra slides per product id (reorderable via PATCH photoOrder). */
  extraFilenames: Record<string, string[]>
  /** Active human team members — fed to the edit drawer's PIC Select. */
  picMembers: PicMemberOption[]
}) {
  const [selectedSlideIndex, setSelectedSlideIndex] = useState<number>(0)
  const [showCarousel, setShowCarousel] = useState(false)
  const [selectedProduct, setSelectedProduct] = useState<ProductForGallery | null>(null)

  // Same slide mapping as ProductGallery so both views share one carousel.
  // Extra slots are product-owned photos only (see page.tsx).
  const carouselItems = useMemo<ProductForCarousel[]>(
    () =>
      products
        .filter((p) => p.photoFilename)
        .map((p) => ({
          id: p.id,
          filename: p.photoFilename as string,
          extraFilenames: extraFilenames[p.id] ?? [],
          jenis: 'single_photo' as const,
          judul: null,
          picName: p.picName ?? '',
          picMemberId: p.picMemberId ?? null,
          uploadedAt: p.createdAt,
          // A registry item IS one (primary) product — snapshot mirrors it.
          productName: p.name,
          brand: p.brand,
          products: [
            {
              productId: p.id,
              productName: p.name,
              brand: p.brand,
              shopeeLink: p.shopeeLink,
              tiktokLink: p.tiktokLink ?? null,
              affiliateLink: p.shopeeLink,
            },
          ],
        })),
    [products, extraFilenames],
  )

  const openRow = (product: ProductForGallery) => {
    if (!product.photoFilename) {
      setSelectedProduct(product)
      return
    }
    const index = carouselItems.findIndex((p) => p.filename === product.photoFilename)
    setSelectedSlideIndex(index !== -1 ? index : 0)
    setShowCarousel(true)
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Table */}
      <div className="rounded-md border overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nama Produk</TableHead>
              <TableHead>Brand</TableHead>
              <TableHead>Shopee Link</TableHead>
              <TableHead>TikTok Link</TableHead>
              <TableHead>PIC</TableHead>
              <TableHead>Dibuat</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {products.map((product) => (
              <TableRow
                key={product.id}
                onClick={() => openRow(product)}
                className="cursor-pointer hover:bg-accent/50"
              >
                {/* Product Name with photo thumbnail */}
                <TableCell className="font-medium">
                  <div className="flex items-center gap-3">
                    {product.photoFilename ? (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={`/photos/${product.photoFilename}`}
                          alt={product.name}
                          loading="lazy"
                          decoding="async"
                          className="h-8 w-8 rounded object-cover"
                        />
                        <span>{product.name}</span>
                      </>
                    ) : (
                      <span>{product.name}</span>
                    )}
                  </div>
                </TableCell>

                {/* Brand */}
                <TableCell>
                  {product.brand && (
                    <Badge variant="secondary">{product.brand}</Badge>
                  )}
                </TableCell>

                {/* Shopee Link */}
                <TableCell>
                  <a
                    href={product.shopeeLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex items-center gap-1 text-sm text-primary hover:underline truncate max-w-[200px]"
                  >
                    <span className="truncate">{product.shopeeLink}</span>
                  </a>
                </TableCell>

                {/* TikTok Link */}
                <TableCell>
                  {product.tiktokLink ? (
                    <a
                      href={product.tiktokLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="text-sm text-primary hover:underline truncate max-w-[200px] inline-block"
                    >
                      {product.tiktokLink}
                    </a>
                  ) : (
                    <span className="text-muted-foreground text-sm">—</span>
                  )}
                </TableCell>

                {/* PIC */}
                <TableCell>
                  {product.picName ? (
                    <Badge variant="outline">{product.picName}</Badge>
                  ) : (
                    <span className="text-muted-foreground text-sm">—</span>
                  )}
                </TableCell>

                {/* Created At */}
                <TableCell>
                  <span className="text-sm text-muted-foreground">
                    {formatDateTime(product.createdAt)}
                  </span>
                </TableCell>
              </TableRow>
            ))}

            {products.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="text-center py-8">
                  <p className="text-muted-foreground">Tidak ada produk yang cocok.</p>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {/* Same carousel as the Gallery view (Edit → registry drawer) */}
      {showCarousel && (
        <ProductCarouselModal
          products={carouselItems}
          initialIndex={selectedSlideIndex}
          overlay="product"
          showReportActions={false}
          onClose={() => setShowCarousel(false)}
          renderDrawer={(product, open, onDrawerClose) => (
            <ProductRegistryDrawer
              product={{
                id: product.id,
                productName: product.productName,
                brand: product.brand,
                picName: product.picName,
                picMemberId: product.picMemberId ?? null,
                // The registry item IS the primary product row.
                affiliateLink: product.products[0]?.affiliateLink ?? '',
                shopeeLink: product.products[0]?.shopeeLink ?? '',
                tiktokLink: product.products[0]?.tiktokLink ?? null,
                uploadedAt: product.uploadedAt,
              }}
              open={open}
              onClose={onDrawerClose}
              brandOptions={Array.from(new Set(products.map((p) => p.brand).filter(Boolean))).sort()}
              picMembers={picMembers}
            />
          )}
        />
      )}

      {/* Registry drawer for rows without a photo */}
      {selectedProduct && !selectedProduct.photoFilename && (
        <ProductRegistryDrawer
          product={{
            id: selectedProduct.id,
            productName: selectedProduct.name,
            brand: selectedProduct.brand,
            picName: selectedProduct.picName ?? '',
            picMemberId: selectedProduct.picMemberId ?? null,
            affiliateLink: selectedProduct.shopeeLink,
            shopeeLink: selectedProduct.shopeeLink,
            tiktokLink: selectedProduct.tiktokLink ?? null,
            uploadedAt: selectedProduct.createdAt,
          }}
          open
          onClose={() => setSelectedProduct(null)}
          brandOptions={Array.from(new Set(products.map((p) => p.brand).filter(Boolean))).sort()}
          picMembers={picMembers}
        />
      )}

    </div>
  )
}
