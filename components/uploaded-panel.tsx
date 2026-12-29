'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { format } from 'date-fns'
import { id as localeId } from 'date-fns/locale'
import {
  CalendarDays,
  ChartNoAxesColumn,
  Copy,
  DollarSign,
  History,
  MoreVertical,
  Pencil,
  Plus,
  RefreshCw,
  Smartphone,
  Table as TableIcon,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import type { DateRange } from 'react-day-picker'
import {
  type ColumnDef,
  type RowSelectionState,
  type SortingState,
  useTable,
} from '@tanstack/react-table'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/reui/badge'
import { Button } from '@/components/ui/button'
import { NewActionButton } from '@/components/new-action-button'
import { PageFilters } from '@/components/page-filters'
import { useIsMobile } from '@/hooks/use-mobile'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Calendar } from '@/components/ui/calendar'
import { Card } from '@/components/ui/card'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  DataGrid,
  DataGridContainer,
  dataGridFeatures,
  type DataGridFeatures,
} from '@/components/reui/data-grid/data-grid'
import { DataGridColumnHeader } from '@/components/reui/data-grid/data-grid-column-header'
import { DataGridScrollArea } from '@/components/reui/data-grid/data-grid-scroll-area'
import {
  DataGridTableRowSelect,
  DataGridTableRowSelectAll,
} from '@/components/reui/data-grid/data-grid-table'
import { DataGridTableVirtual } from '@/components/reui/data-grid/data-grid-table-virtual'
import {
  formatDeltaValue,
  formatMetricValue,
  formatRelativeTime,
  metricLabel,
  orderedMetricKeys,
} from '@/lib/metrics-format'
import { JENIS_LABELS, CREATION_METHOD_LABELS, libraryItemLabel, type CreationMethod } from '@/lib/photos'
import { mergeTagSuggestions } from '@/lib/tags'
import { TAG_BADGE_VARIANTS } from '@/lib/tag-registry'
import { businessDateToday } from '@/lib/day-window'
import { formatWibRecorded } from '@/lib/wib-time'
import { toAccountOptions } from '@/lib/account-options'
import { productIsCarted } from '@/lib/cart-status'
import { MobileNavigationTitle } from '@/components/mobile-navigation'
import { useCurrentUser } from '@/hooks/use-current-user'
import { hasPagePermission } from '@/lib/pages'
import { usePersistentColumnSizing } from '@/hooks/use-persistent-column-sizing'
import { AttemptHistoryDialog } from './attempt-history-dialog'
import { CommerceInputDialog } from './commerce-input-dialog'
import { MetricsHistoryDialog } from './metrics-history-dialog'
import { TruncatedCell, useIsClipped } from './truncated-cell'
import { ProductListTip } from './product-list-tip'
import { TikTokCartScheduleSheet } from './tiktok-cart-schedule-sheet'
import { UploadedPerformance } from './uploaded-performance'
import { UPLOADED_API } from '@/lib/api-paths'
import {
  UploadedFormDialog,
  PLATFORM_LABELS,
  type AccountOption,
  type ContentOption,
  type MemberOption,
  type ProductOption,
  type UploadedData,
} from './uploaded-form-dialog'

const PLATFORM_KEYS = Object.keys(PLATFORM_LABELS)

/**
 * Canonical metric columns — every value gets its own table column. Keys
 * reported outside this list are appended as extra columns dynamically.
 */
const METRIC_COLUMNS = ['views', 'likes', 'comments', 'shares', 'saves', 'klikEtalase', 'sales', 'revenue'] as const

/**
 * A publication link plus the moment it went out.
 *
 * Both link columns print the time beside the URL, because the URL alone does
 * not say WHEN — a Threads post and its Komentar Sendiri can be hours apart,
 * and the operator scanning this table is usually asking "kapan ini tayang",
 * not "ke mana". `at` is empty for a link whose time was never recorded, and
 * the cell then shows the link alone rather than inventing a midnight.
 */
