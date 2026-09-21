'use client'

import { useCallback, useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { Layout } from 'react-resizable-panels'
import { toast } from 'sonner'
import { useIsMobile } from '@/hooks/use-mobile'
import { AUTO_SCHEDULE_API } from '@/lib/api-paths'
import { needsAction } from '@/lib/queue-grouping'
import { cn } from '@/lib/utils'
import { AutoScheduleBacklogDialog } from './auto-schedule-backlog-dialog'
import { AutoScheduleContentCard } from './auto-schedule-content-card'
import { AutoScheduleDetail } from './auto-schedule-detail'
import { AutoScheduleManualDialog, type ManualTarget } from './auto-schedule-manual-dialog'
import { AutoScheduleDraftFields, AutoSchedulePlatformRows, type PublicationRowView } from './auto-schedule-publication'
import { AutoScheduleSummary } from './auto-schedule-summary'
import {
  type BacklogEntry,
  type QueueContentGroupView,
  type QueueRowView,
  type SaveOutcome,
  type SourceUpload,
} from './auto-schedule-types'
import type { CommentBlock } from '@/db/schema'
import type { PublicationView } from '@/lib/publication-draft'

/**
 * Antrean Auto Schedule — two panes (ADR-0024).
 *
 * Left: one card per Content. Right: a summary at rest, the Content's detail
 * once chosen. The queue fills itself (ADR-0023), so there is no "rebuild"
 * button — an empty queue means there is genuinely nothing to do.
 */

type FilterKey = 'action' | 'progress' | 'completed' | 'all'

/** Which groups the filter shows — one rule per key, no nested conditionals. */
const FILTER_MATCHES: Record<FilterKey, (rows: QueueRowView[]) => boolean> = {
  all: () => true,
  action: (rows) => rows.some((r) => needsAction(r.status)),
  progress: (rows) => rows.some((r) => r.status === 'progress'),
  completed: (rows) => rows.some((r) => r.status === 'completed'),
}

function matchesFilter(rows: QueueRowView[], key: FilterKey): boolean {
  return FILTER_MATCHES[key](rows)
}

const FILTER_LABELS: Record<FilterKey, string> = {
  action: 'Perlu Tindakan',
  progress: 'Dikirim',
  completed: 'Selesai',
  all: 'Semua',
}

/** The pane shell: border and a large radius, matching the gallery cards. */
/**
 * The pane shell: border and a large radius, matching the gallery cards.
 *
 * No overflow here on purpose — each pane decides which part of itself scrolls
 * (the list scrolls under a pinned filter; the detail scrolls as a whole).
 * Scrolling the pane would fight that and give two scrollbars.
 */
const PANE = 'h-full overflow-hidden rounded-[20px] border p-3'

/**
 * Remembered pane sizes.
 *
 * A resizable pane that forgets its size on every visit reads as broken. The
 * library no longer persists this itself, so it is stored here — wrapped in
 * try/catch because storage throws in private windows and some embed contexts.
 */
const LAYOUT_KEY = 'auto-schedule-layout'

/**
 * Panel ids key the layout — in the group and in storage — so they are named
 * once. A layout saved under an unknown id is silently ignored.
 *
 * Sizes come from `defaultLayout` alone. Measured on react-resizable-panels v4:
 * `defaultSize` was ignored, and `minSize` did not act as a bound — it pinned
 * the panel AT that size (minSize="25%" gave a 25% pane that could not be
 * dragged). Do not add them back without re-measuring in the browser.
 */
const LIST_PANE = 'pane-list'
const DETAIL_PANE = 'pane-detail'
const DEFAULT_LAYOUT: Layout = { [LIST_PANE]: 40, [DETAIL_PANE]: 60 }

function savedLayout(): Layout | null {
  try {
    const raw = localStorage.getItem(LAYOUT_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Layout
    return null
  } catch {
    return null
  }
}

function persistLayout(next: Layout): void {
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(next))
  } catch {
    // Persistence is a convenience, never a requirement.
  }
}

