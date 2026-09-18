'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { WorkspacePanes } from './workspace-shell'
import { WorkspaceContent } from './workspace-content'
import { WorkspaceList } from './workspace-list'
import { WorkspaceOverview, WorkspaceTabs, useWorkspaceTab } from './workspace-tabs'
import { ContentEditPanel } from './content-edit-panel'
import { AutoScheduleDraftFields, AutoSchedulePlatformRows } from './auto-schedule-publication'
import type { PublicationRowView } from './auto-schedule-publication'
import type { PublicationView } from '@/lib/publication-draft'
import type { CommentBlock } from '@/db/schema'
import type { ProductForCarousel } from './product-carousel-modal'
import type { SaveOutcome, SourceUpload } from './auto-schedule-types'
import type { WorkspaceRow } from '@/lib/workspace-rows'
import { WORKSPACE_API, AUTO_SCHEDULE_PUBLICATIONS_API, AUTO_SCHEDULE_APPROVE_API, AUTO_SCHEDULE_AUTO_POST_API } from '@/lib/api-paths'

/**
 * The Workspace (ADR-0028): three panes, one selected Content.
 *
 * It owns the selection, the library payload, and the tab — all three must
 * survive switching Content, and all three are useless outside this box.
 *
 * Data comes from `GET /api/workspace`, which returns the WHOLE library with a
 * chip state per platform, shaped by the same pure module the list renders from.
 * The shared publication draft is fetched per Content, on selection, not with
 * the list: creating drafts for fifty Contents so one can be read is work in the
 * wrong place.
 */

interface WorkspaceResponse {
  contents: WorkspaceRow[]
  engineConfigured: boolean
  canEdit: boolean
}