function LinkedAtCell({ url, at, copy }: { url: string | null; at: string; copy: (value: string) => void }) {
  const { ref, clipped } = useIsClipped(url)
  if (!url) {
    return <span className="text-muted-foreground">—</span>
  }

  const anchor = (
    <a
      ref={ref}
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="block min-w-0 max-w-full truncate text-sm hover:underline"
    >
      {url.replace(/^https?:\/\//, '')}
    </a>
  )

  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex min-w-0 items-center gap-1">
        {/* The column shows the URL without its scheme and clips it well before
            a short link fits, so hover restores the full address — but only
            while it is genuinely clipped (truncated-cell.tsx). */}
        {clipped ? (
          <Tooltip>
            <TooltipTrigger asChild>{anchor}</TooltipTrigger>
            <TooltipContent className="max-w-sm break-all">{url}</TooltipContent>
          </Tooltip>
        ) : (
          anchor
        )}
        <Button variant="ghost" size="icon-sm" title="Salin link" onClick={() => copy(url)}>
          <Copy />
        </Button>
      </div>
      {at !== '' && <span className="text-xs text-muted-foreground">{formatWibRecorded(at)}</span>}
    </div>
  )
}

/** One metric's dedicated column cell: formatted value with its delta beneath. */
function MetricCell({ unggahan, metricKey }: { unggahan: UploadedData; metricKey: string }) {
  const value = unggahan.latestMetrics?.[metricKey]
  const delta = unggahan.latestDelta?.[metricKey]
  if (typeof value !== 'number') return <span className="text-muted-foreground">—</span>
  return (
    <div className="inline-flex flex-col items-end leading-tight">
      <span className="font-medium tabular-nums">{formatMetricValue(metricKey, value)}</span>
      {typeof delta === 'number' && <DeltaChip value={delta} />}
    </div>
  )
}

function DeltaChip({ value }: { value: number }) {
  if (value > 0) {
    return <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">▲{formatDeltaValue(value)}</span>
  }
  if (value < 0) {
    return <span className="text-xs font-medium text-red-600 dark:text-red-400">▼{formatDeltaValue(Math.abs(value))}</span>
  }
  return <span className="text-xs text-muted-foreground">±0</span>
}

/**
 * One method badge, shared by `Metode Post` and `Metode Komentar`.
 *
 * Two columns ask the same question of two different halves of a publication,
 * so they read the same rule: null is NOT a method — it means there is nothing
 * to report (no comment stage, none recorded yet), and it says so with an em
 * dash rather than defaulting to `Manual` and claiming a person did something
 * nobody recorded.
 */
function MethodBadge({ method }: { method: string | null }) {
  if (method !== 'auto' && method !== 'manual') {
    return <span className="text-muted-foreground">—</span>
  }
  return (
    <Badge variant={method === 'auto' ? 'default' : 'outline'}>{method === 'auto' ? 'Auto' : 'Manual'}</Badge>
  )
}

/**
 * Platforms whose TikTok cart this column cannot speak to.
 *
 * The cart is a TikTok mechanism, so every other platform has nothing to
 * report — not "empty", but "not a question asked here".
 */
function cartSkipped(u: UploadedData): boolean {
  return u.platform !== 'tiktok'
}

/**
 * Platforms with no comment stage (request 2026-10-03).
 *
 * `stagesForPlatform` (lib/publication-stages.ts:61) is the authority and says
 * only Shopee is single-step, so TikTok normally WOULD show a comment. The
 * operator reads TikTok's empty comment cells as noise — a fourth repeated
 * em dash in five columns — and asked for them marked as skipped too. So this
 * deliberately diverges from that helper, and says so here rather than leaving
 * the next reader to find the two rules disagreeing.
 *
 * The cost is real and worth stating: a TikTok publication that DOES carry a
 * recorded comment will now show a red "Skip" over it. `skipUnlessRecorded`
 * below is what keeps that from becoming silent data loss.
 */
function commentSkipped(u: UploadedData): boolean {
  return u.platform === 'shopee' || u.platform === 'tiktok'
}

/**
 * Red "Skip" — for a cell that has nothing to report because the platform
 * never asked the question, rather than because the answer is missing.
 *
 * The em dash already covered that, but it covered three unrelated states at
 * once (no such stage / not recorded yet / recorded as nothing), and in a
 * five-column block that made the reader decode each dash. A badge says which.
 */
function SkipBadge() {
  return (
    <Badge variant="destructive" className="uppercase">
      Skip
    </Badge>
  )
}

/**
 * Skip only when the column really has nothing to show.
 *
 * The guard that keeps the Skip badge from becoming data loss: if this row
 * DOES carry a recorded comment, the fact is printed and the badge is not —
 * a red "Skip" sitting on top of a real comment would be the badge lying about
 * data that exists. Only a genuinely empty cell on a skipped platform reads
 * as Skip.
 */
function skipUnlessRecorded(u: UploadedData, skipped: boolean): boolean {
  return skipped && !u.linkComment
}

/**
 * The two cart facts `productIsCarted` reads, pulled off one row.
 *
 * Named so the accessor (which runs on rows the cell never rendered) and the
 * cell cannot drift into reading the fields differently — the column is
 * sorted by exactly what it shows, and those two answers have to be the same
 * answer.
 */
function cartOf(u: UploadedData) {
  return { cartProductIds: u.cartProductIds ?? [], cartConfirmed: u.cartConfirmed ?? null }
}

/**
 * Display status derived from the row's own dates/state — never stored:
 * future upload date means scheduled, a queued measurement overrides, then
 * engagement presence separates live from awaiting-metrics.
 */
function unggahanStatus(u: UploadedData): { label: string; variant: 'default' | 'secondary' | 'outline'; className?: string } {
  const today = businessDateToday()
  if (u.uploadedAt.slice(0, 10) > today) {
    return { label: 'Terjadwal', variant: 'outline' }
  }
  if (u.refreshStatus === 'queued') {
    return {
      label: 'Antre Ukur',
      variant: 'outline',
      className: 'border-amber-500/50 text-amber-600 dark:text-amber-400',
    }
  }
  if (!u.latestMetrics || Object.keys(u.latestMetrics).length === 0) {
    return { label: 'Menunggu Metrik', variant: 'secondary' }
  }
  return { label: 'Live', variant: 'default' }
}

/** Client-side panel so the table refetches after add/edit/delete without a page reload. */
export function UploadedPanel({ initialCartIncomplete = false }: { initialCartIncomplete?: boolean }) {
  // Who is sitting here. Read for the column-width key (see the hook) — the
  // grid has no other use for it, and `useCurrentUser` caches at module level,
  // so the sidebar's own reads share this one request rather than adding one.
  const { user: currentUser } = useCurrentUser()
  const canEditUploaded = currentUser !== null && hasPagePermission(currentUser, '/uploaded', 'edit')
  const canManageUploaded = currentUser !== null && hasPagePermission(currentUser, '/uploaded', 'manage')
  const canViewUploaded = currentUser !== null && hasPagePermission(currentUser, '/uploaded', 'view')
  const [rows, setRows] = useState<UploadedData[] | null>(null)
  const [libraryItems, setLibraryItems] = useState<ContentOption[]>([])
  const [productOptions, setProductOptions] = useState<ProductOption[]>([])
  const [accounts, setAccounts] = useState<AccountOption[]>([])
  const [activeMembers, setActiveMembers] = useState<MemberOption[]>([])
  const [error, setError] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<UploadedData | null>(null)
  const [pendingDelete, setPendingDelete] = useState<UploadedData | null>(null)

  // Metrics dashboard state
  const [commerceTarget, setCommerceTarget] = useState<UploadedData | null>(null)
  const [historyTarget, setHistoryTarget] = useState<UploadedData | null>(null)
  const [attemptTarget, setAttemptTarget] = useState<UploadedData | null>(null)
  const [bulkRefreshing, setBulkRefreshing] = useState(false)
  // Declared with the other state so the loader callback never closes over a
  // setter declared later in the render.
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({})

  // Filters
  const isMobile = useIsMobile()
  const [platformFilter, setPlatformFilter] = useState(initialCartIncomplete ? 'tiktok' : 'all')
  const [cartIncompleteFilter, setCartIncompleteFilter] = useState(initialCartIncomplete)
  /** 'all' | one tag. Case-insensitive exact match, like /content's filter. */
  const [tagFilter, setTagFilter] = useState('all')
  const [deviceFilter, setDeviceFilter] = useState('all')
  const [range, setRange] = useState<DateRange | undefined>(undefined)
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc')
  const [view, setView] = useState<'table' | 'performance'>('table')

  const load = useCallback(async () => {
    if (!canViewUploaded) {
      // Not known yet, rather than empty: access itself is still loading at first.
      setRows(null)
      setLibraryItems([])
      setProductOptions([])
      setAccounts([])
      setActiveMembers([])
      setRowSelection({})
      setDialogOpen(false)
      setEditing(null)
      setPendingDelete(null)
      setCommerceTarget(null)
      setHistoryTarget(null)
      setAttemptTarget(null)
      setError(false)
      return
    }
    try {
      const [uRes, optionsRes] = await Promise.all([
        fetch(UPLOADED_API),
        fetch('/api/options?scope=uploaded'),
      ])
      if (!uRes.ok) throw new Error('Gagal memuat unggahan')
      const uData = await uRes.json() as { uploaded?: unknown[]; unggahan?: unknown[] }
      if (!optionsRes.ok) throw new Error('Gagal memuat opsi unggahan')
      const optionsData = await optionsRes.json() as {
        contents?: Array<{ id: string; title?: string | null; contentCode?: string | null; productIds?: string[]; jenis?: string; primaryBrand?: string | null; primaryProductName?: string | null }>
        products?: Array<{ id: string; brand: string; name: string; effectiveShopeeLink?: string | null; effectiveTiktokLink?: string | null }>
        accounts?: Array<{ id: string; username: string; platform: string }>
        picMembers?: Array<{ id: string; name: string }>
      }
      setRows((uData.uploaded ?? uData.unggahan ?? []) as UploadedData[])
      // Library picker options keyed by ID (labels can duplicate). The item's
      // featured product ids (ADR-0008) drive the Product field's cascade.
      setLibraryItems(
        (optionsData.contents ?? []).map((content) => ({
          id: content.id,
          name: libraryItemLabel({ judul: content.title, contentCode: content.contentCode, brand: content.primaryBrand, productName: content.primaryProductName }),
          type: content.jenis ?? '',
          contentCode: content.contentCode ?? null,
          productIds: content.productIds ?? [],
        })),
      )
      setProductOptions(
        (optionsData.products ?? []).map((p) => ({
          id: p.id,
          name: p.name,
          brand: p.brand,
          effectiveShopeeLink: p.effectiveShopeeLink ?? null,
          effectiveTiktokLink: p.effectiveTiktokLink ?? null,
        })),
      )
      // Registry rows speak `username`; the picker option stays `name`.
      setAccounts(toAccountOptions((optionsData.accounts ?? []).map((account) => ({ ...account, archivedAt: null }))))
      // Uploaded options return active human PICs only; deactivated members stay
      // resolvable in existing rows via the list API's picName enrichment.
      setActiveMembers((optionsData.picMembers ?? []).map((member) => ({ ...member, type: 'human' })))
      setError(false)
    } catch {
      setError(true)
    }
  }, [canViewUploaded])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (canEditUploaded) return
    setRowSelection({})
    setEditing(null)
    setDialogOpen(false)
    setCommerceTarget(null)
  }, [canEditUploaded])

  useEffect(() => {
    if (!canManageUploaded) setPendingDelete(null)
  }, [canManageUploaded])

  const filtered = useMemo(() => {
    if (!rows) return []
    return rows.filter((r) => {
      if (platformFilter !== 'all' && r.platform !== platformFilter) return false
      if (cartIncompleteFilter && (r.platform !== 'tiktok' || !(r.products ?? []).some((product) => !productIsCarted(product.id, cartOf(r))))) return false
      // Tag (2026-10-07): the tags ride the CONTENT, so this filters publications
      // by their asset's labels. Case-insensitive exact match, the same rule the
      // picker applies when storing them.
      if (
        tagFilter !== 'all' &&
        !(r.tags ?? []).some((t) => t.toLowerCase() === tagFilter.toLowerCase())
      ) {
        return false
      }
      if (deviceFilter === 'mobile_all' && r.providerId !== 'mobile-mcp') return false
      if (deviceFilter !== 'all' && deviceFilter !== 'mobile_all' && r.mobileDeviceId !== deviceFilter) {
        return false
      }
      if (range?.from) {
        const day = r.uploadedAt.slice(0, 10)
        const from = format(range.from, 'yyyy-MM-dd')
        const to = range.to ? format(range.to, 'yyyy-MM-dd') : from
        if (day < from || day > to) return false
      }
      return true
    })
  }, [rows, platformFilter, cartIncompleteFilter, tagFilter, deviceFilter, range])

  const countLabel = rows ? `${filtered.length} unggahan` : 'unggahan'

  // uploadedAt is yyyy-MM-dd so lexicographic compare sorts chronologically.
  const sorted = useMemo(() => {
    return [...filtered].sort((a, b) =>
      sortOrder === 'desc' ? b.uploadedAt.localeCompare(a.uploadedAt) : a.uploadedAt.localeCompare(b.uploadedAt),
    )
  }, [filtered, sortOrder])

  /**
   * Every tag in the loaded rows (2026-10-07), for the filter dropdown. Read
   * from `rows`, not `filtered`: the options should not shrink as the operator
   * narrows, or the tag they just picked would vanish from the list.
   */
  const tagOptions = useMemo(
    () => mergeTagSuggestions((rows ?? []).map((r) => ({ tags: r.tags }))),
    [rows],
  )

  const mobileDeviceOptions = useMemo(() => {
    const map = new Map<string, string>()
    for (const row of rows ?? []) {
      if (row.providerId === 'mobile-mcp' && row.mobileDeviceId) {
        map.set(row.mobileDeviceId, row.mobileDeviceName ?? 'HP Kantor')
      }
    }
    return [...map.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [rows])

  // Metric keys reported outside the canonical list get their own extra
  // columns after the fixed ones, so nothing a measurement carries is hidden.
  const extraMetricKeys = useMemo(() => {
    const keys = new Set<string>()
    for (const row of rows ?? []) {
      for (const key of Object.keys(row.latestMetrics ?? {})) {
        if (!(METRIC_COLUMNS as readonly string[]).includes(key)) keys.add(key)
      }
    }
    return orderedMetricKeys(Object.fromEntries([...keys].map((key) => [key, 0])))
  }, [rows])

  // Selection only tracks visible rows so bulk refresh never hits filtered-out items.
  // v9's `RowSelectionState` is a `Record<rowId, true>` — membership IS the value,
  // so a row is selected exactly when its id is a key. That replaces the old
  // `Set<string>` plus three hand-written toggle helpers.
  useEffect(() => {
    setRowSelection({})
  }, [platformFilter, cartIncompleteFilter, tagFilter, range])

  const selectedIds = useMemo(() => Object.keys(rowSelection), [rowSelection])

  // No infinite-scroll window here, on purpose. `c-data-grid-27` — the ReUI
  // example for exactly this — hands the whole set to the virtualizer and stops
  // there: the virtualization IS the "infinite" part. Only the rows in view
  // exist in the DOM, so a thousand rows scroll as cheaply as ten, and there is
  // no window to grow, no end-of-list trigger, and no step size that can drift
  // out of sync with the data. A window on top of a virtualizer buys nothing
  // and is one more thing that can silently cap what renders.
  //
  // `manualPagination` is what makes "the whole set" reach the grid. The
  // shared feature bundle registers a paginated row model, and v9's final row
  // model is the PAGINATED one (`coreRowModelsFeature.utils.js:178`), which
  // slices to the page size — 10 by default
  // (`rowPaginationFeature.utils.js:5`) — unless `manualPagination` opts out
  // and hands back the pre-paginated rows. Without this flag the table renders
  // 10 rows however many it was given, which is the "15 rows came to show 11"
  // failure recorded at the height cap below.

  // The grid's own sort state. It is separate from `sortOrder` above because
  // that one sorts by the `uploadedAt` STRING before the data reaches the grid
  // (see the `sorted` memo), while this one is the per-column sort the operator
  // drives by clicking a `DataGridColumnHeader`. Both can be active at once.
  const [sorting, setSorting] = useState<SortingState>([])

  const [syncingIds, setSyncingIds] = useState<Set<string>>(new Set())
  const refreshOne = useCallback(async (id: string) => {
    if (!canEditUploaded) return 'fail'
    setSyncingIds((previous) => new Set(previous).add(id))
    try {
      const res = await fetch(`${UPLOADED_API}/${id}/refresh`, { method: 'POST' })
      const result: { status?: string; error?: string } = await res.json()
      if (!res.ok || result.status === 'fail') toast.error(result.error ?? 'Sync gagal')
      else if (result.status === 'success') toast.success('Sync berhasil — metrik tersimpan')
      else toast.info(result.status === 'queued' ? 'Menunggu pengukuran Hermes' : 'Sync sedang diproses')
      return result.status ?? 'fail'
    } catch {
      toast.error('Hasil sync belum dapat dibaca — muat ulang untuk memeriksa')
      return 'fail'
    } finally {
      setSyncingIds((previous) => { const next = new Set(previous); next.delete(id); return next })
      void load()
    }
  }, [canEditUploaded, load])


  /**
   * Every column, as a v9 column def.
   *
   * `ColumnDef` takes the feature bundle as its FIRST type argument, so the row
   * type sits second. Cell templates still receive `row.original`, which is why
   * the bodies below are carried over from the old `<TableCell>` JSX unchanged.
   *
   * The metric columns are generated by ONE builder rather than the two
   * duplicated loops the `<Table>` had — the old header expression
   * (`comments` renamed to "Komentar (metrik)") was written twice and could
   * drift; a single `metricColumn` cannot.
   */
  const columns = useMemo<ColumnDef<DataGridFeatures, UploadedData>[]>(() => {
    const metricColumn = (key: string): ColumnDef<DataGridFeatures, UploadedData> => ({
      id: `metric-${key}`,
      header: ({ column }) => (
        <DataGridColumnHeader
          title={key === 'comments' ? 'Komentar (metrik)' : metricLabel(key)}
          column={column}
          visibility
        />
      ),
      cell: ({ row }) => (
        <div className="text-right">
          <MetricCell unggahan={row.original} metricKey={key} />
        </div>
      ),
      // The value lives in a nested object, not on the row, so the grid cannot
      // infer a sort from an accessor — reading it explicitly is what makes the
      // header's sort arrow order these columns correctly.
      accessorFn: (u) => {
        const value = u.latestMetrics?.[key]
        return typeof value === 'number' ? value : null
      },
      sortFn: 'auto',
      size: 110,
      // Floors rather than `enableResizing: false` (2026-10-02): every column
      // is draggable, and the ones that must not collapse say so here. The
      // metric number needs room for a comma-separated total; the label wraps
      // its badge's own width.
      minSize: 80,
    })

    return [
      {
        id: 'select',
        header: () => canEditUploaded ? <DataGridTableRowSelectAll /> : null,
        cell: ({ row }) => canEditUploaded ? <DataGridTableRowSelect row={row} /> : null,
        size: 40,
        enableSorting: false,
        enableHiding: false,
        minSize: 40,
      },
      {
        accessorKey: 'uploadedAt',
        id: 'status',
        header: ({ column }) => <DataGridColumnHeader title="Status" column={column} visibility />,
        cell: ({ row }) => {
          const status = unggahanStatus(row.original)
          return (
            <Badge variant={status.variant} className={status.className}>
              {status.label}
            </Badge>
          )
        },
        // The badge is derived from the date, so sorting by this column sorts
        // by the date itself rather than by that label's alphabetical order.
        accessorFn: (u) => u.uploadedAt,
        sortFn: 'datetime',
        size: 130,
        minSize: 100,
      },
      {
        accessorKey: 'contentCode',
        id: 'content',
        header: ({ column }) => <DataGridColumnHeader title="Content" column={column} visibility />,
        cell: ({ row }) => {
          const u = row.original
          return (
            <div className="font-medium">
              <a
                href={`/content?item=${u.itemId}`}
                target="_blank"
                rel="noopener noreferrer"
                title={`Preview ${u.contentCode ?? u.itemName} di /content`}
                className="block truncate font-mono hover:underline"
              >
                {u.contentCode ?? u.itemName}
              </a>
              {u.notes && (
                <TruncatedCell
                  className="block text-xs font-normal text-muted-foreground"
                  value={u.notes}
                >
                  {u.notes}
                </TruncatedCell>
              )}
            </div>
          )
        },
        accessorFn: (u) => u.contentCode ?? u.itemName,
        sortFn: 'text',
        size: 200,
      },
      {
        accessorKey: 'itemType',
        id: 'jenis',
        header: ({ column }) => <DataGridColumnHeader title="Jenis" column={column} visibility />,
        cell: ({ row }) =>
          row.original.itemType ? (
            <Badge variant="outline">{JENIS_LABELS[row.original.itemType] ?? row.original.itemType}</Badge>
          ) : (
            <span className="text-muted-foreground">—</span>
          ),
        size: 120,
        minSize: 90,
      },
      {
        accessorKey: 'creationMethod',
        id: 'creation',
        header: ({ column }) => <DataGridColumnHeader title="Metode Creation" column={column} visibility />,
        cell: ({ row }) =>
          row.original.creationMethod ? (
            <span className="text-sm">
              {CREATION_METHOD_LABELS[row.original.creationMethod as CreationMethod] ??
                row.original.creationMethod}
            </span>
          ) : (
            <span className="text-muted-foreground">—</span>
          ),
        size: 150,
        minSize: 100,
      },
      {
        accessorKey: 'creatorName',
        id: 'creator',
        header: ({ column }) => <DataGridColumnHeader title="Creator" column={column} visibility />,
        cell: ({ row }) => row.original.creatorName ? <TruncatedCell className="text-sm" value={row.original.creatorName}>{row.original.creatorName}</TruncatedCell> : <span className="text-muted-foreground">—</span>,
        size: 160,
        minSize: 100,
      },
      {
        id: 'tags',
        header: ({ column }) => <DataGridColumnHeader title="Tag" column={column} visibility />,
        accessorFn: (u) => (u.tags ?? []).join(' '),
        sortFn: 'text',
        cell: ({ row }) => {
          const tags = row.original.tags ?? []
          if (tags.length === 0) return <span className="text-muted-foreground">—</span>
          // Keep one shortened badge so it cannot overlap the adjacent column.
          const first = tags[0]
          const label = first.length > 18 ? `${first.slice(0, 17)}…` : first
          const extra = tags.length - 1
          return (
            <Tooltip>
              <TooltipTrigger asChild>
                <div className="flex min-w-0 items-center gap-1">
                  <Badge variant={TAG_BADGE_VARIANTS[row.original.tagDetails?.[0]?.color ?? 'neutral']} className="rounded-md">{label}</Badge>
                  {extra > 0 && <Badge variant="secondary" className="rounded-md">+{extra}</Badge>}
                </div>
              </TooltipTrigger>
              <TooltipContent className="max-w-sm"><span className="block">{tags.join(' · ')}</span></TooltipContent>
            </Tooltip>
          )
        },
        size: 180,
      },
      {
        accessorKey: 'platform',
        id: 'platform',
        header: ({ column }) => <DataGridColumnHeader title="Platform" column={column} visibility />,
        cell: ({ row }) => (
          <Badge variant="secondary">{PLATFORM_LABELS[row.original.platform] ?? row.original.platform}</Badge>
        ),
        size: 110,
        minSize: 90,
      },
      {
        accessorKey: 'accountName',
        id: 'account',
        header: ({ column }) => <DataGridColumnHeader title="Akun Sosmed" column={column} visibility />,
        cell: ({ row }) => (
          <TruncatedCell value={row.original.accountName}>
            {row.original.accountName}
          </TruncatedCell>
        ),
        // The `Cart ✓` badge that used to sit here is gone (2026-10-01). It
        // answered the same question as the `Keranjang TikTok` column — is the
        // cart filled — twice, in two columns, and the duplicate was the wrong
        // one: a cart belongs to a PUBLICATION, not to the Akun Sosmed that
        // posted it, so the fact was parked beside the wrong subject. That
        // column now says it once, by naming the products that are actually in
        // the cart.
        size: 150,
      },
      {
        id: 'products',
        header: ({ column }) => <DataGridColumnHeader title="Product" column={column} visibility />,
        cell: ({ row }) => {
          const products = row.original.products ?? []
          if (products.length === 0) {
            return <span className="text-muted-foreground">—</span>
          }
          const label = products.map((p) => p.name).join(', ')
          return (
            <TruncatedCell className="block text-sm" value={label}>
              {label}
            </TruncatedCell>
          )
        },
        accessorFn: (u) => (u.products ?? []).map((p) => p.name).join(', '),
        sortFn: 'text',
        size: 200,
      },
      {
        // The TikTok cart, as a column of its own (request 2026-09-29). The
        // Product column above answers "what does this post market" — the
        // registered product set — and folding the cart into it made that
        // answer ambiguous. Two separate columns let the eye compare them
        // directly, which is how you spot the product still owed.
        id: 'cart',
        header: ({ column }) => <DataGridColumnHeader title="Keranjang TikTok" column={column} visibility />,
        cell: ({ row }) => {
          const u = row.original
          // TikTok only. Shopee's cart is a different mechanism — a hard
          // prerequisite of its main post (ADR-0026), recorded on the stage —
          // so this column would be naming a fact it cannot see.
          if (cartSkipped(u)) return <SkipBadge />
          const carted = (u.products ?? []).filter((p) => productIsCarted(p.id, cartOf(u)))
          // Only the products that ARE in the cart, and NOTHING at all when
          // none are. Listing the products still owed read as "the cart is
          // filled" to anyone scanning the column — the names were the
          // problem, not the mark beside them. The Product column already
          // shows what the post markets; this one answers "which of those are
          // in the TikTok cart", and an empty cell IS that answer.
          if (carted.length === 0) return <span className="text-muted-foreground">—</span>
          // The names stack and clip as soon as the column narrows, so the
          // cell also lists the whole cart on hover — same affordance as the
          // Content table's product cell, and for the same reason: the cell
          // shows that there IS a cart, not which products it holds.
          return (
            <ProductListTip products={carted}>
              <div className="flex min-w-0 flex-col gap-0.5">
                {carted.map((p) => (
                  <span key={p.id} className="truncate text-sm">
                    {p.name}
                  </span>
                ))}
              </div>
            </ProductListTip>
          )
        },
        accessorFn: (u) =>
          u.platform !== 'tiktok'
            ? ''
            : (u.products ?? [])
                .filter((p) => productIsCarted(p.id, cartOf(u)))
                .map((p) => p.name)
                .join(', '),
        sortFn: 'text',
        size: 200,
      },
      /* The POST half and the COMMENT half, side by side and in that order
         (request 2026-10-01): Metode · PIC · Link · Caption, then the same four
         for the comment.

         One column per fact, not one column per row: `Metode Post` and `Metode
         Komentar` are different columns because they are different facts, and a
         publication routinely has both — the engine posted, a human wrote the
         comment. The same holds for the two PICs. Merging either pair into a
         single column would force the reader to hold two answers in one cell and
         guess which belongs to which. */
      {
        accessorKey: 'method',
        id: 'method',
        header: ({ column }) => <DataGridColumnHeader title="Metode Post" column={column} visibility />,
        cell: ({ row }) => (
          <div className="flex flex-wrap items-center gap-1">
            <MethodBadge method={row.original.method ?? null} />
            {row.original.providerId === 'mobile-mcp' && (
              <Badge variant="outline" size="xs" className="gap-1">
                <Smartphone className="size-3" aria-hidden="true" />
                {row.original.mobileDeviceName ?? 'HP'}
              </Badge>
            )}
          </div>
        ),
        accessorFn: (u) =>
          u.providerId === 'mobile-mcp'
            ? `${u.method} · ${u.mobileDeviceName ?? 'HP'}`
            : u.method,
        sortFn: 'text',
        size: 175,
      },
      {
        accessorKey: 'picName',
        id: 'pic',
        header: ({ column }) => <DataGridColumnHeader title="PIC Post" column={column} visibility />,
        cell: ({ row }) =>
          row.original.picName ?? (
            <Badge variant={row.original.handledBy === 'agent' ? 'default' : 'outline'}>
              {row.original.handledBy === 'agent' ? 'Agent' : 'Human'}
            </Badge>
          ),
        accessorFn: (u) => u.picName ?? (u.handledBy === 'agent' ? 'Agent' : 'Human'),
        sortFn: 'text',
        size: 120,
      },
      {
        accessorKey: 'linkUpload',
        id: 'linkPosting',
        header: ({ column }) => <DataGridColumnHeader title="Link Posting" column={column} visibility />,
        cell: ({ row }) => (
          <LinkedAtCell url={row.original.linkUpload} at={row.original.uploadedAt} copy={copyLink} />
        ),
        size: 260,
      },
      {
        accessorKey: 'caption',
        id: 'caption',
        header: ({ column }) => <DataGridColumnHeader title="Caption" column={column} visibility />,
        cell: ({ row }) =>
          row.original.caption ? (
            <TruncatedCell className="text-sm" value={row.original.caption}>
              {row.original.caption}
            </TruncatedCell>
          ) : (
            <span className="text-muted-foreground">—</span>
          ),
        size: 260,
      },
      {
        id: 'methodKomentar',
        header: ({ column }) => <DataGridColumnHeader title="Metode Komentar" column={column} visibility />,
        // Null on a platform with no comment stage, on a stage not yet
        // recorded, and on an Unggahan with no queue row alike — three
        // situations that must not look like each other, so the em dash stays
        // silent rather than claiming a method. The no-stage case is the one
        // that gets a red Skip instead (2026-10-03).
        cell: ({ row }) => {
          const u = row.original
          if (skipUnlessRecorded(u, commentSkipped(u))) return <SkipBadge />
          return <MethodBadge method={u.linkComment?.method ?? null} />
        },
        accessorFn: (u) => u.linkComment?.method ?? null,
        sortFn: 'text',
        size: 130,
      },
      {
        id: 'picKomentar',
        header: ({ column }) => <DataGridColumnHeader title="PIC Komentar" column={column} visibility />,
        cell: ({ row }) => {
          const u = row.original
          if (skipUnlessRecorded(u, commentSkipped(u))) return <SkipBadge />
          return u.linkComment?.picName ? (
            <span>{u.linkComment.picName}</span>
          ) : (
            <span className="text-muted-foreground">—</span>
          )
        },
        accessorFn: (u) => u.linkComment?.picName ?? null,
        sortFn: 'text',
        size: 120,
      },
      {
        id: 'linkKomentar',
        header: ({ column }) => <DataGridColumnHeader title="Link Komentar" column={column} visibility />,
        cell: ({ row }) => {
          const u = row.original
          if (skipUnlessRecorded(u, commentSkipped(u))) return <SkipBadge />
          return (
            <LinkedAtCell
              url={u.linkComment?.url ?? null}
              at={u.linkComment?.at ?? ''}
              copy={copyLink}
            />
          )
        },
        // The comment link is nullable and the time lives on the nested stage
        // record, so there is no single accessor to sort on — it is left
        // sortable by the URL itself when there is one.
        accessorFn: (u) => u.linkComment?.url ?? null,
        sortFn: 'text',
        size: 260,
      },
      {
        accessorKey: 'commentText',
        id: 'commentText',
        header: ({ column }) => <DataGridColumnHeader title="Komentar" column={column} visibility />,
        cell: ({ row }) => {
          const u = row.original
          if (skipUnlessRecorded(u, commentSkipped(u))) return <SkipBadge />
          return u.commentText ? (
            <TruncatedCell className="text-sm" value={u.commentText}>
              {u.commentText}
            </TruncatedCell>
          ) : (
            <span className="text-muted-foreground">—</span>
          )
        },
        size: 260,
      },
      {
        accessorKey: 'music',
        id: 'music',
        header: ({ column }) => <DataGridColumnHeader title="Musik" column={column} visibility />,
        cell: ({ row }) =>
          row.original.music ? (
            <TruncatedCell className="text-sm" value={row.original.music}>
              {row.original.music}
            </TruncatedCell>
          ) : (
            <span className="text-muted-foreground">—</span>
          ),
        size: 160,
      },
      ...METRIC_COLUMNS.map(metricColumn),
      ...extraMetricKeys.map(metricColumn),
      {
        accessorKey: 'latestMeasuredAt',
        id: 'measured',
        header: ({ column }) => <DataGridColumnHeader title="Update Terakhir" column={column} visibility />,
        cell: ({ row }) => {
          const u = row.original
          const syncing = syncingIds.has(u.id) || (u.lastSyncStatus === 'syncing' && !!u.lastSyncAttemptAt && Date.now() - Date.parse(u.lastSyncAttemptAt) < 120_000)
          const queued = u.refreshStatus === 'queued'
          const at = u.lastSyncAttemptAt ?? u.latestMeasuredAt
          const status = syncing ? 'Syncing' : queued ? 'Menunggu' : u.lastSyncStatus === 'success' ? 'Success' : u.lastSyncStatus === 'fail' ? 'Fail' : 'Belum sync'
          return (
            <div className="flex items-center gap-2 whitespace-nowrap">
              <Tooltip>
                <TooltipTrigger asChild>
                  <div className="flex flex-col gap-1">
                    <span className="text-sm text-muted-foreground">{at ? formatRelativeTime(at) : '—'}</span>
                    <Badge size="sm" variant={status === 'Success' ? 'success-light' : status === 'Fail' ? 'destructive-light' : 'secondary'}>{status}</Badge>
                  </div>
                </TooltipTrigger>
                <TooltipContent>
                  <p>{u.lastSyncError ?? 'Waktu percobaan sync terakhir'}</p>
                  {at && <p>{formatWibRecorded(at)}</p>}
                  {u.latestMeasuredAt && <p>Data metrik: {formatWibRecorded(u.latestMeasuredAt)}</p>}
                </TooltipContent>
              </Tooltip>
              {canEditUploaded && <Button variant="ghost" size="icon-sm" title="Sync metrik" disabled={queued || syncing} onClick={() => void refreshOne(u.id)}>
                <RefreshCw />
              </Button>}
            </div>
          )
        },
        sortFn: 'datetime',
        size: 180,
        minSize: 140,
      },
      {
        id: 'actions',
        header: () => null,
        cell: ({ row }) => {
          const u = row.original
          const attempts = u.failedAttempts?.length ?? 0
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="ml-auto"
                  aria-label={`Aksi untuk ${u.itemName}`}
                >
                  <MoreVertical aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                {canViewUploaded && <DropdownMenuItem
                  title={attempts > 0 ? `${attempts} percobaan otomatis gagal` : 'Riwayat percobaan otomatis'}
                  onSelect={() => canViewUploaded && setAttemptTarget(u)}
                >
                  <TriangleAlert />
                  Riwayat percobaan otomatis
                  {attempts > 0 && <span className="ml-auto text-xs text-amber-600 dark:text-amber-400">{attempts}</span>}
                </DropdownMenuItem>}
                {canViewUploaded && <DropdownMenuItem onSelect={() => canViewUploaded && setHistoryTarget(u)}>
                  <History />
                  Riwayat metrik
                </DropdownMenuItem>}
                {canEditUploaded && <DropdownMenuItem onSelect={() => setCommerceTarget(u)}>
                  <DollarSign />
                  Input angka penjualan
                </DropdownMenuItem>}
                {canEditUploaded && <DropdownMenuItem onSelect={() => {
                  if (!canEditUploaded) return
                  setEditing(u)
                  setDialogOpen(true)
                }}>
                  <Pencil />
                  Edit
                </DropdownMenuItem>}
                {canManageUploaded && <DropdownMenuItem variant="destructive" onSelect={() => setPendingDelete(u)}>
                  <Trash2 />
                  Hapus
                </DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
          )
        },
        size: 48,
        minSize: 48,
        maxSize: 48,
        meta: { cellClassName: 'text-right px-2' },
        enableResizing: false,
        enableSorting: false,
        enableHiding: false,
      },
    ]
  }, [canEditUploaded, canManageUploaded, canViewUploaded, extraMetricKeys, refreshOne, syncingIds])

  // Column widths that outlive a reload, kept per signed-in person (2026-10-01).
  // Null until the session resolves — the hook then reads the key that matches
  // this person, so two people sharing the laptop do not inherit each other's
  // layout.
  const { columnSizing, onColumnSizingChange } = usePersistentColumnSizing(
    'uploaded',
    currentUser?.id,
  )

  const table = useTable({
    features: dataGridFeatures,
    // The whole filtered set, unsliced — see the note above on why there is no
    // window. Paired with `manualPagination` below, which is what keeps the
    // paginated row model from cutting it to 10.
    data: sorted,
    // See above: the grid's own sort is applied to `sorted`, and pagination is
    // expected to have happened before the data arrives — which it has not.
    manualPagination: true,
    columns,
    getRowId: (u: UploadedData) => u.id,
    enableRowSelection: canEditUploaded,
    state: { sorting, rowSelection, columnSizing },
    onSortingChange: setSorting,
    onRowSelectionChange: setRowSelection,
    onColumnSizingChange,
  })

  const refreshSelected = async () => {
    if (!canEditUploaded || selectedIds.length === 0 || bulkRefreshing) return
    setBulkRefreshing(true)
    try {
      const outcomes: string[] = []
      const pending = [...selectedIds]
      await Promise.all(Array.from({ length: Math.min(2, pending.length) }, async () => {
        while (pending.length) {
          const id = pending.shift()
          if (id) outcomes.push(await refreshOne(id))
        }
      }))
      toast.info(`Sync: ${outcomes.filter((s) => s === 'success').length} Success, ${outcomes.filter((s) => s === 'fail').length} Fail, ${outcomes.filter((s) => s === 'queued' || s === 'in_progress').length} menunggu` )
      setRowSelection({})
      void load()
    } catch {
      toast.error('Gagal mengantrekan refresh massal')
    } finally {
      setBulkRefreshing(false)
    }
  }

  const confirmDelete = async () => {
    if (!canManageUploaded) return
    const target = pendingDelete
    setPendingDelete(null)
    if (!target) return
    try {
      const res = await fetch(`${UPLOADED_API}/${target.id}`, { method: 'DELETE' })
      if (!res.ok) {
        toast.error('Gagal menghapus unggahan')
        return
      }
      toast.success('Unggahan dihapus')
      void load()
    } catch {
      toast.error('Gagal menghapus unggahan')
    }
  }

  const copyLink = async (link: string) => {
    try {
      await navigator.clipboard.writeText(link)
      toast.success('Link disalin')
    } catch {
      toast.error('Gagal menyalin link')
    }
  }

  if (!canViewUploaded) return null

  const resetFilters = () => {
    setPlatformFilter('all')
    setCartIncompleteFilter(false)
    setTagFilter('all')
    setDeviceFilter('all')
    setRange(undefined)
    setSortOrder('desc')
    setRowSelection({})
  }

  return (
    <div className="flex flex-col gap-6">
      {/* ONE control row, the same shape /content uses: page title, then the
          filters immediately right of it, then the page action pinned to the
          row's real right edge by `ml-auto`. The row wraps rather than
          scrolling, so nothing is clipped on a narrow window.

          The title lives HERE rather than in `page.tsx` for the reason
          `content-view-switcher` documents: a heading rendered above this row
          would need its own flex box, and the two would fight over wrapping.
          What differs from /content is the bulk-action cluster — it appears
          only while rows are selected, so it sits at the left of the action
          group rather than replacing it, and a selection can never push the
          New Upload button off the row. */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1.5">
          <h2 className="shrink-0 text-2xl font-semibold tracking-tight"><MobileNavigationTitle>Uploaded</MobileNavigationTitle></h2>
        </div>
        {/* A second row of its own on a phone, dissolved into this one from md. */}
        <div className="flex flex-wrap items-center gap-2 max-md:order-last max-md:w-full md:contents">
        {/* The same pill tabs /content uses for its views. */}
        <div role="tablist" aria-label="Tampilan Uploaded" className="flex items-center gap-1.5">
          {([
            ['table', 'Tabel', TableIcon],
            ['performance', 'Performa', ChartNoAxesColumn],
          ] as const).map(([value, label, Icon]) => (
            <Button
              key={value}
              type="button"
              role="tab"
              aria-selected={view === value}
              size="sm"
              variant={view === value ? 'default' : 'outline'}
              className="h-8 rounded-full px-3 text-xs font-medium"
              onClick={() => {
                setView(value)
                setRowSelection({})
              }}
            >
              <Icon className="size-3.5" aria-hidden="true" />
              {label}
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 max-md:contents">
          <PageFilters
            filters={[
              { label: 'Platform', active: platformFilter !== 'all', control: (
<Select value={platformFilter} onValueChange={(value) => { if (cartIncompleteFilter) setCartIncompleteFilter(false); setPlatformFilter(value) }}>
            <SelectTrigger className="w-[170px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua platform</SelectItem>
              {PLATFORM_KEYS.map((key) => (
                <SelectItem key={key} value={key}>
                  {PLATFORM_LABELS[key]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
) },
              // Tag and phone filters only exist when a row can match them.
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
              ...(mobileDeviceOptions.length > 0 ? [{ label: 'Perangkat', active: deviceFilter !== 'all', control: (
<Select
              value={deviceFilter}
              onValueChange={(value) => {
                setDeviceFilter(value)
                setRowSelection({})
              }}
            >
              <SelectTrigger className="w-[175px]">
                <SelectValue placeholder="Perangkat HP" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua perangkat</SelectItem>
                <SelectItem value="mobile_all">Semua upload HP</SelectItem>
                {mobileDeviceOptions.map((device) => (
                  <SelectItem key={device.id} value={device.id}>
                    {device.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
) }] : []),
              { label: 'Tanggal', active: range?.from !== undefined, control: (
<Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" className="justify-start font-normal">
                <CalendarDays />
                {range?.from && range?.to
                  ? `${format(range.from, 'd MMM', { locale: localeId })} – ${format(range.to, 'd MMM', { locale: localeId })}`
                  : 'Semua tanggal'}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="start">
              <Calendar
                locale={localeId}
                mode="range"
                selected={range}
                onSelect={setRange}
                numberOfMonths={isMobile ? 1 : 2}
                autoFocus
              />
            </PopoverContent>
          </Popover>
) },
              ...(view === 'table' ? [{ label: 'Urutan', active: sortOrder !== 'desc', control: (
<Select value={sortOrder} onValueChange={(v) => setSortOrder(v as 'desc' | 'asc')}>
            <SelectTrigger className="w-[150px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="desc">Terbaru dulu</SelectItem>
              <SelectItem value="asc">Terlama dulu</SelectItem>
            </SelectContent>
          </Select>
) }] : []),
            ]}
            onReset={resetFilters}
            resultLabel={countLabel}
          />
          {cartIncompleteFilter && (
            <div className="flex items-center gap-1">
              <Badge variant="warning-light">Keranjang TikTok belum lengkap</Badge>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setCartIncompleteFilter(false)
                  setPlatformFilter('all')
                }}
              >
                Hapus filter keranjang
              </Button>
            </div>
          )}
          {(platformFilter !== 'all' || cartIncompleteFilter || tagFilter !== 'all' || deviceFilter !== 'all' || range?.from) && (
            <Button
              variant="ghost"
              size="sm"
              className="max-md:hidden"
              onClick={resetFilters}
            >
              Reset filter
            </Button>
          )}
          <span className="text-sm text-muted-foreground max-md:hidden">
            {rows && countLabel}
          </span>
        </div>
        </div>
        {/* `ml-auto` targets the ROW's right edge, not this block's — the same
            reasoning `content-view-switcher` records at its own action slot.
            Inside the block it would only reach the block's edge, which sits
            mid-row once the filters wrap. */}
        <div className="ml-auto flex items-center justify-end gap-2 max-md:flex-wrap md:shrink-0">
          {canEditUploaded && selectedIds.length > 0 && (
            <>
              <span className="text-sm text-muted-foreground">{selectedIds.length} dipilih</span>
              <Button size="sm" onClick={() => void refreshSelected()} disabled={!canEditUploaded || bulkRefreshing}>
                <RefreshCw />
                Sync metrik terpilih
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setRowSelection({})}>
                Batal
              </Button>
            </>
          )}
          <TikTokCartScheduleSheet canEdit={canEditUploaded} onChanged={() => void load()} />
          {canEditUploaded && <Tooltip>
            <TooltipTrigger asChild>
              {/* Off for now, so it does not take room on a phone. */}
              <span className="inline-flex max-md:hidden">
                <NewActionButton disabled>
                  <Plus />
                  New Upload
                </NewActionButton>
              </span>
            </TooltipTrigger>
            <TooltipContent>Sementara dinonaktifkan — catat lewat Post Manual di panel Platform pada halaman Content</TooltipContent>
          </Tooltip>}
        </div>
      </div>

      {error && <p className="text-sm text-destructive">Gagal memuat daftar unggahan.</p>}
      {!error && rows === null && (
        <div className="space-y-2">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      )}
      {rows !== null && rows.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Belum ada unggahan tercatat — catatkan lewat Post Manual di panel Platform pada halaman Content.
        </p>
      )}
      {rows !== null && rows.length > 0 && filtered.length === 0 && (
        <p className="text-sm text-muted-foreground">Tidak ada unggahan yang cocok dengan filter.</p>
      )}

      {filtered.length > 0 && view === 'performance' && (
        <UploadedPerformance rows={filtered} onOpenHistory={setHistoryTarget} />
      )}
      {filtered.length > 0 && view === 'table' && (
        <DataGrid
          table={table}
          recordCount={sorted.length}
          tableLayout={{
            // 'fixed', not 'auto' (2026-10-02) — see products-list.tsx: under
            // `auto` the browser ignores the grid's width variables and sizes
            // columns from cell content, so a drag commits but never shows.
            width: 'fixed',
            columnsResizable: true,
            columnsMovable: true,
            columnsVisibility: true,
            headerSticky: true,
          }}
        >
          <div className="w-full space-y-2.5">
            <Card className="p-0">
              <DataGridContainer>
                {/* `h-`, NOT `max-h` — and the difference is the whole ballgame.

                    The Viewport inside renders `size-full` (`h-full`), and a
                    percentage height only resolves against a parent with a
                    DEFINITE height. `max-h` is a ceiling, not a height: with
                    only that, `h-full` falls back to `auto`, the viewport grows
                    to fit all its rows, and the scrollbar never appears because
                    nothing overflows it. The outer box then clips at the cap
                    and the rows past the edge are simply unreachable.

                    That is not hypothetical — it is what `max-h-` produced here:
                    the viewport measured 984px tall inside a 680px box, with
                    zero scrollable range, and rows 11-15 sat in the DOM with
                    nowhere to scroll to. `c-data-grid-27` avoids it the obvious
                    way, by passing a real height (`h-[480px]`).

                    `120px` is the chrome above and below: the layout's `py-6`
                    (48), the sidebar's inset `m-2` (16, desktop only), the
                    control row (~40), the gap to the table (24, the `gap-6`
                    above), and the 22px wanted between the table and the
                    viewport edge — 150, less the 30px handed back to the table.

                    It was 152px, and 10 of those paid for the paginator this
                    table no longer has. The brief then asked for +8px (152 →
                    144), again for +32px (144 → 112), and finally for a
                    wider gap between the heading and the table — which spent
                    8px of height to buy 8px of air (112 → 120). The gap and
                    this number are two halves of one change: widening one
                    without shortening the other pushes the table's bottom
                    edge below the fold, and the PAGE starts scrolling instead
                    of the table.

                    The floor is 88px — the chrome ABOVE the table alone, with
                    the current `gap-6`. Past that the table's bottom edge drops
                    below the fold and the whole page scrolls. 120 keeps 32px
                    of room for the control row WRAPPING to a second line on a
                    narrow window; at the floor exactly, a wrapped filter would
                    push the page into that scroll.

                    It is a subtraction of estimates, so it is deliberately one
                    obvious number rather than spread across several wrappers —
                    when it needs nudging, this is the one line to change. An
                    earlier version spread the same budget between a page-level
                    cap and this one; two subtractions compete and the tighter
                    one wins silently, which is how 15 rows came to show 11.
                    That page-level cap, and the page-level gap that doubled the
                    space above the table, have both been removed.

                    `overscroll-contain` is what stops the rubber-band. Dragging
                    down at the top of the table used to pull the whole thing
                    with it — the pull-to-refresh gesture — because every
                    scroller in the chain was `overscroll-behavior: auto`, so
                    the gesture reached the document even though the document
                    had nowhere to scroll. `contain` ends the chain at the
                    scroller: the table gives on its own and the page stays put.

                    It goes on `viewportClassName`, not `className`, because the
                    Viewport is the scroller and `overscroll-behavior` does not
                    cascade — on Root it reads `contain` while the Viewport
                    stays `auto`, which fixes nothing. */}
                <DataGridScrollArea
                  className="h-[calc(100dvh-120px)] w-full"
                  viewportClassName="overscroll-contain"
                >
                  {/* The virtual table, not the plain one. It renders only the
                      rows in view, so a set that keeps growing costs the same
                      to scroll — which is the whole reason for choosing it
                      over a plain table.

                      No `onFetchMore`, so this stays out of the grid's infinite
                      mode (which `data-grid-table-virtual.tsx:697` keys off
                      `typeof onFetchMore === 'function'`): there is nothing to
                      fetch, because every row is already in `data` and there
                      is no window to grow. */}
                  <DataGridTableVirtual />
                </DataGridScrollArea>
              </DataGridContainer>
            </Card>
          </div>
        </DataGrid>
      )}

      {canEditUploaded && <UploadedFormDialog
        unggahan={editing}
        products={productOptions}
        contents={libraryItems}
        accounts={accounts}
        members={activeMembers}
        open={dialogOpen}
        onOpenChange={(open) => canEditUploaded && setDialogOpen(open)}
        onChanged={() => void load()}
      />}

      {canEditUploaded && <CommerceInputDialog
        unggahan={commerceTarget}
        open={commerceTarget !== null}
        onOpenChange={(open) => !open && canEditUploaded && setCommerceTarget(null)}
        onSaved={() => void load()}
      />}

      {canViewUploaded && <MetricsHistoryDialog
        unggahan={historyTarget}
        open={historyTarget !== null}
        onOpenChange={(open) => !open && setHistoryTarget(null)}
      />}

      {canViewUploaded && <AttemptHistoryDialog
        unggahan={attemptTarget}
        open={attemptTarget !== null}
        onOpenChange={(open) => !open && setAttemptTarget(null)}
      />}

      <AlertDialog open={canManageUploaded && !!pendingDelete} onOpenChange={(open) => !open && canManageUploaded && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus Unggahan?</AlertDialogTitle>
            <AlertDialogDescription>
              Catatan publikasi “{pendingDelete?.itemName}” di {pendingDelete ? PLATFORM_LABELS[pendingDelete.platform] : ''}{' '}
              akan dihapus beserta seluruh riwayat metriknya. Content dan akunnya tidak ikut terhapus.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction disabled={!canManageUploaded} onClick={() => void confirmDelete()}>Hapus</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

/** Legacy alias kept for compatibility with existing consumers. */
export const UnggahanPanel = UploadedPanel
