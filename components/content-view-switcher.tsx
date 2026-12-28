'use client'

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import {
  CalendarClockIcon,
  CalendarRangeIcon,
  ImageIcon,
  Search,
  ShoppingBagIcon,
  TableIcon,
  TriangleAlertIcon,
} from 'lucide-react'
import { Badge } from '@/components/reui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { PageFilters } from '@/components/page-filters'
import { MobileNavigationTitle } from '@/components/mobile-navigation'
import {
  MOBILE_FAILURE_OPEN_EVENT,
  useUploadFailureAlerts,
} from '@/components/mobile-upload-failure-notifications'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { collectIssueContentIds } from '@/lib/mobile-upload-alert-types'
import { CREATION_METHOD_LABELS, type CreationMethod } from '@/lib/photos'
import { mergeTagSuggestions } from '@/lib/tags'
import { ContentAlbumView, type OpenContentRequest } from './content-album-view'
import type { WorkspaceTab } from './workspace-tabs'
import { type ContentItem } from './content-grid'
import { type UploadableProduct } from './content-upload-sheet'
import type { WorkspaceRow } from '@/lib/workspace-rows'
import type { WorkspaceRowView } from '@/lib/workspace-server'
import type { SourceUpload } from './auto-schedule-types'

function TabPanelSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-64 w-full" />
    </div>
  )
}

const ContentTableView = dynamic(
  () => import('./content-table-view').then((mod) => mod.ContentTableView),
  { ssr: false, loading: () => <TabPanelSkeleton /> },
)
const MobileWeeklyPlannerPanel = dynamic(
  () => import('./mobile-weekly-planner-dialog').then((mod) => mod.MobileWeeklyPlannerPanel),
  { ssr: false, loading: () => <TabPanelSkeleton /> },
)
const MobileScheduleTimelinePanel = dynamic(
  () => import('./mobile-schedule-timeline-sheet').then((mod) => mod.MobileScheduleTimelinePanel),
  { ssr: false, loading: () => <TabPanelSkeleton /> },
)
const TikTokCartSchedulePanel = dynamic(
  () => import('./tiktok-cart-schedule-sheet').then((mod) => mod.TikTokCartSchedulePanel),
  { ssr: false, loading: () => <TabPanelSkeleton /> },
)

type ContentPageTab = 'album' | 'table' | 'calendar' | 'tiktok-cart'
type CalendarSubTab = 'planner' | 'timeline'

