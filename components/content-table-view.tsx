'use client'

import { useState } from 'react'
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
import { ProductCarouselModal } from './product-carousel-modal'
import type { GalleryPhoto } from './gallery-grid'
import { effectiveAffiliateLink } from '@/lib/photos'
import { formatDateTime } from '@/lib/format'

// Table View on the Content page — mirrors ProductsList on Brand Product:
// search + brand/PIC filters above a table; clicking a row opens the same
// carousel modal used by Album View.
export function ContentTableView({ photos }: { photos: GalleryPhoto[] }) {
  const [search, setSearch] = useState('')
  const [brandFilter, setBrandFilter] = useState('all')
  const [picFilter, setPicFilter] = useState('all')
  const [selectedSlideIndex, setSelectedSlideIndex] = useState<number>(0)
  const [showCarousel, setShowCarousel] = useState(false)

  const brands = Array.from(new Set(photos.map((p) => p.brand).filter(Boolean)))
  const pics = Array.from(new Set(photos.map((p) => p.picName).filter(Boolean)))

  const filtered = photos.filter((photo) => {
    const q = search.trim().toLowerCase()
    const matchSearch =
      !q ||
      photo.productName.toLowerCase().includes(q) ||
      photo.brand.toLowerCase().includes(q)
    const matchBrand = brandFilter === 'all' || photo.brand === brandFilter
    const matchPic = picFilter === 'all' || photo.picName === picFilter
    return matchSearch && matchBrand && matchPic
  })

  const openCarousel = (photo: GalleryPhoto) => {
    const index = filtered.findIndex((p) => p.filename === photo.filename)
    setSelectedSlideIndex(index !== -1 ? index : 0)
    setShowCarousel(true)
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama produk atau brand..."
            className="pl-9"
          />
        </div>

        <Select value={brandFilter} onValueChange={setBrandFilter}>
          <SelectTrigger className="w-[160px]">
            <SelectValue placeholder="Brand" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Semua Brand</SelectItem>
            {brands.map((b) => (
              <SelectItem key={b} value={b}>
                {b}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={picFilter} onValueChange={setPicFilter}>
          <SelectTrigger className="w-[160px]">
            <SelectValue placeholder="PIC" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Semua PIC</SelectItem>
            {pics.map((p) => (
              <SelectItem key={p} value={p}>
                {p}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <span className="text-sm text-muted-foreground ml-auto">
          {filtered.length} dari {photos.length} konten
        </span>
      </div>

      {/* Table */}
      <div className="rounded-md border overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Konten</TableHead>
              <TableHead>Brand</TableHead>
              <TableHead>PIC</TableHead>
              <TableHead>Shopee Link</TableHead>
              <TableHead>Diunggah</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.map((photo) => (
              <TableRow
                key={photo.id}
                onClick={() => openCarousel(photo)}
                className="cursor-pointer hover:bg-accent/50"
              >
                {/* Thumbnail + product name */}
                <TableCell className="font-medium">
                  <div className="flex items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`/photos/${photo.filename}`}
                      alt={photo.productName}
                      loading="lazy"
                      decoding="async"
                      className="h-8 w-8 rounded object-cover"
                    />
                    <span>{photo.productName}</span>
                  </div>
                </TableCell>

                {/* Brand */}
                <TableCell>{photo.brand ? <Badge variant="secondary">{photo.brand}</Badge> : '—'}</TableCell>

                {/* PIC */}
                <TableCell>
                  {photo.picName ? <Badge variant="outline">{photo.picName}</Badge> : <span className="text-muted-foreground text-sm">—</span>}
                </TableCell>

                {/* Shopee Link */}
                <TableCell>
                  {photo.affiliateLink || photo.shopeeLink ? (
                    <a
                      href={effectiveAffiliateLink(photo)}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center text-sm text-primary hover:underline max-w-[200px]"
                    >
                      <span className="truncate">{photo.affiliateLink}</span>
                    </a>
                  ) : (
                    <span className="text-muted-foreground text-sm">—</span>
                  )}
                </TableCell>

                {/* Uploaded At */}
                <TableCell>
                  <span className="text-sm text-muted-foreground">
                    {formatDateTime(photo.uploadedAt)}
                  </span>
                </TableCell>
              </TableRow>
            ))}

            {filtered.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="text-center py-8">
                  <p className="text-muted-foreground">Tidak ada konten yang cocok.</p>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {/* Same carousel modal as Album View */}
      {showCarousel && (
        <ProductCarouselModal
          products={filtered}
          initialIndex={selectedSlideIndex}
          onClose={() => setShowCarousel(false)}
        />
      )}
    </div>
  )
}
