'use client'

import { useEffect, useMemo, useState } from 'react'
import { ChevronRight, CircleAlert, CircleCheck, ExternalLink } from 'lucide-react'
import { PlatformLogoMark } from '@/components/accounts-shared-ui'
import { Button } from '@/components/ui/button'
import { hasWrittenText } from '@/lib/comment-blocks'
import { formatDeltaValue, formatMetricValue, formatRelativeTime, metricLabel, orderedMetricKeys } from '@/lib/metrics-format'
import {
  SETTINGS_CARD,
  SETTINGS_HEADING,
  SETTINGS_HINT,
  SETTINGS_ROW,
} from '@/lib/settings-list-styles'
import { cn } from '@/lib/utils'
import { formatWib, formatWibRecorded } from '@/lib/wib-time'
import {
  buildOverviewPlatforms,
  buildOverviewTodos,
  platformName,
  sumPerformance,
  type OverviewPlatform,
  type OverviewState,
  type OverviewTab,
  type PlatformPerformance,
} from '@/lib/workspace-overview'
import type { WorkspaceRow } from '@/lib/workspace-rows'
import type { PublicationRowView } from './auto-schedule-publication'
import type { PublicationDetailView, SourceUpload } from './auto-schedule-types'

const STATE_LABELS: Record<OverviewState, string> = {
  posted: 'Tayang',
  scheduled: 'Terjadwal',
  working: 'Diproses',
  check: 'Perlu dicek',
  failed: 'Gagal',
  missed: 'Terlewat',
  'cross-post': 'Ikut Instagram',
  waiting: 'Belum dijadwalkan',
  'no-account': 'Belum ada akun',
}

const STATE_TONES: Partial<Record<OverviewState, string>> = {
  posted: 'text-success-foreground dark:text-success',
  scheduled: 'text-info-foreground dark:text-info',
  working: 'text-info-foreground dark:text-info',
  check: 'text-destructive',
  failed: 'text-destructive',
  missed: 'text-destructive',
}

const ROW = cn(SETTINGS_ROW, 'flex h-auto w-full justify-start rounded-none py-3 text-left font-normal whitespace-normal')