export interface ContentViewSwitcherProps {
  contents: ContentItem[]
  products: UploadableProduct[]
  /** ?item= deep link — the album view auto-opens that item's preview. */
  initialItemId?: string | null
  /** Server-prefetched count of TikTok uploads ready for cart scheduling so the tab badge paints immediately. */
  initialTiktokReadyCount?: number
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
export function ContentViewSwitcher({
  contents,
  products,
  initialItemId,
  initialTiktokReadyCount = 0,
  headerActions,
  title,
  workspace,
  canEdit,
  canManage = false,
}: ContentViewSwitcherProps) {
  const [activeTab, setActiveTab] = useState<ContentPageTab>('album')
  const [calendarSubTab, setCalendarSubTab] = useState<CalendarSubTab>('planner')
  const [tiktokReadyCountOverride, setTiktokReadyCountOverride] = useState<{
    base: number
    value: number
  } | null>(null)
  const tiktokReadyCount =
    tiktokReadyCountOverride && tiktokReadyCountOverride.base === initialTiktokReadyCount
      ? tiktokReadyCountOverride.value
      : initialTiktokReadyCount
  const handleTiktokReadyCountChange = useCallback(
    (count: number) => {
      setTiktokReadyCountOverride((prev) =>
        prev && prev.base === initialTiktokReadyCount && prev.value === count
          ? prev
          : { base: initialTiktokReadyCount, value: count },
      )
    },
    [initialTiktokReadyCount],
  )
  const [pendingOpenRequest, setPendingOpenRequest] = useState<OpenContentRequest | null>(null)
  const openNonceRef = useRef(0)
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

  const resolvedContents = useMemo(() => {
    const productById = new Map(products.map((product) => [product.id, product]))
    return contents.map((photo) => {
      const resolvedProducts = photo.products.map((ref) => {
        const live = ref.productId ? productById.get(ref.productId) : undefined
        return live ? { ...ref, productName: live.name, brand: live.brand } : ref
      })
      const item: ContentItem = {
        ...photo,
        // Registry names win over link-time snapshots (ADR-0001 display rule),
        // resolved per featured-product row; [0] drives labels/badges.
        products: resolvedProducts,
      }
      // Search covers ID Content, judul, plus EVERY product's brand & name.
      // Precomputed here so typing in search does not rebuild product maps/arrays.
      const haystack = [
        item.contentCode ?? '',
        item.judul ?? '',
        ...resolvedProducts.flatMap((r) => [r.brand, r.productName]),
      ]
        .join(' ')
        .toLowerCase()
      return { item, haystack }
    })
  }, [contents, products])

  const deferredSearch = useDeferredValue(search)

  const filtered = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase()
    const tagFilterLower = tagFilter === 'all' ? '' : tagFilter.toLowerCase()
    return resolvedContents
      .filter(({ item: p, haystack }) => {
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
          (p.tags ?? []).some((t) => t.toLowerCase() === tagFilterLower)
        const matchStatus = statusFilter === 'all' || issueContentIds.has(p.id)
        return matchSearch && matchBrand && matchPic && matchMethod && matchTag && matchStatus
      })
      .map(({ item }) => item)
  }, [resolvedContents, deferredSearch, brandFilter, picFilter, methodFilter, tagFilter, statusFilter, issueContentIds])

  const hasFilter =
    search.trim() !== '' ||
    brandFilter !== 'all' ||
    picFilter !== 'all' ||
    methodFilter !== 'all' ||
    tagFilter !== 'all' ||
    statusFilter !== 'all'

  const resetFilters = useCallback(() => {
    setSearch('')
    setBrandFilter('all')
    setPicFilter('all')
    setMethodFilter('all')
    setTagFilter('all')
    setStatusFilter('all')
  }, [])

  const filteredIdsRef = useRef<Set<string>>(new Set())
  const hasFilterRef = useRef(false)

  useEffect(() => {
    filteredIdsRef.current = new Set(filtered.map((item) => item.id))
    hasFilterRef.current = hasFilter
  }, [filtered, hasFilter])

  // The Workspace lives in the gallery tab, so a table row opens it there and
  // closing it brings the reader back to the table they came from.
  const returnToTableRef = useRef(false)
  const openContentInWorkspace = useCallback(
    (contentId: string, tab?: WorkspaceTab) => {
      returnToTableRef.current = false
      if (!filteredIdsRef.current.has(contentId) && hasFilterRef.current) {
        resetFilters()
      }
      setActiveTab('album')
      openNonceRef.current += 1
      setPendingOpenRequest({ contentId, nonce: openNonceRef.current, tab })
    },
    [resetFilters],
  )

  useEffect(() => {
    const onOpenFailed = (event: Event) => {
      const detail = (event as CustomEvent<{ contentId?: string }>).detail
      const contentId = detail?.contentId
      if (!contentId) return
      openContentInWorkspace(contentId)
    }
    window.addEventListener(MOBILE_FAILURE_OPEN_EVENT, onOpenFailed)
    return () => window.removeEventListener(MOBILE_FAILURE_OPEN_EVENT, onOpenFailed)
  }, [openContentInWorkspace])

  const openFromTable = useCallback(
    (contentId: string, tab: WorkspaceTab) => {
      openContentInWorkspace(contentId, tab)
      returnToTableRef.current = true
    },
    [openContentInWorkspace],
  )
  const returnToTable = useCallback(() => {
    if (!returnToTableRef.current) return
    returnToTableRef.current = false
    setActiveTab('table')
  }, [])

  const consumeOpenRequest = useCallback((nonce: number) => {
    setPendingOpenRequest((current) => (current?.nonce === nonce ? null : current))
  }, [])

  const showingContentViews = activeTab === 'album' || activeTab === 'table'

  return (
    <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as ContentPageTab)} className="w-full gap-4">
      {/* Row 1: Page title + failure badge + 4 separate pill tabs (Galeri, Tabel, Kalender, Keranjang TikTok) + right actions. */}
      <div className="flex flex-wrap items-center gap-3">
        {title && (
          <div className="flex items-center gap-2">
            <h2 className="shrink-0 text-2xl font-semibold tracking-tight"><MobileNavigationTitle>{title}</MobileNavigationTitle></h2>
            {failedCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (!showingContentViews) {
                    setActiveTab('album')
                    setStatusFilter('failed')
                  } else {
                    setStatusFilter((current) => (current === 'failed' ? 'all' : 'failed'))
                  }
                }}
                aria-pressed={showingContentViews && statusFilter === 'failed'}
                className="inline-flex cursor-pointer items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                title="Filter konten yang gagal unggah atau perlu dicek di HP"
              >
                <Badge
                  variant={showingContentViews && statusFilter === 'failed' ? 'destructive' : 'destructive-light'}
                  size="sm"
                  className="gap-1"
                >
                  <TriangleAlertIcon className="size-3" aria-hidden="true" />
                  {failedCount} Gagal Upload
                </Badge>
              </button>
            )}
          </div>
        )}

        <div
          role="tablist"
          aria-label="Tampilan Content"
          className="flex items-center gap-1.5 max-md:order-last max-md:w-full max-md:[&_svg]:hidden md:flex-wrap"
        >
          <Button
            type="button"
            role="tab"
            aria-selected={activeTab === 'album'}
            size="sm"
            variant={activeTab === 'album' ? 'default' : 'outline'}
            className="h-8 rounded-full px-3 text-xs font-medium"
            onClick={() => setActiveTab('album')}
          >
            <ImageIcon className="size-3.5" aria-hidden="true" />
            <span>Galeri</span>
          </Button>
          <Button
            type="button"
            role="tab"
            aria-selected={activeTab === 'table'}
            size="sm"
            variant={activeTab === 'table' ? 'default' : 'outline'}
            className="h-8 rounded-full px-3 text-xs font-medium"
            onClick={() => setActiveTab('table')}
          >
            <TableIcon className="size-3.5" aria-hidden="true" />
            <span>Tabel</span>
          </Button>
          <Button
            type="button"
            role="tab"
            aria-selected={activeTab === 'calendar'}
            size="sm"
            variant={activeTab === 'calendar' ? 'default' : 'outline'}
            className="h-8 rounded-full px-3 text-xs font-medium"
            onClick={() => setActiveTab('calendar')}
          >
            <CalendarRangeIcon className="size-3.5" aria-hidden="true" />
            <span>Kalender</span>
          </Button>
          <Button
            type="button"
            role="tab"
            aria-selected={activeTab === 'tiktok-cart'}
            size="sm"
            variant={activeTab === 'tiktok-cart' ? 'default' : 'outline'}
            className="h-8 rounded-full px-3 text-xs font-medium"
            onClick={() => setActiveTab('tiktok-cart')}
          >
            <ShoppingBagIcon className="size-3.5" aria-hidden="true" />
            <span>Keranjang<span className="max-md:sr-only"> TikTok</span></span>
            {tiktokReadyCount > 0 && (
              <Badge
                variant={activeTab === 'tiktok-cart' ? 'secondary' : 'warning-light'}
                size="xs"
              >
                {tiktokReadyCount}
              </Badge>
            )}
          </Button>
        </div>

        {headerActions && <div className="ml-auto flex shrink-0 items-center gap-2">{headerActions}</div>}
      </div>

      {/* Row 2: Search & filter bar directly underneath for Galeri and Tabel views. */}
      {showingContentViews && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative max-md:min-w-0 max-md:flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari ID Content, produk..."
              className="w-full pl-9 md:w-52"
            />
          </div>
          <PageFilters
            compact
            filters={[
{ label: 'Brand', active: brandFilter !== 'all', control: (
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
) },
{ label: 'PIC', active: picFilter !== 'all', control: (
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
) },
{ label: 'Metode', active: methodFilter !== 'all', control: (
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
) },
              // An empty tag dropdown could only ever return nothing.
              ...(tagOptions.length > 0 ? [{ label: 'Tag', active: tagFilter !== 'all', control: (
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
) }] : []),
{ label: 'Status', active: statusFilter !== 'all', control: (
<Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as 'all' | 'failed')}>
            <SelectTrigger className="w-[144px]">
              <SelectValue placeholder="Status unggah" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua status</SelectItem>
              <SelectItem value="failed">Gagal / Perlu cek ({failedCount})</SelectItem>
            </SelectContent>
          </Select>
) },
            ]}
            onReset={resetFilters}
            resultLabel={`${filtered.length} content`}
          />
          {hasFilter && (
            <Button variant="ghost" className="max-md:hidden" onClick={resetFilters}>
              Reset
            </Button>
          )}
        </div>
      )}

      <TabsContent value="album" className="mt-1">
        <ContentAlbumView
          photos={filtered}
          autoOpenItemId={initialItemId}
          openRequest={pendingOpenRequest}
          onOpenRequestConsumed={consumeOpenRequest}
          onWorkspaceClose={returnToTable}
          workspace={workspace}
          canEdit={canEdit}
          canManage={canManage}
        />
      </TabsContent>

      <TabsContent value="table" className="mt-1">
        <ContentTableView contents={filtered} onOpenWorkspace={openFromTable} />
      </TabsContent>

      <TabsContent value="calendar" className="mt-1">
        <Tabs
          value={calendarSubTab}
          onValueChange={(value) => setCalendarSubTab(value as CalendarSubTab)}
          className="flex flex-col gap-4"
        >
          <TabsList variant="line">
            <TabsTrigger value="planner" className="gap-1.5">
              <CalendarRangeIcon className="size-3.5" aria-hidden="true" />
              Planner Mingguan HP
            </TabsTrigger>
            <TabsTrigger value="timeline" className="gap-1.5">
              <CalendarClockIcon className="size-3.5" aria-hidden="true" />
              Jadwal &amp; Riwayat HP
            </TabsTrigger>
          </TabsList>

          <TabsContent value="planner">
            <MobileWeeklyPlannerPanel
              canEdit={canEdit}
              active={activeTab === 'calendar' && calendarSubTab === 'planner'}
              inline
              onOpenContent={openContentInWorkspace}
            />
          </TabsContent>

          <TabsContent value="timeline">
            <MobileScheduleTimelinePanel
              canEdit={canEdit}
              active={activeTab === 'calendar' && calendarSubTab === 'timeline'}
            />
          </TabsContent>
        </Tabs>
      </TabsContent>

      <TabsContent value="tiktok-cart" className="mt-1">
        <TikTokCartSchedulePanel
          canEdit={canEdit}
          active={activeTab === 'tiktok-cart'}
          inline
          onReadyCountChange={handleTiktokReadyCountChange}
        />
      </TabsContent>
    </Tabs>
  )
}
