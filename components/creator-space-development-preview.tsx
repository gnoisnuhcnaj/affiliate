'use client'

import { useMemo, useState } from 'react'
import { useTable } from '@tanstack/react-table'
import { DataGrid, DataGridContainer, dataGridFeatures } from '@/components/reui/data-grid/data-grid'
import { DataGridTable } from '@/components/reui/data-grid/data-grid-table'
import { creatorSpaceColumns } from './creator-space-columns'
import { CreatorSpaceTableSelection } from './creator-space-table-selection'
import { CreatorSpaceHistoryTimeline, type CreatorSpaceHistory } from './creator-space-history-timeline'
import { CreatorSpaceKanban } from './creator-space-kanban'
import { CreatorSpaceViewToggle, type CreatorSpaceView } from './creator-space-view-toggle'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Badge } from '@/components/reui/badge'
import { Button } from '@/components/ui/button'
import type { CreatorSpaceSubmissionView } from '@/lib/creator-space-types'
import { cn } from '@/lib/utils'
import theme from './creator-space-theme.module.css'

const counts = [1, 9, 24, 128]
const rows: CreatorSpaceSubmissionView[] = counts.map((count, index) => ({
  id: `preview-${index}`, submissionCode: `DEMO-${index + 1}`, creatorProfileId: 'preview-creator', creatorName: 'Creator Demo', creatorId: 'preview', title: 'Contoh tampilan saja', brand: 'Brand Demo', completedOn: null, status: index === 0 ? 'approved' : index === 1 ? 'need_review' : 'rejected', revision: 1, latestSequence: 6,
  driveUrl: 'https://drive.google.com/file/d/DEMO/view', linkedContentId: null, createdAt: '2026-10-18T03:00:00Z', updatedAt: '2026-10-25T03:00:00Z', paidAt: null, paidByName: null,
  followers: [{ kind: 'creator', id: 'creator-demo', name: 'Creator Demo' }, { kind: 'staff', id: 'staff-demo', name: 'Staff Demo' }],
  unreadDiscussionAuthors: [{ kind: 'creator', id: 'creator-demo', name: 'Creator Demo', count, firstUnreadRevisionId: 'r1' }, { kind: 'staff', id: 'staff-demo', name: 'Staff Demo', count: count + 1, firstUnreadRevisionId: 'r2' }],
}))
const history: CreatorSpaceHistory = {
  subscriptions: [{ staffId: 'staff-demo', name: 'Staff Demo', occurredAt: '2026-10-18T04:00:00Z' }],
  library: [{ contentId: 'content-demo', occurredAt: '2026-10-24T04:00:00Z' }],
  submission: { paidAt: '2026-10-25T05:00:00Z', paidByName: 'Finance Demo' },
  revisions: Array.from({ length: 6 }, (_, index) => ({ id: `r${index + 1}`, sequence: index + 1, driveUrl: `https://drive.google.com/file/d/DEMO_VERSION_${index + 1}/view`, submittedAt: `2026-10-${18 + index}T03:00:00Z` })),
  reviews: Array.from({ length: 6 }, (_, index) => ({ id: `review-${index}`, revisionId: `r${index + 1}`, decision: index === 5 ? 'approved' : 'rejected', reason: index === 5 ? 'Konten sudah sesuai brief.' : 'Contoh alasan revisi: perjelas detail produk.\nRapikan pencahayaan dan pastikan teks terbaca pada layar ponsel.', reviewerName: index % 2 ? 'Reviewer Demo B' : 'Reviewer Demo A', occurredAt: `2026-10-${18 + index}T05:00:00Z` })),
}

export function CreatorSpaceDevelopmentPreview() {
  const [selectedId, setSelectedId] = useState<string | null>(rows[0].id)
  const [view, setView] = useState<CreatorSpaceView>('table')
  const [historyOpen, setHistoryOpen] = useState(false)
  const columns = useMemo(() => creatorSpaceColumns({ onSelect: setSelectedId, onHistory: () => setHistoryOpen(true), onOpenDiscussion: () => setHistoryOpen(true), owner: true }), [])
  const table = useTable({ features: dataGridFeatures, data: rows, columns, getRowId: row => row.id, state: { columnPinning: { start: ['status'], end: [] } } })
  return <div className={cn(theme.space, 'flex min-w-0 flex-col gap-4')}>
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold">Creator Space · Preview</h1><p className="text-sm text-muted-foreground">Development only · Data contoh, tidak disimpan ke database.</p></div><Badge variant="success-light">Connected · Contoh</Badge></div>
    <div className="flex flex-wrap gap-3"><Button onClick={() => setHistoryOpen(true)}>Riwayat · 15 kejadian contoh</Button><Button asChild variant="outline"><a href="/creator-space">Kembali ke data asli</a></Button></div>
    <p className="text-sm text-muted-foreground">Klik row untuk melihat highlight. Angka avatar: 1, 9, 24, 128. Klik angka atau Riwayat untuk membuka contoh timeline.</p>
    <div className="flex justify-end"><CreatorSpaceViewToggle value={view} onValueChange={setView} /></div>
    {view === 'table' ? <DataGrid table={table} recordCount={rows.length} onRowClick={row => setSelectedId(row.id)} tableLayout={{ columnsPinnable: true }}><CreatorSpaceTableSelection selectedId={selectedId}><DataGridContainer className="overflow-auto"><DataGridTable /></DataGridContainer></CreatorSpaceTableSelection></DataGrid> : <div className="flex min-h-[32rem] flex-col"><CreatorSpaceKanban rows={rows} selectedId={selectedId} onSelect={setSelectedId} onHistory={() => setHistoryOpen(true)} onOpenDiscussion={() => setHistoryOpen(true)} /></div>}
    <Dialog open={historyOpen} onOpenChange={setHistoryOpen}><DialogContent className={cn(theme.space, 'max-h-[85dvh] overflow-y-auto p-6 motion-reduce:data-open:animate-none motion-reduce:data-closed:animate-none sm:max-w-3xl sm:p-8')}><DialogHeader><DialogTitle>Riwayat Kiriman · Data Contoh</DialogTitle></DialogHeader><CreatorSpaceHistoryTimeline history={history} /></DialogContent></Dialog>
  </div>
}