/** Null = the member may not read metrics, or they could not be loaded. */
function useContentPerformance(contentId: string, enabled: boolean): PlatformPerformance[] | null {
  const [items, setItems] = useState<PlatformPerformance[] | null>(null)
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    fetch(`/api/uploaded/performance?contentId=${encodeURIComponent(contentId)}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then((res) => (res.ok ? (res.json() as Promise<{ platforms?: PlatformPerformance[] }>) : null))
      .then((data) => {
        if (!controller.signal.aborted) setItems(data?.platforms ?? null)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [contentId, enabled])
  return items
}

function PlatformRow({
  item,
  accountChosen,
  views,
  onOpen,
}: {
  item: OverviewPlatform
  accountChosen: boolean
  views: number | undefined
  onOpen: () => void
}) {
  const time = item.state === 'scheduled'
    ? formatWib(item.at)
    : item.at ? formatWibRecorded(item.at) : null
  const label = item.state === 'no-account' && !accountChosen ? 'Pilih akun dulu' : STATE_LABELS[item.state]
  const body = (
    <>
      <PlatformLogoMark platform={item.platform} size="md" className="rounded-full" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">{platformName(item.platform)}</span>
        {(time || views !== undefined) && (
          <span className="flex flex-wrap gap-x-2.5 text-[13px] leading-snug text-muted-foreground">
            {time && <span>{time}</span>}
            {views !== undefined && <span>{formatMetricValue('views', views)} views</span>}
          </span>
        )}
      </span>
      <span className={cn('shrink-0 text-sm text-muted-foreground', STATE_TONES[item.state])}>{label}</span>
    </>
  )
  if (item.url) {
    return (
      <Button asChild variant="ghost" className={ROW}>
        <a href={item.url} target="_blank" rel="noopener noreferrer">
          {body}
          <ExternalLink className="size-4 text-muted-foreground" aria-hidden="true" />
          <span className="sr-only">Buka postingan</span>
        </a>
      </Button>
    )
  }
  return (
    <Button type="button" variant="ghost" className={ROW} onClick={onOpen}>
      {body}
      <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
    </Button>
  )
}

/** Where one Content stands: what is owed, each platform, and the numbers. */
export function WorkspaceOverview({
  row,
  rowViews,
  sourceUpload,
  publication,
  onOpenTab,
}: {
  row: WorkspaceRow
  rowViews: PublicationRowView[]
  sourceUpload?: SourceUpload
  publication: PublicationDetailView | null
  onOpenTab: (tab: OverviewTab) => void
}) {
  const platforms = useMemo(() => buildOverviewPlatforms(row.chips, rowViews), [row.chips, rowViews])
  const todos = useMemo(
    () =>
      buildOverviewTodos({
        row,
        platforms,
        draft: publication && {
          captionReady: publication.caption.trim() !== '',
          commentReady: hasWrittenText(publication.commentBlocks),
          missingLinks: (publication.links ?? []).filter((link) => link.missing).map((link) => link.productName),
        },
        tiktokCart: sourceUpload ?? null,
      }),
    [row, platforms, publication, sourceUpload],
  )
  const postedCount = platforms.filter((item) => item.state === 'posted').length
  const performance = useContentPerformance(row.contentId, postedCount > 0)
  const total = useMemo(() => sumPerformance(performance ?? []), [performance])
  const metricKeys = orderedMetricKeys(total.metrics)
  const viewsOf = (platform: string) => performance?.find((item) => item.platform === platform)?.metrics.views

  return (
    <div className="flex min-w-0 flex-col gap-6 pb-2">
      <section className="flex flex-col gap-2" aria-labelledby="overview-todo">
        <h3 id="overview-todo" className={SETTINGS_HEADING}>Perlu dikerjakan</h3>
        <div className={cn(SETTINGS_CARD, 'flex flex-col')}>
          {todos.length === 0 ? (
            <p className="flex items-center gap-3 px-5 py-4 text-base sm:text-[15px]">
              <CircleCheck className="size-5 shrink-0 text-success-foreground dark:text-success" aria-hidden="true" />
              {platforms.some((item) => item.state === 'scheduled' || item.state === 'working')
                ? 'Tidak ada, tinggal menunggu tayang'
                : 'Semua sudah beres'}
            </p>
          ) : (
            todos.map((todo) => (
              <Button key={todo.key} type="button" variant="ghost" className={ROW} onClick={() => onOpenTab(todo.tab)}>
                {todo.tone === 'problem' && <CircleAlert className="size-5 shrink-0 text-destructive" aria-hidden="true" />}
                <span className="min-w-0 flex-1">{todo.text}</span>
                <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
              </Button>
            ))
          )}
        </div>
      </section>

      <section className="flex flex-col gap-2" aria-labelledby="overview-platform">
        <div className="flex items-baseline justify-between gap-3">
          <h3 id="overview-platform" className={SETTINGS_HEADING}>Platform</h3>
          <span className={SETTINGS_HINT}>{postedCount} dari {platforms.length} tayang</span>
        </div>
        <div className={cn(SETTINGS_CARD, 'flex flex-col')}>
          {platforms.map((item) => (
            <PlatformRow
              key={item.platform}
              item={item}
              accountChosen={row.accountUsername !== null}
              views={viewsOf(item.platform)}
              onOpen={() => onOpenTab('auto-schedule')}
            />
          ))}
        </div>
      </section>

      {performance && (
        <section className="flex flex-col gap-2" aria-labelledby="overview-performance">
          <h3 id="overview-performance" className={SETTINGS_HEADING}>Performa</h3>
          {metricKeys.length === 0 ? (
            <p className={SETTINGS_HINT}>Belum ada angka. Metrik diukur dari halaman Uploaded.</p>
          ) : (
            <>
              <dl className={cn(SETTINGS_CARD, 'flex flex-col')}>
                {metricKeys.map((key) => (
                  <div key={key} className={cn(SETTINGS_ROW, 'flex')}>
                    <dt>{metricLabel(key)}</dt>
                    <dd className="ml-auto flex items-baseline gap-2">
                      {!!total.delta[key] && (
                        <span className={cn('text-[13px]', total.delta[key] > 0 ? 'text-success-foreground dark:text-success' : 'text-destructive')}>
                          {total.delta[key] > 0 ? '+' : '−'}{formatDeltaValue(total.delta[key])}
                        </span>
                      )}
                      {formatMetricValue(key, total.metrics[key])}
                    </dd>
                  </div>
                ))}
              </dl>
              {total.measuredAt && (
                <p className={SETTINGS_HINT}>
                  Total dari {performance.length} platform, diukur {formatRelativeTime(total.measuredAt)}.
                </p>
              )}
            </>
          )}
        </section>
      )}
    </div>
  )
}
