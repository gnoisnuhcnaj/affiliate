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
import { AutoScheduleBacklogDialog } from './auto-schedule-backlog-dialog'
import { AutoScheduleContentCard } from './auto-schedule-content-card'
import { AutoScheduleDetail } from './auto-schedule-detail'
import { AutoScheduleManualDialog, type ManualTarget } from './auto-schedule-manual-dialog'
import { AutoScheduleSummary } from './auto-schedule-summary'
import {
  needsAction,
  type BacklogEntry,
  type QueueContentGroupView,
  type QueueRowView,
} from './auto-schedule-types'

/**
 * Antrean Auto Schedule — two panes (ADR-0024).
 *
 * Left: one card per Content. Right: a summary at rest, the Content's detail
 * once chosen. The queue fills itself (ADR-0023), so there is no "rebuild"
 * button — an empty queue means there is genuinely nothing to do.
 */

type FilterKey = 'action' | 'progress' | 'completed' | 'all'

const FILTER_LABELS: Record<FilterKey, string> = {
  action: 'Perlu Tindakan',
  progress: 'Dikirim',
  completed: 'Selesai',
  all: 'Semua',
}

/** The pane shell: border and a large radius, matching the gallery cards. */
const PANE = 'h-full overflow-y-auto rounded-[20px] border p-2'

/**
 * Remembered pane sizes.
 *
 * A resizable pane that forgets its size on every visit reads as broken. The
 * library no longer persists this itself, so it is stored here — wrapped in
 * try/catch because storage throws in private windows and some embed contexts.
 */
const LAYOUT_KEY = 'auto-schedule-layout'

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
      }
      setGroups(data.contents ?? [])
      setBacklog(data.backlog ?? [])
      setEngineConfigured(data.engineConfigured ?? true)
      setError(false)
    } catch {
      setError(true)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const allRows: QueueRowView[] = (groups ?? []).flatMap((g) => g.rows)

  const visible = (groups ?? []).filter((group) => {
    if (filter === 'all') return true
    if (filter === 'action') return group.rows.some((r) => needsAction(r.status))
    return group.rows.some((r) => (filter === 'progress' ? r.status === 'progress' : r.status === 'completed'))
  })

  const selected = visible.find((g) => g.contentId === selectedId) ?? null

  // Below 768px there is no room for both panes side by side, so they stack —
  // the library does not switch direction on its own (ADR-0024).
  const stacked = useIsMobile()

  const approve = async (rowId: string) => {
    setBusy(true)
    try {
      const res = await fetch(`${AUTO_SCHEDULE_API}/approve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ids: [rowId] }),
      })
      if (!res.ok) throw new Error('gagal')
      await load()
    } catch {
      toast.error('Gagal menyetujui baris')
    } finally {
      setBusy(false)
    }
  }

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

  const patchRow = async (rowId: string, patch: { caption?: string; scheduledFor?: string }) => {
    setBusy(true)
    try {
      const res = await fetch(`${AUTO_SCHEDULE_API}/${rowId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(patch),
      })
      if (!res.ok) throw new Error('gagal')
      await load()
    } catch {
      toast.error('Gagal menyimpan perubahan')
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

  return (
    <div className="flex h-[calc(100dvh-13rem)] flex-col gap-2">
      {!engineConfigured && (
        <p className="text-sm text-muted-foreground">
          Mesin posting belum dikonfigurasi (POSTNIFY_API_KEY). Antrean tetap bisa dilihat,
          tetapi belum bisa dikirim.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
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
        <Button variant="outline" onClick={() => void sync()} disabled={busy || !engineConfigured}>
          <RefreshCw />
          Periksa Status
        </Button>
      </div>

      <ResizablePanelGroup
        orientation={stacked ? 'vertical' : 'horizontal'}
        id="auto-schedule-panes"
        defaultLayout={layout ?? undefined}
        onLayoutChanged={(next) => persistLayout(next)}
        className="min-h-0 flex-1"
      >
        {/* Stacked, the list hides once a Content is open so the detail gets the
            full height instead of an unreadable slice. `hidden` alone is not
            enough: the library sets inline flex sizing that outranks a class. */}
        <ResizablePanel
          id="pane-list"
          defaultSize={40}
          minSize={25}
          style={stacked && selected !== null ? { display: 'none' } : undefined}
        >
          <div className={PANE}>
            {visible.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">
                {filter === 'action' ? 'Tidak ada yang perlu ditindaklanjuti.' : 'Tidak ada antrean.'}
              </p>
            ) : (
              <div className="flex flex-col gap-2">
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

        <ResizableHandle withHandle className={stacked ? 'hidden' : undefined} />

        <ResizablePanel id="pane-detail" defaultSize={60} minSize={30}>
          <div className={PANE}>
            {selected ? (
              <AutoScheduleDetail
                group={selected}
                busy={busy}
                engineConfigured={engineConfigured}
                onBack={() => setSelectedId(null)}
                onApprove={(rowId) => void approve(rowId)}
                onChange={(rowId, patch) => void patchRow(rowId, patch)}
                onReportManual={(rowId) => {
                  const row = selected.rows.find((r) => r.id === rowId)
                  setManualTarget({
                    rowId,
                    platform: row?.platform ?? '',
                    publishedUrl: row?.publishedUrl ?? null,
                  })
                }}
              />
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
