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
import { Button } from '@/components/ui/button'
import { ProductForGallery } from './product-gallery'
import {
  ProductCarouselModal,
  type ProductForCarousel,
} from './product-carousel-modal'
import { ProductRegistryDrawer } from './product-registry-drawer'
import { useMemo, useState } from 'react'
import { formatDateTime } from '@/lib/format'
import { affiliateAccountLabel, affiliateLinkLabel } from '@/lib/affiliate-labels'
import { canEditAffiliateLinks } from '@/lib/pages'
import { useCurrentUser } from '@/hooks/use-current-user'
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
  // Drawer opened from the row's Aksi button — bypasses the carousel so the
  // affiliate section is one click away. Same predicate as the register form
  // and the server gate, so the button never leads to a refused submit.
  const { user: currentUser } = useCurrentUser()
  const [actionProduct, setActionProduct] = useState<ProductForGallery | null>(null)
  const showAffiliateAction = currentUser === null || canEditAffiliateLinks(currentUser)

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

  // One mapping, three drawer call sites (carousel, photo-less row, Aksi).
  // The registry item IS the primary product row, so the snapshot mirrors it.
  const toDrawerProduct = (p: ProductForGallery) => ({
    id: p.id,
    productName: p.name,
    brand: p.brand,
    picName: p.picName ?? '',
    picMemberId: p.picMemberId ?? null,
    affiliateLink: p.shopeeLink,
    shopeeLink: p.shopeeLink,
    tiktokLink: p.tiktokLink ?? null,
    uploadedAt: p.createdAt,
  })

  return (
    <div className="flex flex-col gap-4">
      {/* Table — native shadcn: the component's own container is
          overflow-x-auto and the table is w-full, so column widths are left to
          the browser's content-based sizing. No min-w, no table-fixed, no
          per-column widths: scrolling is accepted, and forcing widths here
          fights the component instead of using it. */}
      <div className="rounded-md border overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Foto</TableHead>
              <TableHead>Brand</TableHead>
              <TableHead>Nama Produk</TableHead>
              <TableHead>Link produk Shopee</TableHead>
              <TableHead>Link produk TikTok</TableHead>
              <TableHead>{affiliateLinkLabel('shopee')}</TableHead>
              <TableHead>{affiliateAccountLabel('shopee')}</TableHead>
              <TableHead>{affiliateLinkLabel('tiktok')}</TableHead>
              <TableHead>{affiliateAccountLabel('tiktok')}</TableHead>
              <TableHead>PIC</TableHead>
              <TableHead>Dibuat</TableHead>
              {showAffiliateAction && <TableHead className="text-right">Aksi</TableHead>}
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

                {/* Link produk — catalog URL, no commission tracking */}
                <TableCell>
                  <LinkCell link={product.shopeeLink} />
                </TableCell>
                <TableCell>
                  <LinkCell link={product.tiktokLink} />
                </TableCell>

                {/* Affiliate - Link Shopee */}
                <TableCell>
                  <LinkCell link={product.affiliateLinks?.shopee?.link} />
                </TableCell>

                {/* Affiliate - Akun Shopee — pemilik link, penerima komisi */}
                <TableCell>
                  {product.affiliateLinks?.shopee?.accountName ? (
                    <Badge variant="outline">{product.affiliateLinks.shopee.accountName}</Badge>
                  ) : (
                    <span className="text-muted-foreground text-sm">—</span>
                  )}
                </TableCell>

                {/* Affiliate - Link TikTok */}
                <TableCell>
                  <LinkCell link={product.affiliateLinks?.tiktok?.link} />
                </TableCell>

                {/* Affiliate - Akun TikTok */}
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

                {/* Aksi — straight to the drawer's affiliate section, skipping
                    the carousel a row click opens. */}
                {showAffiliateAction && (
                  <TableCell className="text-right">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={(e) => {
                        e.stopPropagation()
                        setActionProduct(product)
                      }}
                    >
                      Lengkapi
                    </Button>
                  </TableCell>
                )}
              </TableRow>
            ))}

            {products.length === 0 && (
              <TableRow>
                <TableCell colSpan={showAffiliateAction ? 12 : 11} className="text-center py-8">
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
          // Registry surface: Edit opens the side panel beside the photo.
          registryEdit={{ brandOptions, picMembers }}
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
          product={toDrawerProduct(selectedProduct)}
          open
          onClose={() => setSelectedProduct(null)}
          brandOptions={brandOptions}
          picMembers={picMembers}
        />
      )}

      {/* Drawer opened from the Aksi button — same drawer, one click closer. */}
      {actionProduct && (
        <ProductRegistryDrawer
          product={toDrawerProduct(actionProduct)}
          open
          onClose={() => setActionProduct(null)}
          brandOptions={brandOptions}
          picMembers={picMembers}
        />
      )}

    </div>
  )
}

/**
 * One link cell — used by both the product-link and affiliate-link columns.
 * Empty (—) when unset; its meaning differs per column and the header says
 * which, so nothing is inferred from the dash alone.
 *
 * `max-w` caps a long URL instead of letting one row dictate the column's
 * width; the browser still sizes the column from its content.
 */
function LinkCell({ link }: { link?: string | null }) {
  if (!link) return <span className="text-muted-foreground text-sm">—</span>
  return (
    <a
      href={link}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      title={link}
      className="inline-block max-w-[200px] truncate align-middle text-sm text-primary hover:underline"
    >
      {link}
    </a>
  )
}
