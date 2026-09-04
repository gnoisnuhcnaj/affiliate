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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { MoreHorizontal } from 'lucide-react'
import { ProductCarouselModal } from './product-carousel-modal'
import { QuickReportPopover, type QuickReportContent } from './quick-report-popover'
import type { GalleryPhoto } from './gallery-grid'
import {
  CREATION_METHOD_LABELS,
  JENIS_LABELS,
  libraryItemLabel,
  mediaKindFor,
  mediaProxyUrl,
} from '@/lib/photos'
import { formatDateTime } from '@/lib/format'
import { useMemo, useState } from 'react'

// List view on the Content page. Filtering happens in ContentViewSwitcher
// (shared with Gallery view); clicking a row opens the same carousel modal.
export function ContentTableView({ contents }: { contents: GalleryPhoto[] }) {
  const [selectedSlideIndex, setSelectedSlideIndex] = useState<number>(0)
  const [showCarousel, setShowCarousel] = useState(false)
  // Quick Report popover — a row's own report, anchored to its trigger button.
  const [quickReport, setQuickReport] = useState<QuickReportContent | null>(null)
  // When that popover was opened. Stamped at the menu click, NOT at mount: the
  // menu restores focus to its own trigger as it unmounts, and that handoff's
  // last hop lands seconds later — see keepOpenDuringFocusHandoff.
  const [quickReportOpenedAt, setQuickReportOpenedAt] = useState(0)
  // Which row's action menu is open — the Edit item opens the row's carousel.
  const [menuRowId, setMenuRowId] = useState<string | null>(null)

  // The image modal only plays single contents & carousels. Memoized: both
  // derivations were rebuilt on every render (they only change with `contents`),
  // matching how gallery-grid.tsx already does it.
  const imageItems = useMemo(() => contents.filter((p) => p.jenis !== 'reel'), [contents])
  const modalItems = useMemo(
    () =>
      imageItems.map((p) => ({
        ...p,
        // The modal displays the PRIMARY product's identity.
        productName: p.products[0]?.productName ?? '',
        brand: p.products[0]?.brand ?? '',
        extraFilenames: p.slideFilenames ?? [],
      })),
    [imageItems],
  )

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
              <TableHead>Metode Creation</TableHead>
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
                  {/* The previewed slot can be a video for a reel OR for a
                      carousel whose cover is one — render it as a video then. */}
                  {photo.jenis === 'reel' || mediaKindFor(photo.filename) === 'video' ? (
                    <video
                      src={mediaProxyUrl(photo.jenis === 'reel' ? (photo.videoFilename ?? '') : photo.filename)}
                      controls
                      preload="metadata"
                      className="h-8 w-8 rounded bg-black object-cover"
                    />
                  ) : (
                    <span className="relative inline-block">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={mediaProxyUrl(photo.filename)}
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

                {/* Metode Creation — same classification family as Jenis, so it
                    sits right beside it. `secondary` reads as "not yet filled
                    in" next to the filled `outline` method badges. */}
                <TableCell>
                  {photo.creationMethod ? (
                    <Badge variant="outline">
                      {CREATION_METHOD_LABELS[photo.creationMethod]}
                    </Badge>
                  ) : (
                    <Badge variant="secondary">Belum diisi</Badge>
                  )}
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

                {/* Row actions — stopPropagation: the row itself opens the carousel.
                    Edit opens the row's carousel (same morph surface as a click);
                    Quick Report opens the popover anchored to this row. */}
                <TableCell className="w-0">
                  <DropdownMenu
                    open={menuRowId === photo.id}
                    onOpenChange={(open) => setMenuRowId(open ? photo.id : null)}
                  >
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Aksi untuk ${photo.contentCode ?? 'konten'}`}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                      <DropdownMenuItem
                        onSelect={() => {
                          setMenuRowId(null)
                          openCarousel(photo)
                        }}
                      >
                        Edit
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={(e) => {
                          // Keep the menu's DOM event from closing the popover
                          // we are about to open; the menu itself closes via state.
                          e.preventDefault()
                          setMenuRowId(null)
                          setQuickReportOpenedAt(Date.now())
                          setQuickReport(photo)
                        }}
                      >
                        Quick Report - TikTok
                      </DropdownMenuItem>
                      {/* The trigger wraps a SPAN: a disabled menu item has
                          pointer-events:none, so a direct asChild trigger
                          never receives the hover and the tooltip is dead. */}
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="flex w-full">
                            {/* Disabled placeholder — Auto Schedule is coming soon. */}
                            <DropdownMenuItem disabled className="flex-1">
                              Auto Schedule
                            </DropdownMenuItem>
                          </span>
                        </TooltipTrigger>
                        <TooltipContent>Segera hadir</TooltipContent>
                      </Tooltip>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))}

            {contents.length === 0 && (
              <TableRow>
                <TableCell colSpan={8} className="text-center py-8">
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

      {/* One-click report: prefilled from the content, one section per platform,
          each section becomes one Unggahan row on /upload.
          The anchor is a real in-viewport box (top-right of this view), NOT the
          old off-screen `fixed -top-40` span: Radix' collision detection
          measures the space around the anchor, and an anchor outside the
          viewport made it report ~804px of room for a 640px panel — so the
          popover was placed at y=-156 with its header and close button above
          the top edge. From an on-screen anchor there is no room below, and
          Radix flips it into view. */}
      {quickReport && (
        <QuickReportPopover
          content={quickReport}
          open={quickReport !== null}
          openedAt={quickReportOpenedAt}
          onOpenChange={(open) => !open && setQuickReport(null)}
        >
          <span
            aria-hidden
            className="pointer-events-none fixed right-4 top-4 block h-0 w-0"
          />
        </QuickReportPopover>
      )}
    </div>
  )
}
