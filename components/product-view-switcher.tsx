'use client'

import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { PageFilters } from '@/components/page-filters'
import { MobileNavigationTitle } from '@/components/mobile-navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { type PicMemberOption } from '@/components/content-upload-sheet'
import type { ProductAffiliateLinks } from '@/lib/api-products'
import { ProductGallery } from '@/components/product-gallery'
import { ProductsList } from '@/components/products-list'

interface ProductForSwitcher {
  id: string
  brand: string
  name: string
  photoFilename?: string | null
  shopeeLink: string
  tiktokLink?: string | null
  picName?: string | null
  picMemberId?: string | null
  createdAt: string
  /** Per-platform affiliate link + owning Akun; absent until one is registered. */
  affiliateLinks?: ProductAffiliateLinks
}

interface ProductViewSwitcherProps {
  productsAll: ProductForSwitcher[]
  productsGallery: ProductForSwitcher[]
  /** Product-OWNED extra slides per product id (reorderable via PATCH photoOrder). */
  extraFilenames: Record<string, string[]>
  /** Active human team members — fed to the edit drawer's PIC Select. */
  picMembers: PicMemberOption[]
  /**
   * The page heading, rendered INSIDE this control row.
   *
   * It lives here rather than in the page because the heading and the controls
   * share one line: the switcher owns the row, so a page that rendered the
   * heading itself would have to nest the whole Tabs tree inside its own flex
   * box and the two would fight over the wrapping.
   */
  title?: string
  /**
   * Page-level actions (the "+ New Product" button) pinned to the row's right
   * edge — the same contract `ContentViewSwitcher` uses, so both pages put
   * their primary action in the same place.
   */
  headerActions?: React.ReactNode
}

// One control row: page title, view switcher, then the filters immediately
// beside it, with the page action pushed to the right edge. Same arrangement as
// ContentViewSwitcher on /content, minus the heading — that page has none
// (ADR-0028).
export default function ProductViewSwitcher({
  productsAll,
  productsGallery,
  extraFilenames,
  picMembers,
  title,
  headerActions,
}: ProductViewSwitcherProps) {
  const [activeTab, setActiveTab] = useState<'gallery' | 'table'>('gallery')
  const [search, setSearch] = useState('')
  const [brandFilter, setBrandFilter] = useState('all')
  const [picFilter, setPicFilter] = useState('all')

  const brands = useMemo(
    () => Array.from(new Set(productsAll.map((p) => p.brand).filter(Boolean))).sort(),
    [productsAll],
  )
  const pics = useMemo(
    () =>
      Array.from(
        new Set(productsAll.map((p) => p.picName).filter((p): p is string => Boolean(p))),
      ).sort(),
    [productsAll],
  )

  // One predicate for both lists — search hits name/brand/PIC; brand and
  // PIC filters compare exactly ('all' = no constraint).
  const matchesFilters = (product: ProductForSwitcher) => {
    const q = search.trim().toLowerCase()
    const matchSearch =
      !q ||
      product.name.toLowerCase().includes(q) ||
      product.brand.toLowerCase().includes(q) ||
      product.picName?.toLowerCase().includes(q)
    const matchBrand = brandFilter === 'all' || product.brand === brandFilter
    const matchPic = picFilter === 'all' || product.picName === picFilter
    return matchSearch && matchBrand && matchPic
  }

  const filteredGallery = useMemo(
    () => productsGallery.filter((p) => matchesFilters(p)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [productsGallery, search, brandFilter, picFilter],
  )
  const filteredAll = useMemo(
    () => productsAll.filter((p) => matchesFilters(p)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [productsAll, search, brandFilter, picFilter],
  )

  const hasFilter = search.trim() !== '' || brandFilter !== 'all' || picFilter !== 'all'

  const resetFilters = () => {
    setSearch('')
    setBrandFilter('all')
    setPicFilter('all')
  }

  return (
    <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as 'gallery' | 'table')} className="w-full">
      {/* ONE row holding everything: page title, icon-only view switcher, the
          filters immediately beside it, and the page action at the right edge.

          The heading used to sit on its own row with its subtitle and the "+ New
          Product" button, and the controls below it — three stacked bands for
          what is one piece of chrome. Wraps rather than scrolls, so nothing is
          clipped on a narrow window.

          The switcher labels were dropped for the same reason they were on
          /content — they cost width, and the two glyphs are unambiguous once
          seen. Each keeps an accessible name so the icons are not silent to a
          screen reader. */}
      <div className="flex flex-wrap items-center gap-3">
        {title && (
          <div className="flex items-center gap-1.5">
            <h2 className="shrink-0 text-2xl font-semibold tracking-tight"><MobileNavigationTitle>{title}</MobileNavigationTitle></h2>
          </div>
        )}
        {/* A second row of its own on a phone, dissolved into this one from md. */}
        <div className="flex items-center gap-2 max-md:order-last max-md:w-full md:contents">
        <TabsList className="grid w-[88px] shrink-0 grid-cols-2">
          <TabsTrigger value="gallery" aria-label="Gallery" title="Gallery" className="flex items-center justify-center">
            {/* Album icon */}
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
              <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
              <circle cx="9" cy="9" r="2" />
              <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
            </svg>
          </TabsTrigger>
          <TabsTrigger value="table" aria-label="List" title="List" className="flex items-center justify-center">
            {/* List/Table icon */}
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
              <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
              <line x1="7" x2="17" y1="8" y2="8" />
              <line x1="7" x2="17" y1="12" y2="12" />
              <line x1="7" x2="12" y1="16" y2="16" />
            </svg>
          </TabsTrigger>
        </TabsList>

        {/* No `ml-auto`: the filters sit immediately right of the view switcher,
            so the row reads as one control strip instead of two clusters with a
            gap in the middle. */}
        <div className="flex flex-wrap items-center gap-2 max-md:contents">
          <div className="relative max-md:min-w-0 max-md:flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari produk atau PIC"
              className="w-full pl-9 md:w-48"
            />
          </div>
          <PageFilters
            compact
            filters={[
{ label: 'Brand', active: brandFilter !== 'all', control: (
<Select value={brandFilter} onValueChange={setBrandFilter}>
            <SelectTrigger className="w-[140px]">
              <SelectValue placeholder="Brand" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua brand</SelectItem>
              {brands.map((b) => (
                <SelectItem key={b} value={b}>
                  {b}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
) },
{ label: 'PIC', active: picFilter !== 'all', control: (
<Select value={picFilter} onValueChange={setPicFilter}>
            <SelectTrigger className="w-[140px]">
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
) },
            ]}
            onReset={resetFilters}
            resultLabel={`${(activeTab === 'gallery' ? filteredGallery : filteredAll).length} produk`}
          />
          {hasFilter && (
            <Button variant="ghost" className="max-md:hidden" onClick={resetFilters}>
              Reset
            </Button>
          )}
        </div>

        </div>
        {/* OUTSIDE the filter block, and that is the point: `ml-auto` pushes to
            the end of its own flex PARENT. Inside the block it only reached the
            block's right edge, which sits mid-row — the same trap /content
            records. As a sibling it takes the row's real right edge. */}
        {headerActions && <div className="ml-auto flex shrink-0 items-center gap-2">{headerActions}</div>}
      </div>

      <TabsContent value="gallery" className="mt-4">
        <ProductGallery products={filteredGallery} extraFilenames={extraFilenames} picMembers={picMembers} />
      </TabsContent>

      <TabsContent value="table" className="mt-4">
        <ProductsList products={filteredAll} extraFilenames={extraFilenames} picMembers={picMembers} />
      </TabsContent>
    </Tabs>
  )
}
