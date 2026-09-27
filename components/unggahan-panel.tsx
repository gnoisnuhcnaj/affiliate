'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { format } from 'date-fns'
import { id as localeId } from 'date-fns/locale'
import {
  CalendarDays,
  Copy,
  DollarSign,
  History,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import type { DateRange } from 'react-day-picker'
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
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Checkbox } from '@/components/ui/checkbox'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  formatDeltaValue,
  formatMetricValue,
  formatRelativeTime,
  metricLabel,
  orderedMetricKeys,
} from '@/lib/metrics-format'
import { JENIS_LABELS, CREATION_METHOD_LABELS, libraryItemLabel, type CreationMethod } from '@/lib/photos'
import { businessDateToday } from '@/lib/day-window'
import { formatWibRecorded } from '@/lib/wib-time'
import { toAccountOptions } from '@/lib/account-options'
import { ACCOUNTS_API } from '@/lib/api-paths'
import { AttemptHistoryDialog } from './attempt-history-dialog'
import { CommerceInputDialog } from './commerce-input-dialog'
import { MetricsHistoryDialog } from './metrics-history-dialog'
import {
  NewUnggahanDialog,
  PLATFORM_LABELS,
  type AccountOption,
  type ContentOption,
  type MemberOption,
  type ProductOption,
  type UnggahanData,
} from './new-unggahan-dialog'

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
  if (!url) {
    return <span className="text-muted-foreground">—</span>
  }
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-center gap-1">
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="truncate text-sm hover:underline"
          title={url}
        >
          {url.replace(/^https?:\/\//, '')}
        </a>
        <Button variant="ghost" size="icon-sm" title="Salin link" onClick={() => copy(url)}>
          <Copy />
        </Button>
      </div>
      {at !== '' && <span className="text-xs text-muted-foreground">{formatWibRecorded(at)}</span>}
    </div>
  )
}