export function Workspace({
  initialContentId,
  initialRows,
  canEdit,
  onClose,
  onContentChange,
}: {
  initialContentId: string
  /** Rows already fetched by the page, so the first paint needs no round trip. */
  initialRows?: WorkspaceRow[]
  canEdit: boolean
  onClose: () => void
  /** Keeps `?item=` in step with the selection. */
  onContentChange?: (contentId: string) => void
}) {
  const router = useRouter()
  const [rows, setRows] = useState<WorkspaceRow[]>(initialRows ?? [])
  const [selectedId, setSelectedId] = useState(initialContentId)
  const [tab, setTab] = useWorkspaceTab()
  const [publication, setPublication] = useState<PublicationView | null>(null)
  const [rowViews, setRowViews] = useState<PublicationRowView[]>([])
  const [sourceUpload, setSourceUpload] = useState<SourceUpload | undefined>(undefined)
  const [busy, setBusy] = useState(false)

  const selected = useMemo(
    () => rows.find((r) => r.contentId === selectedId) ?? null,
    [rows, selectedId],
  )

  const loadList = useCallback(async () => {
    try {
      const res = await fetch(WORKSPACE_API)
      if (!res.ok) return
      const data = (await res.json()) as WorkspaceResponse
      setRows(data.contents ?? [])
    } catch {
      // The list keeps whatever it had; a failed refresh must not empty it.
    }
  }, [])

  // The list is fetched once when the page did not already hand one over.
  useEffect(() => {
    if (!initialRows) void loadList()
  }, [initialRows, loadList])

  const loadDetail = useCallback(async (contentId: string) => {
    try {
      const res = await fetch(`${AUTO_SCHEDULE_PUBLICATIONS_API}/${contentId}`)
      if (!res.ok) return
      const data = (await res.json()) as {
        publication: PublicationView | null
        rows?: PublicationRowView[]
        sourceUpload?: SourceUpload
      }
      setPublication(data.publication ?? null)
      setRowViews(data.rows ?? [])
      setSourceUpload(data.sourceUpload)
    } catch {
      // Leave the previous detail in place rather than blanking the pane.
    }
  }, [])

  useEffect(() => {
    void loadDetail(selectedId)
  }, [selectedId, loadDetail])

  const select = (contentId: string) => {
    setSelectedId(contentId)
    onContentChange?.(contentId)
  }

  const saveDraft = useCallback(
    async (input: {
      caption: string
      commentText: string
      commentBlocks: CommentBlock[]
      expectedRevision: number
    }): Promise<SaveOutcome> => {
      setBusy(true)
      try {
        const res = await fetch(`${AUTO_SCHEDULE_PUBLICATIONS_API}/${selectedId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        })
        const data = (await res.json().catch(() => null)) as PublicationView | { error?: string } | null
        if (res.ok && data && 'revision' in data) {
          setPublication(data)
          return 'saved'
        }
        if (res.status === 409) return 'conflict'
        toast.error((data && 'error' in data && data.error) || 'Gagal menyimpan materi')
        return 'failed'
      } finally {
        setBusy(false)
      }
    },
    [selectedId],
  )

  const autoPost = useCallback(
    async (rowId: string) => {
      setBusy(true)
      try {
        const res = await fetch(AUTO_SCHEDULE_AUTO_POST_API, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ rowId }),
        })
        if (!res.ok) toast.error('Gagal mengirim ke mesin')
        await loadDetail(selectedId)
        await loadList()
      } finally {
        setBusy(false)
      }
    },
    [selectedId, loadDetail, loadList],
  )

  // Manual reporting lives in the old page's dialog; until it moves here the
  // button routes through the queue page rather than pretending to work.
  const manual = useCallback(() => {
    toast.info('Lapor manual masih di halaman Auto Schedule.')
  }, [])

  const sync = useCallback(async () => {
    setBusy(true)
    try {
      await fetch(AUTO_SCHEDULE_APPROVE_API, { method: 'PATCH' })
      await loadDetail(selectedId)
      await loadList()
      router.refresh()
    } finally {
      setBusy(false)
    }
  }, [selectedId, loadDetail, loadList, router])

  const product: ProductForCarousel | null = selected
    ? {
        id: selected.contentId,
        filename: selected.mediaFilenames[0] ?? '',
        jenis: selected.jenis,
        judul: null,
        contentCode: selected.contentCode,
        videoFilename: selected.jenis === 'reel' ? selected.mediaFilenames[0] : null,
        // The cover is `filename`; the rest are the carousel's slides 2..N.
        slideFilenames: selected.mediaFilenames.slice(1),
        products: [],
        productName: selected.primaryProductName,
        brand: selected.primaryBrand,
        picName: selected.picName ?? '',
        uploadedAt: '',
      }
    : null

  return (
    <WorkspacePanes
      title={selected?.contentCode ?? null}
      onClose={onClose}
      list={<WorkspaceList rows={rows} selectedId={selectedId} onSelect={select} />}
      content={product ? <WorkspaceContent product={product} /> : null}
      detail={
        <WorkspaceTabs
          value={tab}
          onValueChange={setTab}
          overview={() => <WorkspaceOverview />}
          autoSchedule={() => (
            <div className="flex min-w-0 flex-col gap-4">
              <AutoScheduleDraftFields
                contentId={selectedId}
                publication={publication}
                canEdit={canEdit}
                onSaveDraft={saveDraft}
                onUnlocked={async () => {
                  await loadDetail(selectedId)
                }}
              />
              <AutoSchedulePlatformRows
                rows={rowViews}
                sourceUpload={sourceUpload}
                publishedUploads={selected?.publishedUploads}
                busy={busy}
                canEdit={canEdit}
                onAutoPost={autoPost}
                onManual={manual}
              />
              <button
                type="button"
                onClick={() => void sync()}
                disabled={busy}
                className="self-start text-xs text-muted-foreground underline-offset-4 hover:underline disabled:opacity-50"
              >
                Periksa status
              </button>
            </div>
          )}
          edit={() =>
            product ? (
              <ContentEditPanel product={product} onDeleted={() => { void loadList(); onClose() }} />
            ) : null
          }
        />
      }
    />
  )
}