export function AutoSchedulePanel() {
  const [groups, setGroups] = useState<QueueContentGroupView[] | null>(null)
  const [backlog, setBacklog] = useState<BacklogEntry[]>([])
  const [error, setError] = useState(false)
  const [engineConfigured, setEngineConfigured] = useState(true)
  const [busy, setBusy] = useState(false)
  const [filter, setFilter] = useState<FilterKey>('action')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [manualTarget, setManualTarget] = useState<ManualTarget | null>(null)
  const [publications, setPublications] = useState<Record<string, PublicationView>>({})
  const [rowViews, setRowViews] = useState<PublicationRowView[]>([])
  /** TikTok source publication per contentId — it has no queue row of its own. */
  const [sourceUploads, setSourceUploads] = useState<Record<string, SourceUpload>>({})
  const [canEdit, setCanEdit] = useState(false)
  const [backlogTarget, setBacklogTarget] = useState<BacklogEntry | null>(null)
  // Lazy initializer rather than an effect: the pane group only renders after
  // the client fetch resolves, so this never runs on the server — where
  // `localStorage` does not exist — and never causes a second render pass.
  const [layout] = useState<Layout | null>(() =>
    typeof window === 'undefined' ? null : savedLayout(),
  )

  const load = useCallback(async () => {
    try {
      const res = await fetch(AUTO_SCHEDULE_API)
      if (!res.ok) throw new Error('gagal')
      const data = (await res.json()) as {
        contents?: QueueContentGroupView[]
        backlog?: BacklogEntry[]
        engineConfigured?: boolean
        publications?: Record<string, PublicationView>
        rows?: PublicationRowView[]
        sourceUploads?: Record<string, SourceUpload>
        canEdit?: boolean
      }
      setGroups(data.contents ?? [])
      setBacklog(data.backlog ?? [])
      setEngineConfigured(data.engineConfigured ?? true)
      setPublications(data.publications ?? {})
      setRowViews(data.rows ?? [])
      setSourceUploads(data.sourceUploads ?? {})
      setCanEdit(data.canEdit ?? false)
      setError(false)
    } catch {
      setError(true)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const allRows: QueueRowView[] = (groups ?? []).flatMap((g) => g.rows)

  const visible = (groups ?? []).filter((group) => matchesFilter(group.rows, filter))

  const selected = visible.find((g) => g.contentId === selectedId) ?? null

  // Below 768px there is no room for both panes side by side, so they stack —
  // the library does not switch direction on its own (ADR-0024).
  const stacked = useIsMobile()

  const sync = async () => {
    setBusy(true)
    try {
      const res = await fetch(`${AUTO_SCHEDULE_API}/approve`, { method: 'PATCH' })
      if (!res.ok) throw new Error('gagal')
      await load()
    } catch {
      toast.error('Gagal memeriksa status')
    } finally {
      setBusy(false)
    }
  }

  /**
   * Save the shared caption and comment for the chosen Content.
   *
   * The revision is sent so a stale editor is refused instead of silently
   * overwriting someone else's edit — a 409 here means "refetch, then decide".
   *
   * The outcome is reported rather than swallowed, because the three cases are
   * answered differently on screen: only `saved` may claim "Tersimpan", and only
   * `conflict` asks the operator whether to overwrite. A plain boolean could not
   * tell a rejected revision from a broken request.
   */
  const saveDraft = async (input: {
    contentId: string
    caption: string
    commentText: string
    commentBlocks: CommentBlock[]
    expectedRevision: number
  }): Promise<SaveOutcome> => {
    setBusy(true)
    try {
      const res = await fetch(`${AUTO_SCHEDULE_API}/publications/${input.contentId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          caption: input.caption,
          commentText: input.commentText,
          commentBlocks: input.commentBlocks,
          expectedRevision: input.expectedRevision,
        }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null
        const message = data?.error ?? ''
        // 409 covers two different situations and they must not be answered the
        // same way. A LOCK cannot be overwritten by anyone — offering "Simpan &
        // timpa" would promise something the server will refuse forever. A
        // stale REVISION can be overwritten, but only as a deliberate choice.
        if (res.status === 409 && /terkunci/i.test(message)) {
          toast.error(message)
          await load()
          return 'failed'
        }
        if (res.status === 409) {
          // Someone else saved first. No toast: the editor raises a standing
          // notice instead, so the message cannot scroll away while the operator
          // decides. The refetch is still needed: it brings the revision that
          // won, without which a deliberate overwrite could never succeed.
          await load()
          return 'conflict'
        }
        toast.error(message || 'Gagal menyimpan materi')
        return 'failed'
      }
      const saved = (await res.json()) as PublicationView
      setPublications((current) => ({ ...current, [input.contentId]: saved }))
      toast.success('Materi tersimpan')
      return 'saved'
    } catch {
      toast.error('Gagal menyimpan materi')
      return 'failed'
    } finally {
      setBusy(false)
    }
  }

  const autoPost = async (rowId: string) => {
    const row = rowViews.find((r) => r.id === rowId)
    setBusy(true)
    try {
      const res = await fetch(`${AUTO_SCHEDULE_API}/auto-post`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ queueId: rowId }),
      })
      const data = (await res.json().catch(() => null)) as { error?: string } | null
      if (!res.ok) {
        // Only the main post can be dispatched: the provider has no comment
        // endpoint, so the message may say the comment stays manual.
        toast.error(data?.error ?? 'Gagal mengirim postingan')
        return
      }
      toast.success(row?.auto.supportedStages === 'main' ? 'Postingan utama dikirim' : 'Postingan dikirim')
      await load()
    } catch {
      toast.error('Gagal mengirim postingan')
    } finally {
      setBusy(false)
    }
  }

  if (error) {
    return <p className="text-sm text-destructive">Gagal memuat antrean Auto Schedule.</p>
  }

  if (groups === null) {
    return <p className="text-sm text-muted-foreground">Memuat antrean...</p>
  }

  // The dashboard container (app/(app)/layout.tsx) is flex-col WITHOUT flex-1,
  // so h-full here would collapse to content height. Measured against `main`
  // in the browser instead: 100dvh minus header (48px) and the container's own
  // 24px padding top and bottom. Verified — all four sides come out at 24px.
  // Re-measure rather than guess if the dashboard chrome ever changes.
  return (
    <div className="flex h-[calc(100dvh-7rem)] flex-col gap-3">
      {!engineConfigured && (
        <p className="text-sm text-muted-foreground">
          Mesin posting belum dikonfigurasi (POSTNIFY_API_KEY). Antrean tetap bisa dilihat,
          tetapi belum bisa dikirim.
        </p>
      )}

      <ResizablePanelGroup
        orientation={stacked ? 'vertical' : 'horizontal'}
        id="auto-schedule-panes"
        defaultLayout={layout ?? DEFAULT_LAYOUT}
        onLayoutChanged={(next) => persistLayout(next)}
        className="min-h-0 flex-1"
      >
        {/* Stacked, the list hides once a Content is open so the detail gets the
            full height instead of an unreadable slice. `hidden` alone is not
            enough: the library sets inline flex sizing that outranks a class. */}
        <ResizablePanel
          id={LIST_PANE}
          defaultSize="40%"
          style={stacked && selected !== null ? { display: 'none' } : undefined}
        >
          <div className={`${PANE} flex flex-col`}>
            {/* Filter and sync live inside the list pane: they act on the list,
                and keeping them out of the page header is what lets the panes
                start at the top edge. */}
            <div className="flex flex-wrap items-center gap-2 pb-3">
              <ToggleGroup
                type="single"
                value={filter}
                onValueChange={(v) => v && setFilter(v as FilterKey)}
              >
                {(Object.keys(FILTER_LABELS) as FilterKey[]).map((key) => (
                  <ToggleGroupItem key={key} value={key}>
                    {FILTER_LABELS[key]}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void sync()}
                disabled={busy || !engineConfigured}
              >
                <RefreshCw />
                Periksa Status
              </Button>
            </div>

            {visible.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                {filter === 'action' ? 'Tidak ada yang perlu ditindaklanjuti.' : 'Tidak ada antrean.'}
              </p>
            ) : (
              // `gap-4` (16px) between cards, matched to the Workspace list so
              // the two left panes breathe the same amount.
              <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
                {visible.map((group) => (
                  <AutoScheduleContentCard
                    key={group.contentId}
                    group={group}
                    selected={group.contentId === selectedId}
                    onSelect={() => setSelectedId(group.contentId)}
                  />
                ))}
              </div>
            )}
          </div>
        </ResizablePanel>

        {/* The handle is 1px wide, so the 12px gap between the panes comes from
            padding on it — widening the handle itself would make a fat divider. */}
        <ResizableHandle withHandle className={cn('px-1.5 bg-transparent', stacked && 'hidden')} />

        <ResizablePanel id={DETAIL_PANE} defaultSize="60%">
          <div className={`${PANE} overflow-y-auto`}>
            {selected ? (
              // The draft editors and the platform rows ride along with the
              // detail, so BOTH sit in the column beside the media rather than
              // under it (moved 2026-09-16). They are wrapped in ONE element on
              // purpose: `AutoScheduleDetail` places its children as grid items
              // in `grid-cols-[340px_minmax(0,1fr)]`, so passing them as two
              // children would put the platform rows in a cell of their own —
              // a third column that does not exist, wrapping under the media.
              <AutoScheduleDetail group={selected}>
                <div className="flex min-w-0 flex-col gap-4">
                  <AutoScheduleDraftFields
                    contentId={selected.contentId}
                    publication={publications[selected.contentId] ?? null}
                    canEdit={canEdit}
                    onSaveDraft={(input) =>
                      saveDraft({ ...input, contentId: selected.contentId })
                    }
                    onUnlocked={() => load()}
                  />

                  {/* No Separator between the two, by request. It was needed when
                      the platform rows were a full-width band under both columns;
                      now that they sit directly under the editors in the SAME
                      column, it read as a stray line rather than a divider. The
                      gap alone separates them. */}
                  <AutoSchedulePlatformRows
                    rows={rowViews.filter((r) => selected.rows.some((s) => s.id === r.id))}
                    sourceUpload={sourceUploads[selected.contentId]}
                    publishedUploads={selected.publishedUploads}
                    busy={busy}
                    canEdit={canEdit}
                    onAutoPost={(rowId) => void autoPost(rowId)}
                    onManual={(rowId, kind) => {
                      const row = selected.rows.find((r) => r.id === rowId)
                      const view = rowViews.find((r) => r.id === rowId)
                      const stage = view?.stages.find((s) => s.kind === kind)
                      setManualTarget({
                        rowId,
                        platform: row?.platform ?? '',
                        kind,
                        resultUrl: stage?.resultUrl ?? null,
                        resultAt: stage?.resultAt ?? null,
                      })
                    }}
                  />
                </div>
              </AutoScheduleDetail>
            ) : (
              <AutoScheduleSummary
                rows={allRows}
                backlog={backlog}
                onFillBacklog={setBacklogTarget}
              />
            )}
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>

      <AutoScheduleManualDialog
        target={manualTarget}
        onClose={() => setManualTarget(null)}
        onSaved={() => {
          setManualTarget(null)
          void load()
        }}
      />

      <AutoScheduleBacklogDialog
        entry={backlogTarget}
        onClose={() => setBacklogTarget(null)}
        onSaved={() => {
          setBacklogTarget(null)
          void load()
        }}
      />
    </div>
  )
}
