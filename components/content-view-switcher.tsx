'use client'

import { useMemo, useState } from 'react'
import { Search, TriangleAlertIcon } from 'lucide-react'
import { Badge } from '@/components/reui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { MobileNavigationTitle } from '@/components/mobile-navigation'
import { useUploadFailureAlerts } from '@/components/mobile-upload-failure-notifications'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { collectIssueContentIds } from '@/lib/mobile-upload-alert-types'
import { CREATION_METHOD_LABELS, type CreationMethod } from '@/lib/photos'
import { mergeTagSuggestions } from '@/lib/tags'
import { ContentAlbumView } from './content-album-view'
import { ContentTableView } from './content-table-view'
import { type ContentItem } from './content-grid'
import { type UploadableProduct } from './content-upload-sheet'
import type { WorkspaceRow } from '@/lib/workspace-rows'
import type { WorkspaceRowView } from '@/lib/workspace-server'
import type { SourceUpload } from './auto-schedule-types'

interface ContentViewSwitcherProps {
  contents: ContentItem[]
  products: UploadableProduct[]
  /** ?item= deep link — the album view auto-opens that item's preview. */
  initialItemId?: string | null
  /**
   * Page-level controls (+ New Content, Caption Template) rendered on the same
   * row as the view switcher and filters. Passed in rather than rendered above
   * the switcher so the whole page has ONE control row — the row that used to
   * sit opposite the page heading, which no longer exists (ADR-0028).
   */
  headerActions?: React.ReactNode
  /**
   * The page heading, rendered INSIDE this control row.
   *
   * It lives here rather than in the page because the heading and the controls
   * share one line: the switcher owns the row, so a page that rendered the
   * heading itself would have to nest the whole Tabs tree inside its own flex
   * box and the two would fight over the wrapping. Same contract as
   * `ProductViewSwitcher` on the Brand Product page.
   *
   * Optional: a page that wants no heading simply omits it.
   */
  title?: string
  /**
   * The Workspace's server-built payload (ADR-0028) — the library rows, the
   * queue rows with their stage progress, and the TikTok source per Content.
   * Handed straight through to the Workspace so its panes paint complete.
   */
  workspace: {
    contents: WorkspaceRow[]
    rows: WorkspaceRowView[]
    sourceUploads: Record<string, SourceUpload>
  }
  canEdit: boolean
  canManage?: boolean
}

