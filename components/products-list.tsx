'use client'

import { Search } from 'lucide-react'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { ProductForGallery } from './product-gallery'
import { ProductDetailSheet } from './product-detail-sheet'
import { useState } from 'react'
import { formatDateTime } from '@/lib/format'

export function ProductsList({ products }: { products: ProductForGallery[] }) {
  const [selectedProduct, setSelectedProduct] = useState<ProductForGallery | null>(null)
  const [search, setSearch] = useState('')
  const [brandFilter, setBrandFilter] = useState('all')
  const [picFilter, setPicFilter] = useState('all')

  // Get unique filters (narrow out empty/null PIC values)
  const brands = Array.from(new Set(products.map((p) => p.brand).filter(Boolean)))
  const pics = Array.from(
    new Set(products.map((p) => p.picName).filter((p): p is string => Boolean(p))),
  )

  // Filter products
  const filtered = products.filter(product => {
    const matchSearch = !search ||
      product.name.toLowerCase().includes(search.toLowerCase()) ||
      product.brand.toLowerCase().includes(search.toLowerCase()) ||
      (product.picName?.toLowerCase().includes(search.toLowerCase()))

    const matchBrand = brandFilter === 'all' || product.brand === brandFilter
    const matchPic = picFilter === 'all' || product.picName === picFilter

    return matchSearch && matchBrand && matchPic
  })

  return (
    <div className="flex flex-col gap-4">
      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama, brand, atau PIC..."
            className="pl-9"
          />
        </div>

        <Select value={brandFilter} onValueChange={setBrandFilter}>
          <SelectTrigger className="w-[160px]">
            <SelectValue placeholder="Brand" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Semua Brand</SelectItem>
            {brands.map(b => (
              <SelectItem key={b} value={b}>{b}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={picFilter} onValueChange={setPicFilter}>
          <SelectTrigger className="w-[160px]">
            <SelectValue placeholder="PIC" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Semua PIC</SelectItem>
            {pics.map(p => (
              <SelectItem key={p} value={p}>{p}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <span className="text-sm text-muted-foreground ml-auto">
          {filtered.length} dari {products.length} produk
        </span>
      </div>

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
            {filtered.map((product) => (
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

            {filtered.length === 0 && (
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
