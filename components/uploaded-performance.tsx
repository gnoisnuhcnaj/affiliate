'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, ExternalLink } from 'lucide-react'
import { PlatformLogoMark } from '@/components/accounts-shared-ui'
import { Badge } from '@/components/reui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { UPLOADED_API } from '@/lib/api-paths'
import { PLATFORM_CHIP_ORDER } from '@/lib/auto-schedule'
import { formatMetricValue, metricLabel } from '@/lib/metrics-format'
import {
  CHECKPOINT_DAYS,
  judgePost,
  median,
  uploadedAtMs,
  type CheckpointDay,
  type Judgement,
  type MeasuredPost,
} from '@/lib/performance'
import { SETTINGS_BLOCK, SETTINGS_CARD, SETTINGS_ROW } from '@/lib/settings-list-styles'
import { cn } from '@/lib/utils'
import { formatWibRecorded } from '@/lib/wib-time'
import { PLATFORM_LABELS, type UploadedData } from './uploaded-form-dialog'

const METRICS = ['views', 'likes', 'comments', 'shares', 'saves', 'klikEtalase', 'sales', 'revenue'] as const
const PAGE_SIZE = 50

type Order = 'newest' | 'oldest' | 'best'
type Age = 'latest' | CheckpointDay

interface PerformanceCell {
  row: UploadedData
  value: number | null
  judgement: Judgement | null
}

interface ContentPerformance {
  itemId: string
  code: string
  product: string | null
  uploadedAt: string
  cells: Map<string, PerformanceCell>
}

/** One row per Content, one cell per platform it went out on. */
export function buildContentPerformance(
  rows: readonly UploadedData[],
  posts: readonly MeasuredPost[],
  metric: string,
  age: Age,
): ContentPerformance[] {
  const postById = new Map(posts.map((post) => [post.id, post]))
  const contents = new Map<string, ContentPerformance>()
  for (const row of rows) {
    const post = postById.get(row.id)
    const value =
      age === 'latest' ? (row.latestMetrics?.[metric] ?? null) : (post?.checkpoints[age]?.[metric] ?? null)
    const content = contents.get(row.itemId) ?? {
      itemId: row.itemId,
      code: row.contentCode ?? row.itemName,
      product: row.products?.[0]?.name ?? null,
      uploadedAt: row.uploadedAt,
      cells: new Map<string, PerformanceCell>(),
    }
    if (row.uploadedAt > content.uploadedAt) content.uploadedAt = row.uploadedAt
    content.cells.set(row.platform, {
      row,
      value,
      judgement: post && value !== null ? judgePost(post, posts, metric, age === 'latest' ? undefined : age) : null,
    })
    contents.set(row.itemId, content)
  }
  return [...contents.values()]
}

/** Best result of a Content on any platform; one that cannot be judged yet goes last. */
function bestRatio(content: ContentPerformance): number {
  return Math.max(-1, ...[...content.cells.values()].map((cell) => cell.judgement?.ratio ?? -1))
}

function sortContents(contents: ContentPerformance[], order: Order): ContentPerformance[] {
  return [...contents].sort((a, b) => {
    if (order === 'best') return bestRatio(b) - bestRatio(a) || b.uploadedAt.localeCompare(a.uploadedAt)
    return order === 'newest' ? b.uploadedAt.localeCompare(a.uploadedAt) : a.uploadedAt.localeCompare(b.uploadedAt)
  })
}

const VERDICT_TEXT = { above: 'di atas biasanya', usual: 'seperti biasanya', below: 'di bawah biasanya' } as const

function VerdictBadge({ judgement }: { judgement: Judgement }) {
  const { verdict, ratio } = judgement
  // Only what stands out gets a mark; a page full of "usual" would hide it.
  if (verdict === 'usual') return null
  const Icon = verdict === 'above' ? ArrowUp : ArrowDown
  return (
    <Badge
      variant={verdict === 'above' ? 'success-light' : 'warning-light'}
      size="sm"
      radius="full"
      className="tabular-nums"
    >
      <Icon aria-hidden="true" />
      {ratio.toLocaleString('id-ID', { maximumFractionDigits: 1 })}×
    </Badge>
  )
}

/** Why there is no verdict yet, in the words of someone who wants one. */
function explainCell(cell: PerformanceCell, metric: string, age: Age, now: number): string {
  if (cell.judgement) {
    const { usual, day, peers, verdict } = cell.judgement
    return `${VERDICT_TEXT[verdict]}: akun ini biasanya ${formatMetricValue(metric, usual)} ${metricLabel(metric).toLowerCase()} di hari ke-${day} (dari ${peers} postingan)`
  }
  if (cell.value !== null) return 'belum cukup postingan dari akun ini di umur yang sama untuk dibandingkan'
  if (age !== 'latest' && now - uploadedAtMs(cell.row.uploadedAt) < age * 24 * 60 * 60_000) {
    return `belum berumur ${age} hari`
  }
  return 'belum ada angka'
}

