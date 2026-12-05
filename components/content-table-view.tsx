'use client'

import { Badge } from '@/components/reui/badge'
import { TAG_BADGE_VARIANTS } from '@/lib/tag-registry'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { TruncatedCell } from './truncated-cell'
import { ProductListTip } from './product-list-tip'
import { MoreVertical } from 'lucide-react'
import { type ColumnDef, type SortingState, useTable } from '@tanstack/react-table'
import {
  DataGrid,
  DataGridContainer,
  dataGridFeatures,
  type DataGridFeatures,
} from '@/components/reui/data-grid/data-grid'
import { DataGridColumnHeader } from '@/components/reui/data-grid/data-grid-column-header'
import { DataGridScrollArea } from '@/components/reui/data-grid/data-grid-scroll-area'
import { DataGridTableVirtual } from '@/components/reui/data-grid/data-grid-table-virtual'
import { ContentCarouselModal, type ContentForCarousel } from './content-carousel-modal'
import type { ContentItem } from './content-grid'
import {
  CREATION_METHOD_LABELS,
  JENIS_LABELS,
  libraryItemLabel,
  mediaKindFor,
  mediaProxyUrl,
} from '@/lib/photos'
import { formatDateTime } from '@/lib/format'
import { useCallback, useMemo, useState } from 'react'

