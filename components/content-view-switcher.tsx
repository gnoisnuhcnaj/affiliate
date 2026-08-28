'use client'

import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { ContentAlbumView } from './content-album-view'
import { ContentTableView } from './content-table-view'
import { type GalleryPhoto } from './gallery-grid'
import { type UploadableProduct } from './gallery-upload-sheet'

interface ContentViewSwitcherProps {
  contents: GalleryPhoto[]
  products: UploadableProduct[]
  /** ?item= deep link — the album view auto-opens that item's preview. */
  initialItemId?: string | null
}

// Same tab pattern as ProductViewSwitcher on the Brand Product page:
// Gallery (thumbnail grid) is the default, List the alternative.
// The filter bar shares the tab row (pinned right) so BOTH views consume
// the same slice — filtering and registry-name resolution (ADR-0001)
// happen once here, not inside each view.
export function ContentViewSwitcher({ contents, products, initialItemId }: ContentViewSwitcherProps) {
  const [activeTab, setActiveTab] = useState<'album' | 'table'>('album')
  const [search, setSearch] = useState('')
  const [brandFilter, setBrandFilter] = useState('all')
  const [picFilter, setPicFilter] = useState('all')

  // Brand facet follows the displayed Brand column: the PRIMARY product only.
  const brandOptions = useMemo(
    () =>
      [
        ...new Set(
          contents
            .map((p) => p.products[0]?.brand)
            .filter((b): b is string => Boolean(b)),
        ),
      ].sort(),
    [contents],
  )
  const picOptions = useMemo(
    () => [...new Set(contents.map((p) => p.picName).filter(Boolean))].sort(),
    [contents],
  )

  const filtered = useMemo(() => {
    const productById = new Map(products.map((product) => [product.id, product]))
    const q = search.trim().toLowerCase()
    return contents
      .map((photo) => ({
        ...photo,
        // Registry names win over link-time snapshots (ADR-0001 display rule),
        // resolved per featured-product row; [0] drives labels/badges.
        products: photo.products.map((ref) => {
          const live = ref.productId ? productById.get(ref.productId) : undefined
          return live ? { ...ref, productName: live.name, brand: live.brand } : ref
        }),
      }))
      .filter((p) => {
        // Search covers ID Content, judul, plus EVERY product's brand & name.
        const haystack = [
          p.contentCode ?? '',
          p.judul ?? '',
          ...p.products.flatMap((r) => [r.brand, r.productName]),
        ]
          .join(' ')
          .toLowerCase()
        const matchSearch = !q || haystack.includes(q)
        const primary = p.products[0]
        const matchBrand = brandFilter === 'all' || primary?.brand === brandFilter
        const matchPic = picFilter === 'all' || p.picName === picFilter
        return matchSearch && matchBrand && matchPic
      })
  }, [contents, products, search, brandFilter, picFilter])

  const hasFilter = search.trim() !== '' || brandFilter !== 'all' || picFilter !== 'all'

  const resetFilters = () => {
    setSearch('')
    setBrandFilter('all')
    setPicFilter('all')
  }

  return (
    <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as 'album' | 'table')} className="w-full">
      {/* Tab group left, filter bar right — one row */}
      <div className="flex flex-wrap items-center gap-3">
        <TabsList className="grid w-[320px] grid-cols-2">
          <TabsTrigger value="album" className="flex items-center gap-2">
            {/* Album icon */}
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
              <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
              <circle cx="9" cy="9" r="2" />
              <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
            </svg>
            Gallery
          </TabsTrigger>
          <TabsTrigger value="table" className="flex items-center gap-2">
            {/* List/Table icon */}
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
              <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
              <line x1="7" x2="17" y1="8" y2="8" />
              <line x1="7" x2="17" y1="12" y2="12" />
              <line x1="7" x2="12" y1="16" y2="16" />
            </svg>
            List
          </TabsTrigger>
        </TabsList>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari ID Content, produk..."
              className="w-48 pl-9"
            />
          </div>
          <Select value={brandFilter} onValueChange={setBrandFilter}>
            <SelectTrigger className="w-[140px]">
              <SelectValue placeholder="Brand" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua brand</SelectItem>
              {brandOptions.map((b) => (
                <SelectItem key={b} value={b}>
                  {b}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={picFilter} onValueChange={setPicFilter}>
            <SelectTrigger className="w-[140px]">
              <SelectValue placeholder="PIC" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua PIC</SelectItem>
              {picOptions.map((p) => (
                <SelectItem key={p} value={p}>
                  {p}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {hasFilter && (
            <Button variant="ghost" onClick={resetFilters}>
              Reset
            </Button>
          )}
          <span className="ml-1 whitespace-nowrap text-sm text-muted-foreground">
            {filtered.length} dari {contents.length} konten
          </span>
        </div>
      </div>

      <TabsContent value="album" className="mt-4">
        <ContentAlbumView photos={filtered} autoOpenItemId={initialItemId} />
      </TabsContent>

      <TabsContent value="table" className="mt-4">
        <ContentTableView contents={filtered} />
      </TabsContent>
    </Tabs>
  )
}