function CellButton({
  cell,
  metric,
  age,
  now,
  onOpen,
}: {
  cell: PerformanceCell
  metric: string
  age: Age
  now: number
  onOpen: (row: UploadedData) => void
}) {
  const explanation = explainCell(cell, metric, age, now)
  const platform = PLATFORM_LABELS[cell.row.platform] ?? cell.row.platform
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-mr-2 h-8 gap-2 px-2 font-normal"
          aria-label={`${platform}: ${cell.value === null ? '' : `${formatMetricValue(metric, cell.value)}, `}${explanation}. Buka riwayat`}
          onClick={() => onOpen(cell.row)}
        >
          {cell.judgement && <VerdictBadge judgement={cell.judgement} />}
          <span className={cn('tabular-nums', cell.value === null && 'text-muted-foreground')}>
            {cell.value === null ? 'Belum ada' : formatMetricValue(metric, cell.value)}
          </span>
        </Button>
      </TooltipTrigger>
      <TooltipContent className="max-w-64">{explanation[0].toUpperCase() + explanation.slice(1)}</TooltipContent>
    </Tooltip>
  )
}

function PlatformCard({
  platform,
  cells,
  metric,
}: {
  platform: string
  cells: readonly PerformanceCell[]
  metric: string
}) {
  const values = cells.flatMap((cell) => (cell.value === null ? [] : [cell.value]))
  const typical = median(values)
  const above = cells.filter((cell) => cell.judgement?.verdict === 'above').length
  return (
    <div className={cn(SETTINGS_BLOCK, 'flex min-w-0 flex-col gap-3')}>
      <div className="flex items-center gap-2.5">
        <PlatformLogoMark platform={platform} size="sm" className="rounded-full" />
        <span className="truncate text-sm font-medium">{PLATFORM_LABELS[platform] ?? platform}</span>
      </div>
      <div className="flex flex-col gap-0.5">
        <span className="text-2xl font-semibold tracking-tight tabular-nums">
          {values.length === 0 ? '—' : formatMetricValue(metric, values.reduce((sum, value) => sum + value, 0))}
        </span>
        <span className="text-xs leading-4 text-muted-foreground">
          {values.length} dari {cells.length} postingan terukur
        </span>
      </div>
      <p className="mt-auto text-xs leading-4 text-muted-foreground">
        {typical === null
          ? 'Belum ada angka'
          : `Biasanya ${formatMetricValue(metric, typical)} per postingan`}
        {above > 0 && (
          <span className="block text-success-foreground dark:text-success">{above} di atas biasanya</span>
        )}
      </p>
    </div>
  )
}