// Same tab pattern as ProductViewSwitcher on the Brand Product page:
// Gallery (thumbnail grid) is the default, List the alternative.
// The filter bar shares the tab row (pinned right) so BOTH views consume
// the same slice — filtering and registry-name resolution (ADR-0001)
// happen once here, not inside each view.
export function ContentViewSwitcher({ contents, products, initialItemId, headerActions, title, workspace, canEdit, canManage = false }: ContentViewSwitcherProps) {
  const [activeTab, setActiveTab] = useState<'album' | 'table'>('album')
  const [search, setSearch] = useState('')
  const [brandFilter, setBrandFilter] = useState('all')
  const [picFilter, setPicFilter] = useState('all')
  // 'all' | one of CREATION_METHODS | 'unset' — the last one is the worklist:
  // rows that predate the column and still have no method.
  const [methodFilter, setMethodFilter] = useState('all')
  /** 'all' | one tag. Filtering is by EXACT label, case-insensitively. */
  const [tagFilter, setTagFilter] = useState('all')
  /** 'all' | 'failed' — filters to Contents with failed or uncertain upload stages. */
  const [statusFilter, setStatusFilter] = useState<'all' | 'failed'>('all')
  const liveAlerts = useUploadFailureAlerts()

  const issueContentIds = useMemo(
    () =>
      liveAlerts.loaded
        ? new Set(liveAlerts.contentIds)
        : collectIssueContentIds(workspace.rows),
    [liveAlerts.loaded, liveAlerts.contentIds, workspace.rows],
  )

  const failedCount = useMemo(
    () => contents.filter((item) => issueContentIds.has(item.id)).length,
    [contents, issueContentIds],
  )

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
  /**
   * Tag facet (2026-10-07). Every tag in use, deduped case-insensitively via
   * the same helper the picker suggests from — so the filter and the picker can
   * never offer different spellings of one tag.
   */
  const tagOptions = useMemo(
    () => mergeTagSuggestions(contents.map((p) => ({ tags: p.tags }))),
    [contents],
  )

  /**
   * Method facet. Only the methods actually in use are offered — a brand-new
   * library shouldn't show three filters that would all return nothing — and
   * the "Belum diisi" option carries its COUNT so the operator can see at a
   * glance how much backfilling is left.
   */
  const methodCounts = useMemo(() => {
    const counts = new Map<string, number>()
    let unset = 0
    for (const c of contents) {
      if (c.creationMethod === null || c.creationMethod === undefined) unset += 1
      else counts.set(c.creationMethod, (counts.get(c.creationMethod) ?? 0) + 1)
    }
    return { counts, unset }
  }, [contents])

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
        // AND-combined with the facets above, like the rest — so "brand X
        // tanpa metode" is a reachable slice instead of one filter clobbering
        // another.
        const matchMethod =
          methodFilter === 'all'
            ? true
            : methodFilter === 'unset'
              ? p.creationMethod === null || p.creationMethod === undefined
              : p.creationMethod === methodFilter
        // Case-insensitive exact match: "Promo" and "promo" are one tag, the
        // same rule `normalizeTags` applies when storing them.
        const matchTag =
          tagFilter === 'all' ||
          (p.tags ?? []).some((t) => t.toLowerCase() === tagFilter.toLowerCase())
        const matchStatus = statusFilter === 'all' || issueContentIds.has(p.id)
        return matchSearch && matchBrand && matchPic && matchMethod && matchTag && matchStatus
      })
  }, [contents, products, search, brandFilter, picFilter, methodFilter, tagFilter, statusFilter, issueContentIds])

  const hasFilter =
    search.trim() !== '' ||
    brandFilter !== 'all' ||
    picFilter !== 'all' ||
    methodFilter !== 'all' ||
    tagFilter !== 'all' ||
    statusFilter !== 'all'

  const resetFilters = () => {
    setSearch('')
    setBrandFilter('all')
    setPicFilter('all')
    setMethodFilter('all')
    setTagFilter('all')
    setStatusFilter('all')
  }

  return (
    <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as 'album' | 'table')} className="w-full">
      {/* One control row: page title, view switcher, filters, page actions.
          Wraps rather than scrolling, so nothing is clipped on a narrow window. */}
      <div className="flex flex-wrap items-center gap-3">
        {title && (
          <div className="flex w-full items-center justify-between gap-3 md:w-auto">
            <div className="flex items-center gap-2">
              <h2 className="shrink-0 text-2xl font-semibold tracking-tight"><MobileNavigationTitle>{title}</MobileNavigationTitle></h2>
              {failedCount > 0 && (
                <button
                  type="button"
                  onClick={() => setStatusFilter((current) => (current === 'failed' ? 'all' : 'failed'))}
                  aria-pressed={statusFilter === 'failed'}
                  className="inline-flex cursor-pointer items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-full"
                  title="Filter konten yang gagal unggah atau perlu dicek di HP"
                >
                  <Badge
                    variant={statusFilter === 'failed' ? 'destructive' : 'destructive-light'}
                    size="sm"
                    className="gap-1"
                  >
                    <TriangleAlertIcon className="size-3" aria-hidden="true" />
                    {failedCount} Gagal Upload
                  </Badge>
                </button>
              )}
            </div>
          </div>
        )}
        {/* Icons only: the labels cost width the Workspace needs, and the two
            glyphs are unambiguous once seen. Each keeps an accessible name. */}
        <TabsList className="grid w-[88px] shrink-0 grid-cols-2">
          <TabsTrigger value="album" aria-label="Gallery" title="Gallery" className="flex items-center justify-center">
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
            gap in the middle. The page action keeps `ml-auto` and stays on the
            right edge. */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari ID Content, produk..."
              className="w-44 pl-9"
            />
          </div>
          <Select value={brandFilter} onValueChange={setBrandFilter}>
            <SelectTrigger className="w-[124px]">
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
            <SelectTrigger className="w-[124px]">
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
          <Select value={methodFilter} onValueChange={setMethodFilter}>
            <SelectTrigger className="w-[136px]">
              <SelectValue placeholder="Metode" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua metode</SelectItem>
              {/* Only methods actually present in the library — offering all
                  three on an empty/partial library would give filters that
                  always return nothing. */}
              {[...methodCounts.counts.entries()]
                .sort((a, b) => a[0].localeCompare(b[0]))
                .map(([method, count]) => (
                  <SelectItem key={method} value={method}>
                    {CREATION_METHOD_LABELS[method as CreationMethod]} ({count})
                  </SelectItem>
                ))}
              {/* Listed even at zero: "0" is a valid, reassuring answer to
                  "is there anything left to fill in?", and hiding it would
                  make an empty worklist look like a missing feature. */}
              {methodCounts.unset > 0 && (
                <SelectItem value="unset">Belum diisi ({methodCounts.unset})</SelectItem>
              )}
            </SelectContent>
          </Select>

          {/* Tag filter (2026-10-07). Hidden entirely when no Content carries a
              tag: an empty dropdown would offer a filter that can only ever
              return nothing, and the row is tight enough without it. */}
          {tagOptions.length > 0 && (
            <Select value={tagFilter} onValueChange={setTagFilter}>
              <SelectTrigger className="w-[150px]">
                <SelectValue placeholder="Tag" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua tag</SelectItem>
                {tagOptions.map((tag) => (
                  <SelectItem key={tag} value={tag}>
                    {tag}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as 'all' | 'failed')}>
            <SelectTrigger className="w-[164px]">
              <SelectValue placeholder="Status unggah" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua status</SelectItem>
              <SelectItem value="failed">Gagal / Perlu cek ({failedCount})</SelectItem>
            </SelectContent>
          </Select>
          {hasFilter && (
            <Button variant="ghost" onClick={resetFilters}>
              Reset
            </Button>
          )}
        </div>

        {/* OUTSIDE the filter block, and that is the point: `ml-auto` pushes to
            the end of its own flex PARENT. Inside the block it only reached the
            block's right edge, which sits mid-row — measured, the button ended
            at 903px in a 1440px window. As a sibling it takes the row's real
            right edge. */}
        {headerActions && <div className="ml-auto flex shrink-0 items-center gap-2">{headerActions}</div>}
      </div>

      <TabsContent value="album" className="mt-4">
        <ContentAlbumView
          photos={filtered}
          autoOpenItemId={initialItemId}
          workspace={workspace}
          canEdit={canEdit}
          canManage={canManage}
        />
      </TabsContent>

      <TabsContent value="table" className="mt-4">
        <ContentTableView contents={filtered} />
      </TabsContent>
    </Tabs>
  )
}
