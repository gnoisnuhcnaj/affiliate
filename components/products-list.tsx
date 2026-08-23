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
import { ProductDetailSheet } from './product-detail-sheet'
import { useState } from 'react'
import { formatDateTime } from '@/lib/format'

// List view on Brand Product. Filtering happens in ProductViewSwitcher
// (shared with Gallery view); this component renders the slice it receives.
export function ProductsList({ products }: { products: ProductForGallery[] }) {
  const [selectedProduct, setSelectedProduct] = useState<ProductForGallery | null>(null)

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
                onClick={() => setSelectedProduct(product)}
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

      {/* Product Detail Sheet */}
      <ProductDetailSheet
        product={selectedProduct}
        onClose={() => setSelectedProduct(null)}
      />
    </div>
  )
}
