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
import { JENIS_LABELS, libraryItemLabel } from '@/lib/photos'
import { formatDateTime } from '@/lib/format'
import { useState } from 'react'

// List view on the Content page. Filtering happens in ContentViewSwitcher
// (shared with Gallery view); clicking a row opens the same carousel modal.
export function ContentTableView({ photos }: { photos: GalleryPhoto[] }) {
  const [selectedSlideIndex, setSelectedSlideIndex] = useState<number>(0)
  const [showCarousel, setShowCarousel] = useState(false)

  // The image modal only plays single photos & carousels.
  const imageItems = photos.filter((p) => p.jenis !== 'reel')
  const modalItems = imageItems.map((p) => ({ ...p, extraFilenames: p.slideFilenames ?? [] }))

  const openCarousel = (photo: GalleryPhoto) => {
    if (photo.jenis === 'reel') return // reels play inline in the thumbnail
    const index = imageItems.findIndex((p) => p.id === photo.id)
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
              <TableHead>Jenis</TableHead>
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
                className={`${photo.jenis === 'reel' ? '' : 'cursor-pointer'} hover:bg-accent/50`}
              >
                {/* Thumbnail + display label */}
                <TableCell className="font-medium">
                  <div className="flex items-center gap-3">
                    {photo.jenis === 'reel' ? (
                      <video
                        src={`/videos/${photo.videoFilename ?? ''}`}
                        controls
                        preload="metadata"
                        className="h-8 w-8 rounded bg-black object-cover"
                      />
                    ) : (
                      <span className="relative inline-block">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={`/photos/${photo.filename}`}
                          alt={libraryItemLabel(photo)}
                          loading="lazy"
                          decoding="async"
                          className="h-8 w-8 rounded object-cover"
                        />
                        {photo.jenis === 'carousel' && (
                          <span className="absolute -right-1.5 -top-1.5 rounded-full bg-primary px-1 text-[10px] font-medium leading-4 text-primary-foreground">
                            ×{1 + (photo.slideFilenames?.length ?? 0)}
                          </span>
                        )}
                      </span>
                    )}
                    <span>{libraryItemLabel(photo)}</span>
                  </div>
                </TableCell>

                {/* Jenis */}
                <TableCell>
                  <Badge variant="outline">{JENIS_LABELS[photo.jenis] ?? photo.jenis}</Badge>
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
                <TableCell colSpan={6} className="text-center py-8">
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
          products={modalItems}
          initialIndex={selectedSlideIndex}
          onClose={() => setShowCarousel(false)}
        />
      )}
    </div>
  )
}