/** How every Content did on every platform, judged against the same account at the same age. */
export function UploadedPerformance({
  rows,
  onOpenHistory,
}: {
  /** Already filtered by the page's own controls. */
  rows: readonly UploadedData[]
  onOpenHistory: (row: UploadedData) => void
}) {
  const [posts, setPosts] = useState<MeasuredPost[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [metric, setMetric] = useState<string>('views')
  const [age, setAge] = useState<Age>('latest')
  const [order, setOrder] = useState<Order>('newest')
  const [visible, setVisible] = useState(PAGE_SIZE)
  const [now] = useState(() => Date.now())

  const load = useCallback(async () => {
    setFailed(false)
    try {
      const response = await fetch(`${UPLOADED_API}/performance/checkpoints`, { cache: 'no-store' })
      const payload = (await response.json().catch(() => null)) as { posts?: MeasuredPost[] } | null
      if (!response.ok || !Array.isArray(payload?.posts)) throw new Error()
      setPosts(payload.posts)
    } catch {
      setFailed(true)
    }
  }, [])
  useEffect(() => {
    const timer = setTimeout(() => void load(), 0)
    return () => clearTimeout(timer)
  }, [load])

  const contents = useMemo(
    () => sortContents(buildContentPerformance(rows, posts ?? [], metric, age), order),
    [rows, posts, metric, age, order],
  )
  const platforms = useMemo(
    () => PLATFORM_CHIP_ORDER.filter((platform) => rows.some((row) => row.platform === platform)),
    [rows],
  )
  // Numbers nobody measured yet would only be columns of dashes.
  const metrics = METRICS.filter(
    (key) => key === 'views' || rows.some((row) => row.latestMetrics?.[key] !== undefined),
  )

  if (failed) {
    return (
      <div className="flex flex-wrap items-center gap-3 text-sm text-destructive">
        Performa belum bisa dimuat.
        <Button size="sm" variant="outline" onClick={() => void load()}>
          Coba lagi
        </Button>
      </div>
    )
  }
  if (posts === null) return <Skeleton className="h-64 w-full rounded-[1.625rem]" />

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={metric} onValueChange={setMetric}>
          <SelectTrigger className="w-[140px]" aria-label="Angka yang dilihat">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {metrics.map((key) => (
              <SelectItem key={key} value={key}>
                {metricLabel(key)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={String(age)}
          onValueChange={(value) => setAge(value === 'latest' ? 'latest' : (Number(value) as CheckpointDay))}
        >
          <SelectTrigger className="w-[150px]" aria-label="Umur postingan">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="latest">Angka terbaru</SelectItem>
            {CHECKPOINT_DAYS.map((day) => (
              <SelectItem key={day} value={String(day)}>
                Di hari ke-{day}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={order} onValueChange={(value) => setOrder(value as Order)}>
          <SelectTrigger className="w-[150px]" aria-label="Urutan">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="newest">Terbaru dulu</SelectItem>
            <SelectItem value="oldest">Terlama dulu</SelectItem>
            <SelectItem value="best">Terbaik dulu</SelectItem>
          </SelectContent>
        </Select>
        <p className="text-sm text-muted-foreground">
          Tanda ↑ ↓ dibandingkan dengan postingan lain dari akun yang sama di umur yang sama.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {platforms.map((platform) => (
          <PlatformCard
            key={platform}
            platform={platform}
            cells={contents.flatMap((content) => content.cells.get(platform) ?? [])}
            metric={metric}
          />
        ))}
      </div>

      <Card className="hidden overflow-hidden p-0 md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="px-4">Content</TableHead>
              {platforms.map((platform) => (
                <TableHead key={platform} className="px-4 text-right">
                  {PLATFORM_LABELS[platform]}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {contents.slice(0, visible).map((content) => (
              <TableRow key={content.itemId}>
                <TableCell className="px-4">
                  <ContentName content={content} />
                </TableCell>
                {platforms.map((platform) => {
                  const cell = content.cells.get(platform)
                  return (
                    <TableCell key={platform} className="px-4 text-right">
                      {cell ? (
                        <CellButton cell={cell} metric={metric} age={age} now={now} onOpen={onOpenHistory} />
                      ) : (
                        <span className="text-muted-foreground" aria-label="Tidak diunggah">
                          —
                        </span>
                      )}
                    </TableCell>
                  )
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <ul className="flex flex-col gap-3 md:hidden">
        {contents.slice(0, visible).map((content) => (
          <li key={content.itemId} className={cn(SETTINGS_CARD, 'flex flex-col')}>
            <div className={cn(SETTINGS_ROW, 'flex py-2.5')}>
              <ContentName content={content} />
            </div>
            {platforms.flatMap((platform) => {
              const cell = content.cells.get(platform)
              return cell ? [{ platform, cell }] : []
            }).map(({ platform, cell }) => (
              <div key={platform} className={cn(SETTINGS_ROW, 'flex')}>
                <PlatformLogoMark platform={platform} size="sm" className="rounded-full" />
                <span>{PLATFORM_LABELS[platform]}</span>
                <span className="ml-auto">
                  <CellButton cell={cell} metric={metric} age={age} now={now} onOpen={onOpenHistory} />
                </span>
              </div>
            ))}
          </li>
        ))}
      </ul>

      {contents.length > visible && (
        <Button variant="outline" className="self-center" onClick={() => setVisible((count) => count + PAGE_SIZE)}>
          Tampilkan {Math.min(PAGE_SIZE, contents.length - visible)} lagi
        </Button>
      )}
    </div>
  )
}

function ContentName({ content }: { content: ContentPerformance }) {
  return (
    <div className="flex min-w-0 flex-col">
      <a
        href={`/content?item=${content.itemId}`}
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center gap-1.5 font-mono text-sm font-medium hover:underline"
      >
        {content.code}
        <ExternalLink className="size-3 text-muted-foreground" aria-hidden="true" />
      </a>
      <span className="truncate text-xs leading-4 text-muted-foreground">
        {[content.product, formatWibRecorded(content.uploadedAt)].filter(Boolean).join(' · ')}
      </span>
    </div>
  )
}
