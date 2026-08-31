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

  // Brand options for the edit drawer. Memoized because it was rebuilt inline
  // on every render — including the two drawer call sites below — while it only
  // changes when the product list does.
  const brandOptions = useMemo(
    () => Array.from(new Set(products.map((p) => p.brand).filter(Boolean))).sort(),
    [products],
  )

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
              <TableHead>Foto</TableHead>
              <TableHead>Brand</TableHead>
              <TableHead>Nama Produk</TableHead>
              <TableHead>Link Affiliate Shopee</TableHead>
              <TableHead>Akun Shopee</TableHead>
              <TableHead>Link Affiliate TikTok</TableHead>
              <TableHead>Akun TikTok</TableHead>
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
                {/* Foto — thumbnail saja, namanya menyusul di kolom berikutnya. */}
                <TableCell>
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
                    </>
                  ) : (
                    <span className="text-muted-foreground text-sm">—</span>
                  )}
                </TableCell>

                {/* Brand */}
                <TableCell>
                  {product.brand && (
                    <Badge variant="secondary">{product.brand}</Badge>
                  )}
                </TableCell>

                {/* Nama Produk */}
                <TableCell className="font-medium">{product.name}</TableCell>

                {/* Link Affiliate Shopee */}
                <TableCell>
                  <AffiliateLinkCell link={product.affiliateLinks?.shopee?.link} />
                </TableCell>

                {/* Akun Shopee — pemilik link, penerima komisi */}
                <TableCell>
                  {product.affiliateLinks?.shopee?.accountName ? (
                    <Badge variant="outline">{product.affiliateLinks.shopee.accountName}</Badge>
                  ) : (
                    <span className="text-muted-foreground text-sm">—</span>
                  )}
                </TableCell>

                {/* Link Affiliate TikTok */}
                <TableCell>
                  <AffiliateLinkCell link={product.affiliateLinks?.tiktok?.link} />
                </TableCell>

                {/* Akun TikTok */}
                <TableCell>
                  {product.affiliateLinks?.tiktok?.accountName ? (
                    <Badge variant="outline">{product.affiliateLinks.tiktok.accountName}</Badge>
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
                <TableCell colSpan={9} className="text-center py-8">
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
              brandOptions={brandOptions}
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
          brandOptions={brandOptions}
          picMembers={picMembers}
        />
      )}

    </div>
  )
}

/**
 * One affiliate link cell. Empty (—) when the product has no affiliate link on
 * that platform yet — it is still on its direct catalog link, which is not an
 * affiliate link and deliberately not shown in this column.
 */
function AffiliateLinkCell({ link }: { link?: string }) {
  if (!link) return <span className="text-muted-foreground text-sm">—</span>
  return (
    <a
      href={link}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className="inline-block max-w-[200px] truncate text-sm text-primary hover:underline"
    >
      {link}
    </a>
  )
}
