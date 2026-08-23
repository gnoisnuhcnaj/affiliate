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
import { ProductCarouselModal } from './product-carousel-modal'
import type { GalleryPhoto } from './gallery-grid'
import { formatDateTime } from '@/lib/format'
import { useState } from 'react'

// List view on the Content page. Filtering happens in ContentViewSwitcher
// (shared with Gallery view); clicking a row opens the same carousel modal.
export function ContentTableView({ photos }: { photos: GalleryPhoto[] }) {
  const [selectedSlideIndex, setSelectedSlideIndex] = useState<number>(0)
  const [showCarousel, setShowCarousel] = useState(false)

  const openCarousel = (photo: GalleryPhoto) => {
    const index = photos.findIndex((p) => p.filename === photo.filename)
    setSelectedSlideIndex(index !== -1 ? index : 0)
    setShowCarousel(true)
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-md border overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Konten</TableHead>
              <TableHead>Brand</TableHead>
              <TableHead>PIC</TableHead>
              <TableHead>Comment</TableHead>
              <TableHead>Diunggah</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {photos.map((photo) => (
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

                {/* Comment */}
                <TableCell>
                  {photo.comment ? (
                    <span className="block max-w-[220px] truncate text-sm" title={photo.comment}>
                      {photo.comment}
                    </span>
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

            {photos.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="text-center py-8">
                  <p className="text-muted-foreground">Tidak ada konten yang cocok.</p>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {/* Same carousel modal as Gallery view */}
      {showCarousel && (
        <ProductCarouselModal
          products={photos}
          initialIndex={selectedSlideIndex}
          onClose={() => setShowCarousel(false)}
        />
      )}
    </div>
  )
}
