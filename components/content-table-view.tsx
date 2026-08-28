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
import { ProductCarouselModal } from './product-carousel-modal'
import { QuickReportDialog, type QuickReportContent } from './quick-report-dialog'
import type { GalleryPhoto } from './gallery-grid'
import { JENIS_LABELS, libraryItemLabel } from '@/lib/photos'
import { formatDateTime } from '@/lib/format'
import { useState } from 'react'

// List view on the Content page. Filtering happens in ContentViewSwitcher
// (shared with Gallery view); clicking a row opens the same carousel modal.
export function ContentTableView({ contents }: { contents: GalleryPhoto[] }) {
  const [selectedSlideIndex, setSelectedSlideIndex] = useState<number>(0)
  const [showCarousel, setShowCarousel] = useState(false)
  // Quick Report target — a row's own report dialog.
  const [quickReport, setQuickReport] = useState<QuickReportContent | null>(null)

  // The image modal only plays single contents & carousels.
  const imageItems = contents.filter((p) => p.jenis !== 'reel')
  const modalItems = imageItems.map((p) => ({
    ...p,
    // The modal displays the PRIMARY product's identity.
    productName: p.products[0]?.productName ?? '',
    brand: p.products[0]?.brand ?? '',
    extraFilenames: p.slideFilenames ?? [],
  }))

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
              <TableHead>ID Content</TableHead>
              <TableHead>Konten</TableHead>
              <TableHead>Jenis</TableHead>
              <TableHead>Produk</TableHead>
              <TableHead>PIC</TableHead>
              <TableHead>Diunggah</TableHead>
              <TableHead className="w-0"><span className="sr-only">Aksi</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {contents.map((photo) => (
              <TableRow
                key={photo.id}
                onClick={() => openCarousel(photo)}
                className={`${photo.jenis === 'reel' ? '' : 'cursor-pointer'} hover:bg-accent/50`}
              >
                {/* ID Content — server-assigned identity ("NNN-S/C/R") */}
                <TableCell className="font-mono text-sm whitespace-nowrap">
                  {photo.contentCode ?? '—'}
                </TableCell>

                {/* Media-only preview — the list identifies items via other columns */}
                <TableCell>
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
                </TableCell>

                {/* Jenis */}
                <TableCell>
                  <Badge variant="outline">{JENIS_LABELS[photo.jenis] ?? photo.jenis}</Badge>
                </TableCell>

                {/* PRIMARY product identity + extra featured count */}
                <TableCell className="max-w-56">
                  {photo.products[0] ? (
                    <div className="flex items-center gap-1.5">
                      <span className="truncate">
                        {[photo.products[0].brand, photo.products[0].productName]
                          .map((s) => s.trim())
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                      {photo.products.length > 1 && (
                        <Badge variant="secondary" className="shrink-0">
                          +{photo.products.length - 1}
                        </Badge>
                      )}
                    </div>
                  ) : (
                    <span className="text-muted-foreground text-sm">—</span>
                  )}
                </TableCell>

                {/* PIC */}
                <TableCell>
                  {photo.picName ? <Badge variant="outline">{photo.picName}</Badge> : <span className="text-muted-foreground text-sm">—</span>}
                </TableCell>

                {/* Uploaded At */}
                <TableCell>
                  <span className="text-sm text-muted-foreground">
                    {formatDateTime(photo.uploadedAt)}
                  </span>
                </TableCell>

                {/* Quick Report — stopPropagation: the row itself opens the carousel */}
                <TableCell className="w-0">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 whitespace-nowrap"
                    onClick={(e) => {
                      e.stopPropagation()
                      setQuickReport(photo)
                    }}
                  >
                    Quick Report
                  </Button>
                </TableCell>
              </TableRow>
            ))}

            {contents.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} className="text-center py-8">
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

      {/* One-click report: prefilled from the content, row lands on /upload */}
      <QuickReportDialog content={quickReport} open={quickReport !== null} onOpenChange={(open) => !open && setQuickReport(null)} />
    </div>
  )
}
