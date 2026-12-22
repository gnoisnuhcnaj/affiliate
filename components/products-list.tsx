'use client'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { MoreVertical } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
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
import { ProductForGallery } from './product-gallery'
import {
  ProductCarouselModal,
  type ProductForCarousel,
} from './product-carousel-modal'
import { ProductRegistryDrawer } from './product-registry-drawer'
import { useCallback, useMemo, useState } from 'react'
import { formatDateTime } from '@/lib/format'
import { affiliateAccountLabel, affiliateLinkLabel } from '@/lib/affiliate-labels'
import { classifyAffiliateLink } from '@/lib/products'
import { canEditAffiliateLinks } from '@/lib/pages'
import { useCurrentUser } from '@/hooks/use-current-user'
import { type PicMemberOption } from './content-upload-sheet'
import { TruncatedCell, useIsClipped } from './truncated-cell'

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

  // Stable identity, because both the grid's `onRowClick` and the column defs
  // read it. It closes over `carouselItems`, so it must be rebuilt when that
  // list changes — but not on every drawer open.
  const openRow = useCallback(
    (product: ProductForGallery) => {
      if (!product.photoFilename) {
        setSelectedProduct(product)
        return
      }
      const index = carouselItems.findIndex((p) => p.filename === product.photoFilename)
      setSelectedSlideIndex(index !== -1 ? index : 0)
      setShowCarousel(true)
    },
    [carouselItems],
  )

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

  // The grid's per-column sort. Separate from the switcher's own filtering,
  // which already narrowed `products` before this component ever saw it.
  const [sorting, setSorting] = useState<SortingState>([])

  /**
   * Every column, as a v9 column def.
   *
   * The cell bodies are carried over from the old `<TableCell>` JSX unchanged —
   * only the container moved. `LinkCell` is reused as-is.
   *
   * `showAffiliateAction` is in the dependency list on purpose: the Aksi column
   * is conditional, so leaving it out would render a header with no column (or
   * the reverse) when the viewer changes.
   */
  const columns = useMemo<ColumnDef<DataGridFeatures, ProductForGallery>[]>(() => {
    /** The affiliate account name, the same string the cell shows. */
    const accountLabel = (p: ProductForGallery, platform: 'shopee' | 'tiktok') =>
      p.affiliateLinks?.[platform]?.accountName ?? ''

    const base: ColumnDef<DataGridFeatures, ProductForGallery>[] = [
      {
        id: 'foto',
        header: ({ column }) => <DataGridColumnHeader title="Foto" column={column} visibility />,
        cell: ({ row }) =>
          row.original.photoFilename ? (
            // Thumbnail saja, namanya menyusul di kolom berikutnya.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={`/photos/${row.original.photoFilename}`}
              alt={row.original.name}
              loading="lazy"
              decoding="async"
              className="h-8 w-8 rounded object-cover"
            />
          ) : (
            <span className="text-muted-foreground text-sm">—</span>
          ),
        enableSorting: false,
        enableHiding: false,
        size: 70,
        // Frozen to its own size instead of `enableResizing: false` (2026-10-02):
        // every column is draggable, and the columns that must not get narrower
        // say so with a minSize floor. A blacklist flag was the reason "cannot
        // resize" and "resize does nothing" looked like the same thing.
        minSize: 70,
      },
      {
        accessorKey: 'brand',
        id: 'brand',
        header: ({ column }) => <DataGridColumnHeader title="Brand" column={column} visibility />,
        cell: ({ row }) =>
          row.original.brand ? <Badge variant="secondary">{row.original.brand}</Badge> : null,
        sortFn: 'text',
        size: 140,
        minSize: 90,
      },
      {
        accessorKey: 'name',
        id: 'name',
        header: ({ column }) => <DataGridColumnHeader title="Nama Produk" column={column} visibility />,
        cell: ({ row }) => (
          <TruncatedCell className="font-medium" value={row.original.name}>
            {row.original.name}
          </TruncatedCell>
        ),
        sortFn: 'text',
        size: 200,
      },
      {
        // Link produk — catalog URL, no commission tracking.
        accessorKey: 'shopeeLink',
        id: 'shopeeLink',
        header: ({ column }) => <DataGridColumnHeader title="Link produk Shopee" column={column} visibility />,
        cell: ({ row }) => <LinkCell link={row.original.shopeeLink} />,
        accessorFn: (p) => p.shopeeLink,
        sortFn: 'text',
        size: 180,
      },
      {
        accessorKey: 'tiktokLink',
        id: 'tiktokLink',
        header: ({ column }) => <DataGridColumnHeader title="Link produk TikTok" column={column} visibility />,
        cell: ({ row }) => <LinkCell link={row.original.tiktokLink} />,
        accessorFn: (p) => p.tiktokLink ?? '',
        sortFn: 'text',
        size: 180,
      },
      {
        id: 'affiliateShopeeLink',
        header: ({ column }) => (
          <DataGridColumnHeader title={affiliateLinkLabel('shopee')} column={column} visibility />
        ),
        cell: ({ row }) => {
          const link = row.original.affiliateLinks?.shopee?.link
          const kind = classifyAffiliateLink('shopee', link)
          if (kind === 'missing') {
            return (
              <Badge
                variant="outline"
                className="border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
              >
                Belum link affiliate
              </Badge>
            )
          }
          if (kind === 'catalog_warning') {
            return (
              <div className="flex min-w-0 items-center gap-1.5">
                <div className="min-w-0 flex-1">
                  <LinkCell link={link} />
                </div>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Badge
                      variant="outline"
                      className="shrink-0 border-amber-500/40 bg-amber-500/10 text-[11px] text-amber-700 dark:text-amber-300"
                    >
                      Katalog
                    </Badge>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="max-w-xs text-xs">
                    Link tampak seperti link katalog Shopee biasa, bukan link affiliate s.shopee.co.id — ganti agar komisi tercatat.
                  </TooltipContent>
                </Tooltip>
              </div>
            )
          }
          return <LinkCell link={link} />
        },
        accessorFn: (p) => p.affiliateLinks?.shopee?.link ?? '',
        sortFn: 'text',
        size: 210,
      },
      {
        // Affiliate - Akun Shopee — pemilik link, penerima komisi.
        id: 'affiliateShopeeAccount',
        header: ({ column }) => (
          <DataGridColumnHeader title={affiliateAccountLabel('shopee')} column={column} visibility />
        ),
        cell: ({ row }) => {
          const name = accountLabel(row.original, 'shopee')
          return name ? <Badge variant="outline">{name}</Badge> : (
            <span className="text-muted-foreground text-sm">—</span>
          )
        },
        accessorFn: (p) => accountLabel(p, 'shopee'),
        sortFn: 'text',
        size: 140,
        minSize: 90,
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
        accessorFn: (p) => p.picName ?? '',
        sortFn: 'text',
        size: 130,
        minSize: 80,
      },
      {
        accessorKey: 'createdAt',
        id: 'createdAt',
        header: ({ column }) => <DataGridColumnHeader title="Dibuat" column={column} visibility />,
        cell: ({ row }) => (
          <span className="text-sm text-muted-foreground">{formatDateTime(row.original.createdAt)}</span>
        ),
        sortFn: 'datetime',
        size: 180,
        minSize: 120,
      },
    ]

    // Aksi — straight to the drawer's affiliate section, skipping the carousel
    // a row click opens. Appended (not spliced in) so the data columns keep
    // their order whether or not this viewer may see it.
    if (!showAffiliateAction) return base

    return [
      ...base,
      {
        id: 'actions',
        header: () => null,
        cell: ({ row }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                className="ml-auto"
                aria-label={`Aksi untuk ${row.original.name}`}
                onClick={(event) => event.stopPropagation()}
              >
                <MoreVertical aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" onClick={(event) => event.stopPropagation()}>
              <DropdownMenuItem onSelect={() => setActionProduct(row.original)}>
                Lengkapi
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ),
        size: 48,
        minSize: 48,
        maxSize: 48,
        meta: { cellClassName: 'text-right px-2' },
        enableResizing: false,
        enableSorting: false,
        enableHiding: false,
      },
    ]
  }, [showAffiliateAction])

  const table = useTable({
    features: dataGridFeatures,
    data: products,
    // The whole filtered set, unsliced. `manualPagination` is what stops v9's
    // paginated row model (the bundle registers one) from cutting it to the
    // default page size of 10.
    manualPagination: true,
    columns,
    getRowId: (p: ProductForGallery) => p.id,
    state: { sorting },
    onSortingChange: setSorting,
  })

  return (
    <div className="flex flex-col gap-4">
      <DataGrid
        table={table}
        recordCount={products.length}
        emptyMessage="Tidak ada produk yang cocok."
        onRowClick={openRow}
        tableLayout={{
          // 'fixed', not 'auto' (2026-10-02): with `auto` the browser sizes the
          // table from cell CONTENT and ignores both `<colgroup>` and the
          // `--col-*-size` variables the grid writes. The drag then worked but
          // was invisible — the width snapped back to whatever the text needed.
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

      {/* Same carousel as the Gallery view (Edit → registry drawer) */}
      {showCarousel && (
        <ProductCarouselModal
          products={carouselItems}
          initialIndex={selectedSlideIndex}
          overlay="product"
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
  const { ref, clipped } = useIsClipped(link)
  if (!link) return <span className="text-muted-foreground text-sm">—</span>

  const anchor = (
    <a
      ref={ref}
      href={link}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      // `block max-w-full`, not `inline-block max-w-[200px]` (2026-10-02):
      // a fixed max-width ignored the column width, so narrowing the column
      // left the link at 200px inside a narrower cell, the text wrapped, and
      // the row grew taller.
      className="block min-w-0 max-w-full truncate text-sm text-primary hover:underline"
    >
      {link}
    </a>
  )

  // Hover reveals the full URL ONLY while the cell is actually clipping it —
  // a link that fits is already fully readable, and a tooltip on every row
  // trains the eye to skip them (see truncated-cell.tsx).
  if (!clipped) return anchor

  return (
    <Tooltip>
      <TooltipTrigger asChild>{anchor}</TooltipTrigger>
      <TooltipContent className="max-w-sm break-all">{link}</TooltipContent>
    </Tooltip>
  )
}