// List view on the Content page. Filtering happens in ContentViewSwitcher
// (shared with Gallery view); clicking a row opens the same carousel modal.
export function ContentTableView({ contents }: { contents: ContentItem[] }) {
  const [selectedSlideIndex, setSelectedSlideIndex] = useState<number>(0)
  const [showCarousel, setShowCarousel] = useState(false)

  // The image modal only plays single contents & carousels. Memoized: both
  // derivations were rebuilt on every render (they only change with `contents`),
  // matching how content-grid.tsx already does it.
  const imageItems = useMemo(() => contents.filter((p) => p.jenis !== 'reel'), [contents])
  const modalItems = useMemo<ContentForCarousel[]>(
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

  // Stable identity, because both the grid's `onRowClick` and the column
  // defs read it. It closes over `imageItems`, so it must be rebuilt when the
  // filtered set changes — but not on every menu open or popover stamp, which
  // is what rebuilding all columns on each of those would cost.
  const openCarousel = useCallback(
    (photo: ContentItem) => {
      if (photo.jenis === 'reel') return // reels play inline in the thumbnail
      const index = imageItems.findIndex((p) => p.id === photo.id)
      setSelectedSlideIndex(index !== -1 ? index : 0)
      setShowCarousel(true)
    },
    [imageItems],
  )

  // The grid's per-column sort. Separate from the switcher's own filtering,
  // which already narrowed `contents` before this component ever saw it.
  const [sorting, setSorting] = useState<SortingState>([])

  /**
   * Every column, as a v9 column def.
   *
   * The cell bodies are carried over from the old `<TableCell>` JSX unchanged —
   * only the container moved. `ColumnDef` takes the feature bundle as its FIRST
   * type argument, so the row type sits second, and cells still receive
   * `row.original`.
   */
  const columns = useMemo<ColumnDef<DataGridFeatures, ContentItem>[]>(() => {

    /** The primary product's identity, the same string the cell shows. */
    const productLabel = (p: ContentItem) =>
      p.products[0]
        ? [p.products[0].brand, p.products[0].productName]
            .map((s) => s.trim())
            .filter(Boolean)
            .join(' · ')
        : ''

    return [
      {
        accessorKey: 'contentCode',
        id: 'contentCode',
        header: ({ column }) => <DataGridColumnHeader title="ID Content" column={column} visibility />,
        cell: ({ row }) => (
          <span className="font-mono text-sm whitespace-nowrap">{row.original.contentCode ?? '—'}</span>
        ),
        accessorFn: (p) => p.contentCode ?? '',
        sortFn: 'text',
        size: 120,
        minSize: 100,
      },
      {
        id: 'media',
        header: ({ column }) => <DataGridColumnHeader title="Konten" column={column} visibility />,
        cell: ({ row }) => {
          const photo = row.original
          return (
            // The previewed slot can be a video for a reel OR for a carousel
            // whose cover is one — render it as a video then.
            photo.jenis === 'reel' || mediaKindFor(photo.filename) === 'video' ? (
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
            )
          )
        },
        enableSorting: false,
        enableHiding: false,
        size: 80,
        // Thumbnail column: draggable, floored at its own width so the 32px
        // media never gets squeezed (see products-list.tsx on why this is a
        // minSize rather than `enableResizing: false`).
        minSize: 80,
      },
      {
        accessorKey: 'jenis',
        id: 'jenis',
        header: ({ column }) => <DataGridColumnHeader title="Jenis" column={column} visibility />,
        cell: ({ row }) => <Badge variant="outline">{JENIS_LABELS[row.original.jenis] ?? row.original.jenis}</Badge>,
        sortFn: 'text',
        size: 120,
        minSize: 90,
      },
      {
        accessorKey: 'creationMethod',
        id: 'creationMethod',
        header: ({ column }) => (
          <DataGridColumnHeader title="Metode Creation" column={column} visibility />
        ),
        cell: ({ row }) =>
          // `secondary` reads as "not yet filled in" next to the filled
          // `outline` method badges.
          row.original.creationMethod ? (
            <Badge variant="outline">{CREATION_METHOD_LABELS[row.original.creationMethod]}</Badge>
          ) : (
            <Badge variant="secondary">Belum diisi</Badge>
          ),
        accessorFn: (p) => p.creationMethod ?? '',
        sortFn: 'text',
        size: 160,
        minSize: 110,
      },
      {
        id: 'creator',
        accessorFn: (photo) => photo.creatorName ?? '',
        header: ({ column }) => <DataGridColumnHeader title="Creator" column={column} visibility />,
        cell: ({ row }) => row.original.creatorName ? <TruncatedCell value={row.original.creatorName}>{row.original.creatorName}</TruncatedCell> : <span className="text-muted-foreground">—</span>,
        sortFn: 'text',
        size: 160,
        minSize: 100,
      },
      {
        id: 'tags',
        accessorFn: (photo) => (photo.tags ?? []).join(' '),
        header: ({ column }) => <DataGridColumnHeader title="Tag" column={column} visibility />,
        cell: ({ row }) => {
          const tags = row.original.tags ?? []
          if (!tags.length) return <span className="text-muted-foreground">—</span>
          const first = tags[0]
          const label = first.length > 18 ? `${first.slice(0, 17)}…` : first
          return <Tooltip><TooltipTrigger asChild><div className="flex min-w-0 items-center gap-1"><Badge variant={TAG_BADGE_VARIANTS[row.original.tagDetails?.[0]?.color ?? 'neutral']}>{label}</Badge>{tags.length > 1 && <Badge variant="secondary">+{tags.length - 1}</Badge>}</div></TooltipTrigger><TooltipContent>{tags.join(' · ')}</TooltipContent></Tooltip>
        },
        sortFn: 'text',
        size: 180,
        minSize: 120,
      },
      {
        id: 'products',
        header: ({ column }) => <DataGridColumnHeader title="Produk" column={column} visibility />,
        cell: ({ row }) => {
          const photo = row.original
          if (!photo.products[0]) {
            return <span className="text-muted-foreground text-sm">—</span>
          }
          const label = productLabel(photo)
          const extras = photo.products.slice(1)
          return (
            // The tooltip wraps the WHOLE cell, not the badge (2026-10-02):
            // a reader aims at the product, not at a `+1`, and a badge-sized
            // hover target is easy to miss. The badge stays plain — it is the
            // trigger's visible half, not a control of its own.
            <ProductListTip products={photo.products}>
              <div className="flex min-w-0 items-center gap-1.5">
                {/* No truncation tooltip while the list tooltip is up: two
                    tooltips on one hover fight, and the list already shows
                    this name in full as its item 1. */}
                {extras.length > 0 ? (
                  <span className="block min-w-0 max-w-full truncate">{label}</span>
                ) : (
                  <TruncatedCell value={label}>{label}</TruncatedCell>
                )}
                {extras.length > 0 && (
                  <Badge variant="secondary" className="shrink-0">
                    +{extras.length}
                  </Badge>
                )}
              </div>
            </ProductListTip>
          )
        },
        accessorFn: productLabel,
        sortFn: 'text',
        size: 240,
        minSize: 140,
      },
      {
        accessorKey: 'picName',
        id: 'picName',
        header: ({ column }) => <DataGridColumnHeader title="PIC" column={column} visibility />,
        cell: ({ row }) =>
          row.original.picName ? (
            <Badge variant="outline">{row.original.picName}</Badge>
          ) : (
            <span className="text-muted-foreground text-sm">—</span>
          ),
        sortFn: 'text',
        size: 120,
        minSize: 80,
      },
      {
        accessorKey: 'uploadedAt',
        id: 'uploadedAt',
        header: ({ column }) => <DataGridColumnHeader title="Diunggah" column={column} visibility />,
        cell: ({ row }) => (
          <span className="text-sm text-muted-foreground">{formatDateTime(row.original.uploadedAt)}</span>
        ),
        sortFn: 'datetime',
        size: 180,
        minSize: 120,
      },
      {
        id: 'actions',
        header: () => null,
        cell: ({ row }) => <RowActions photo={row.original} openCarousel={openCarousel} />,
        size: 48,
        minSize: 48,
        maxSize: 48,
        meta: { cellClassName: 'text-right px-2' },
        enableResizing: false,
        enableSorting: false,
        enableHiding: false,
      },
    ]
  }, [openCarousel])

  const table = useTable({
    features: dataGridFeatures,
    data: contents,
    // The whole filtered set, unsliced. `manualPagination` is what stops v9's
    // paginated row model (the bundle registers one) from cutting it to the
    // default page size of 10.
    manualPagination: true,
    columns,
    getRowId: (p: ContentItem) => p.id,
    state: { sorting },
    onSortingChange: setSorting,
  })

  return (
    <div className="flex flex-col gap-4">
      <DataGrid
        table={table}
        recordCount={contents.length}
        emptyMessage="Tidak ada konten yang cocok."
        onRowClick={openCarousel}
        tableLayout={{
          // 'fixed', not 'auto' (2026-10-02) — see products-list.tsx: under
          // `auto` the browser ignores the grid's width variables entirely and
          // sizes columns from cell content, so a drag commits but never shows.
          width: 'fixed',
          columnsResizable: true,
          columnsMovable: true,
          columnsVisibility: true,
          headerSticky: true,
        }}
      >
        <div className="w-full">
          <Card className="p-0">
            <DataGridContainer>
              {/* `h-`, NOT `max-h-`: the Viewport inside renders `h-full`, and
                  a percentage height only resolves against a parent with a
                  DEFINITE height. With only a `max-h`, `h-full` falls back to
                  `auto`, the viewport grows to fit every row, and the scrollbar
                  never appears because nothing overflows it.

                  `120px` is the chrome above and below: the layout's `py-6`
                  (48), the sidebar's inset `m-2` (8 top + 8 bottom, desktop
                  only), the control row (~40), the TabsContent `mt-4` (16), and
                  the 22px wanted between the table and the viewport edge —
                  142, less the 24px handed back to the table, less 2px of
                  rounding slack (sub-pixel heights otherwise push the page
                  2px past the fold and the whole page starts scrolling).

                  The floor is 112px — the chrome ABOVE the table alone. Past
                  that the table's bottom edge drops below the fold and the
                  whole page starts scrolling instead of just the table. 120
                  keeps 28px for the control row WRAPPING to a second line on a
                  narrow window; at the floor exactly, a wrapped filter would
                  push the page into that scroll.

                  `overscroll-contain` goes on `viewportClassName`, not
                  `className`: the Viewport is the scroller, and
                  `overscroll-behavior` does not cascade — on Root it reads
                  `contain` while the Viewport stays `auto`, which fixes
                  nothing. */}
              <DataGridScrollArea
                className="h-[calc(100dvh-120px)] w-full"
                viewportClassName="overscroll-contain"
              >
                <DataGridTableVirtual />
              </DataGridScrollArea>
            </DataGridContainer>
          </Card>
        </div>
      </DataGrid>

      {/* Same carousel modal as Gallery view */}
      {showCarousel && (
        <ContentCarouselModal
          products={modalItems}
          initialIndex={selectedSlideIndex}
          onClose={() => setShowCarousel(false)}
        />
      )}
    </div>
  )
}

/**
 * One row's action menu.
 *
 * This lives in its own component, not inline in the column def, because the
 * column defs are memoized on `openCarousel` alone. Holding `menuRowId` up here
 * means opening a menu does not rebuild every column, while the cell still
 * re-renders on its own state change.
 */
function RowActions({
  photo,
  openCarousel,
}: {
  photo: ContentItem
  openCarousel: (photo: ContentItem) => void
}) {
  // Which row's action menu is open — the Edit item opens the row's carousel.
  const [menuRowId, setMenuRowId] = useState<string | null>(null)

  return (
    <>
      <DropdownMenu
        open={menuRowId === photo.id}
        onOpenChange={(open) => setMenuRowId(open ? photo.id : null)}
      >
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            className="ml-auto"
            aria-label={`Aksi untuk ${photo.contentCode ?? 'konten'}`}
            // The row itself opens the carousel (the grid's onRowClick), so the
            // trigger's own click must not also bubble into it.
            onClick={(e) => e.stopPropagation()}
          >
            <MoreVertical />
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
          {/* The trigger wraps a SPAN: a disabled menu item has
              pointer-events:none, so a direct asChild trigger never receives
              the hover and the tooltip is dead. */}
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
    </>
  )
}