/** One metric's dedicated column cell: formatted value with its delta beneath. */
function MetricCell({ unggahan, metricKey }: { unggahan: UnggahanData; metricKey: string }) {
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
 * Display status derived from the row's own dates/state — never stored:
 * future upload date means scheduled, a queued measurement overrides, then
 * engagement presence separates live from awaiting-metrics.
 */
function unggahanStatus(u: UnggahanData): { label: string; variant: 'default' | 'secondary' | 'outline'; className?: string } {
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
export function UnggahanPanel() {
  const [rows, setRows] = useState<UnggahanData[] | null>(null)
  const [libraryItems, setLibraryItems] = useState<ContentOption[]>([])
  const [productOptions, setProductOptions] = useState<ProductOption[]>([])
  const [accounts, setAccounts] = useState<AccountOption[]>([])
  const [activeMembers, setActiveMembers] = useState<MemberOption[]>([])
  const [error, setError] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<UnggahanData | null>(null)
  const [pendingDelete, setPendingDelete] = useState<UnggahanData | null>(null)

  // Metrics dashboard state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [commerceTarget, setCommerceTarget] = useState<UnggahanData | null>(null)
  const [historyTarget, setHistoryTarget] = useState<UnggahanData | null>(null)
  const [attemptTarget, setAttemptTarget] = useState<UnggahanData | null>(null)
  const [bulkRefreshing, setBulkRefreshing] = useState(false)

  // Filters
  const [platformFilter, setPlatformFilter] = useState('all')
  const [range, setRange] = useState<DateRange | undefined>(undefined)
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc')

  const load = useCallback(async () => {
    try {
      const [uRes, iRes, aRes, pRes, tRes] = await Promise.all([
        fetch('/api/unggahan'),
        fetch('/api/contents'),
        // Registry Akun (ADR-0009) — archived rows are not publishable.
        fetch(ACCOUNTS_API),
        fetch('/api/products'),
        fetch('/api/team'),
      ])
      const uData = await uRes.json()
      const iData = await iRes.json()
      const aData = await aRes.json()
      const pData = await pRes.json()
      const tData = await tRes.json()
      setRows((uData.unggahan ?? []) as UnggahanData[])
      // Library picker options keyed by ID (labels can duplicate). The item's
      // featured product ids (ADR-0008) drive the Product field's cascade.
      setLibraryItems(
        ((iData.contents ?? []) as Array<{ id: string; judul?: string | null; contentCode?: string | null; products?: Array<{ productId?: string | null; brand?: string | null; productName?: string | null }>; jenis?: string }>).map(
          (p) => ({
            id: p.id,
            name: libraryItemLabel(p),
            type: p.jenis ?? '',
            contentCode: p.contentCode ?? null,
            productIds: (p.products ?? []).map((x) => x.productId).filter((id): id is string => !!id),
          }),
        ),
      )
      setProductOptions(
        (
          (pData.products ?? []) as Array<{
            id: string
            brand: string
            name: string
            effectiveShopeeLink?: string | null
            effectiveTiktokLink?: string | null
          }>
        ).map((p) => ({
          id: p.id,
          name: p.name,
          brand: p.brand,
          effectiveShopeeLink: p.effectiveShopeeLink ?? null,
          effectiveTiktokLink: p.effectiveTiktokLink ?? null,
        })),
      )
      // Registry rows speak `username`; the picker option stays `name`.
      setAccounts(toAccountOptions(aData.accounts ?? []))
      // Only active members can be picked as PIC; deactivated ones stay
      // resolvable in existing rows via the list API's picName enrichment.
      setActiveMembers(
        ((tData.members ?? []) as Array<{ id: string; name: string; type: string; status: string }>)
          .filter((m) => m.status === 'active')
          .map((m) => ({ id: m.id, name: m.name, type: m.type })),
      )
      setError(false)
    } catch {
      setError(true)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const filtered = useMemo(() => {
    if (!rows) return []
    return rows.filter((r) => {
      if (platformFilter !== 'all' && r.platform !== platformFilter) return false
      if (range?.from) {
        const day = r.uploadedAt.slice(0, 10)
        const from = format(range.from, 'yyyy-MM-dd')
        const to = range.to ? format(range.to, 'yyyy-MM-dd') : from
        if (day < from || day > to) return false
      }
      return true
    })
  }, [rows, platformFilter, range])

  // uploadedAt is yyyy-MM-dd so lexicographic compare sorts chronologically.
  const sorted = useMemo(() => {
    return [...filtered].sort((a, b) =>
      sortOrder === 'desc' ? b.uploadedAt.localeCompare(a.uploadedAt) : a.uploadedAt.localeCompare(b.uploadedAt),
    )
  }, [filtered, sortOrder])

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
  useEffect(() => {
    setSelectedIds(new Set())
  }, [platformFilter, range])

  const allVisibleSelected = filtered.length > 0 && filtered.every((u) => selectedIds.has(u.id))
  const toggleSelectAll = () => {
    setSelectedIds(allVisibleSelected ? new Set() : new Set(filtered.map((u) => u.id)))
  }
  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const refreshOne = async (id: string) => {
    try {
      const res = await fetch(`/api/unggahan/${id}/refresh`, { method: 'POST' })
      if (!res.ok) {
        toast.error('Gagal mengantrekan refresh')
        return
      }
      toast.success('Metrik diantrekan — Hermes akan mengukur segera')
      void load()
    } catch {
      toast.error('Gagal mengantrekan refresh')
    }
  }

  const refreshSelected = async () => {
    if (selectedIds.size === 0 || bulkRefreshing) return
    setBulkRefreshing(true)
    try {
      const res = await fetch('/api/unggahan/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: [...selectedIds] }),
      })
      if (!res.ok) {
        toast.error('Gagal mengantrekan refresh massal')
        return
      }
      toast.success(`${selectedIds.size} unggahan diantrekan untuk diukur`)
      setSelectedIds(new Set())
      void load()
    } catch {
      toast.error('Gagal mengantrekan refresh massal')
    } finally {
      setBulkRefreshing(false)
    }
  }

  const confirmDelete = async () => {
    const target = pendingDelete
    setPendingDelete(null)
    if (!target) return
    try {
      const res = await fetch(`/api/unggahan/${target.id}`, { method: 'DELETE' })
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

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Select value={platformFilter} onValueChange={setPlatformFilter}>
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
                numberOfMonths={2}
                autoFocus
              />
            </PopoverContent>
          </Popover>
          <Select value={sortOrder} onValueChange={(v) => setSortOrder(v as 'desc' | 'asc')}>
            <SelectTrigger className="w-[150px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="desc">Terbaru dulu</SelectItem>
              <SelectItem value="asc">Terlama dulu</SelectItem>
            </SelectContent>
          </Select>
          {(platformFilter !== 'all' || range?.from) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setPlatformFilter('all')
                setRange(undefined)
              }}
            >
              Reset filter
            </Button>
          )}
          <span className="text-sm text-muted-foreground">
            {filtered.length} unggahan
          </span>
        </div>
        <div className="flex items-center gap-2">
          {selectedIds.size > 0 && (
            <>
              <span className="text-sm text-muted-foreground">{selectedIds.size} dipilih</span>
              <Button size="sm" onClick={() => void refreshSelected()} disabled={bulkRefreshing}>
                <RefreshCw />
                Refresh metrik terpilih
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSelectedIds(new Set())}>
                Batal
              </Button>
            </>
          )}
          {/* Disabled on purpose: creating an Unggahan from this page is being
              moved to admin-only, but POST /api/unggahan is shared with Quick
              Report on /content (where editors must keep the right to create).
              Gating it here in the UI first avoids blocking that decision; the
              server-side split is tracked separately. */}
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex">
                <Button disabled>
                  <Plus />
                  New Upload
                </Button>
              </span>
            </TooltipTrigger>
            <TooltipContent>Sementara dinonaktifkan — catat lewat Quick Report di Content</TooltipContent>
          </Tooltip>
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
          Belum ada unggahan tercatat — catatkan lewat Quick Report di halaman Content.
        </p>
      )}
      {rows !== null && rows.length > 0 && filtered.length === 0 && (
        <p className="text-sm text-muted-foreground">Tidak ada unggahan yang cocok dengan filter.</p>
      )}

      {filtered.length > 0 && (
        <div className="overflow-x-auto rounded-lg border">
          <Table className="min-w-[2560px]">
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox
                    aria-label="Pilih semua yang tampil"
                    checked={allVisibleSelected}
                    onCheckedChange={toggleSelectAll}
                  />
                </TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Content</TableHead>
                <TableHead>Jenis</TableHead>
                <TableHead>Metode Creation</TableHead>
                <TableHead>Platform</TableHead>
                <TableHead>Metode Post</TableHead>
                <TableHead>Akun Sosmed</TableHead>
                <TableHead>Product</TableHead>
                <TableHead>PIC</TableHead>
                <TableHead>Link Posting</TableHead>
                <TableHead>Link Komentar</TableHead>
                <TableHead>Caption</TableHead>
                <TableHead>Komentar</TableHead>
                <TableHead>Musik</TableHead>
                {/* The table has its own "Komentar" column (the Komentar Sendiri
                    that went out), so the engagement metric keeps its own name
                    here. `metricLabel` stays untouched — the metrics dialog has
                    no such column and should keep reading "Komentar". */}
                {METRIC_COLUMNS.map((key) => (
                  <TableHead key={key} className="text-right whitespace-nowrap">
                    {key === 'comments' ? 'Komentar (metrik)' : metricLabel(key)}
                  </TableHead>
                ))}
                {extraMetricKeys.map((key) => (
                  <TableHead key={key} className="text-right whitespace-nowrap">
                    {key === 'comments' ? 'Komentar (metrik)' : metricLabel(key)}
                  </TableHead>
                ))}
                <TableHead>Update Terakhir</TableHead>
                <TableHead className="text-right">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sorted.map((u) => {
                const queued = u.refreshStatus === 'queued'
                return (
                  <TableRow key={u.id} data-selected={selectedIds.has(u.id) || undefined}>
                    <TableCell>
                      <Checkbox
                        aria-label={`Pilih ${u.itemName}`}
                        checked={selectedIds.has(u.id)}
                        onCheckedChange={() => toggleSelectOne(u.id)}
                      />
                    </TableCell>
                    <TableCell>
                      {(() => {
                        const status = unggahanStatus(u)
                        return (
                          <Badge variant={status.variant} className={status.className}>
                            {status.label}
                          </Badge>
                        )
                      })()}
                    </TableCell>
                    <TableCell className="max-w-56 font-medium">
                      {/* ID Content is the identity users see — falls back to
                          the legacy product label when the item has no code. */}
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
                        <p className="truncate text-xs font-normal text-muted-foreground">{u.notes}</p>
                      )}
                    </TableCell>
                    <TableCell>
                      {u.itemType ? (
                        <Badge variant="outline">{JENIS_LABELS[u.itemType] ?? u.itemType}</Badge>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {u.creationMethod ? (
                        <span className="text-sm">{CREATION_METHOD_LABELS[u.creationMethod as CreationMethod] ?? u.creationMethod}</span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary">{PLATFORM_LABELS[u.platform] ?? u.platform}</Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant={u.method === 'auto' ? 'default' : 'outline'}>
                        {u.method === 'auto' ? 'Auto' : 'Manual'}
                      </Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span>{u.accountName}</span>
                        {/* A staff attestation, never a platform fact — so it is
                            labelled as one. Absent (null) stays silent: an old
                            publication simply never had one. */}
                        {u.cartConfirmed === true && (
                          <Badge variant="outline" className="text-xs">
                            Cart ✓
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="max-w-44">
                      {u.products && u.products.length > 0 ? (
                        <span
                          className="block truncate text-sm"
                          title={u.products.map((p) => p.name).join(', ')}
                        >
                          {u.products.map((p) => p.name).join(', ')}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {u.picName ?? (
                        <Badge variant={u.handledBy === 'agent' ? 'default' : 'outline'}>
                          {u.handledBy === 'agent' ? 'Agent' : 'Human'}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="max-w-44">
                      <LinkedAtCell url={u.linkUpload} at={u.uploadedAt} copy={copyLink} />
                    </TableCell>
                    <TableCell className="max-w-44">
                      <LinkedAtCell url={u.linkComment?.url ?? null} at={u.linkComment?.at ?? ''} copy={copyLink} />
                    </TableCell>
                    <TableCell className="max-w-52">
                      {u.caption ? (
                        <span className="line-clamp-2 text-sm" title={u.caption}>
                          {u.caption}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="max-w-52">
                      {u.commentText ? (
                        <span className="line-clamp-2 text-sm" title={u.commentText}>
                          {u.commentText}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="max-w-36">
                      {u.music ? (
                        <span className="truncate block text-sm" title={u.music}>
                          {u.music}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    {METRIC_COLUMNS.map((key) => (
                      <TableCell key={key} className="text-right">
                        <MetricCell unggahan={u} metricKey={key} />
                      </TableCell>
                    ))}
                    {extraMetricKeys.map((key) => (
                      <TableCell key={key} className="text-right">
                        <MetricCell unggahan={u} metricKey={key} />
                      </TableCell>
                    ))}
                    <TableCell>
                      <div className="flex items-center gap-2 whitespace-nowrap">
                        <span className="text-sm text-muted-foreground">
                          {u.latestMeasuredAt ? formatRelativeTime(u.latestMeasuredAt) : '—'}
                        </span>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title="Refresh metrik via Hermes"
                          disabled={queued}
                          onClick={() => void refreshOne(u.id)}
                        >
                          <RefreshCw />
                        </Button>
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title={
                            u.failedAttempts && u.failedAttempts.length > 0
                              ? `${u.failedAttempts.length} percobaan otomatis gagal`
                              : 'Riwayat percobaan otomatis'
                          }
                          onClick={() => setAttemptTarget(u)}
                        >
                          <TriangleAlert />
                          {u.failedAttempts && u.failedAttempts.length > 0 && (
                            <span className="text-xs text-amber-600 dark:text-amber-400">
                              {u.failedAttempts.length}
                            </span>
                          )}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title="Riwayat metrik"
                          onClick={() => setHistoryTarget(u)}
                        >
                          <History />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title="Input angka penjualan"
                          onClick={() => setCommerceTarget(u)}
                        >
                          <DollarSign />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title="Edit"
                          onClick={() => {
                            setEditing(u)
                            setDialogOpen(true)
                          }}
                        >
                          <Pencil />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title="Hapus"
                          className="text-destructive hover:text-destructive"
                          onClick={() => setPendingDelete(u)}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <NewUnggahanDialog
        unggahan={editing}
        products={productOptions}
        contents={libraryItems}
        accounts={accounts}
        members={activeMembers}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onChanged={() => void load()}
      />

      <CommerceInputDialog
        unggahan={commerceTarget}
        open={commerceTarget !== null}
        onOpenChange={(open) => !open && setCommerceTarget(null)}
        onSaved={() => void load()}
      />

      <MetricsHistoryDialog
        unggahan={historyTarget}
        open={historyTarget !== null}
        onOpenChange={(open) => !open && setHistoryTarget(null)}
      />

      <AttemptHistoryDialog
        unggahan={attemptTarget}
        open={attemptTarget !== null}
        onOpenChange={(open) => !open && setAttemptTarget(null)}
      />

      <AlertDialog open={!!pendingDelete} onOpenChange={(open) => !open && setPendingDelete(null)}>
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
            <AlertDialogAction onClick={() => void confirmDelete()}>Hapus</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
