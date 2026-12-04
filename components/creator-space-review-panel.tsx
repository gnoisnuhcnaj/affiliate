'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useDiscussionTarget } from '@/hooks/use-discussion-target'
import { cn } from '@/lib/utils'
import theme from './creator-space-theme.module.css'
import { useCreatorSpaceEvents } from '@/hooks/use-creator-space-events'
import { CreatorSpaceConnectionBadge } from './creator-space-submit-feedback'
import { toast } from 'sonner'
import { useTable } from '@tanstack/react-table'
import { usePersistentColumnSizing } from '@/hooks/use-persistent-column-sizing'
import { DataGrid, DataGridContainer, dataGridFeatures } from '@/components/reui/data-grid/data-grid'
import { DataGridTableVirtual } from '@/components/reui/data-grid/data-grid-table-virtual'
import { DataGridScrollArea } from '@/components/reui/data-grid/data-grid-scroll-area'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel } from '@/components/ui/alert-dialog'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldGroup, FieldLabel, FieldError } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import { NewContentSheet, type UploadableProduct } from '@/components/content-upload-sheet'
import { type CreatorSpaceSubmissionView } from '@/lib/creator-space-types'
import { CreatorSpaceHistoryTimeline, type CreatorSpaceHistory as History } from './creator-space-history-timeline'
import { CreatorSpaceTableSelection } from './creator-space-table-selection'
import { CreatorSpaceKanban } from './creator-space-kanban'
import { creatorSpaceColumns } from './creator-space-columns'
import { CreatorSpaceWorkspace, type DiscussionOpenRequest } from './creator-space-workspace'
import { type CreatorSpaceView } from './creator-space-view-toggle'
import { CreatorSpaceListFilters } from './creator-space-list-filters'
import { matchesCreatorSpaceViewFilters, type CreatorSpaceViewFilter } from '@/lib/creator-space-view-filters'
import { useCurrentUser } from '@/hooks/use-current-user'
import { hasPagePermission } from '@/lib/pages'
import { MobileNavigationAvatar } from '@/components/mobile-navigation'
export function CreatorSpaceReviewPanel({ canRegister, products, members, preferenceUserId, initialFilter }: { preferenceUserId?: string; canRegister: boolean; products: UploadableProduct[]; members: { id: string; name: string }[]; initialFilter?: CreatorSpaceViewFilter }) {
  const { user } = useCurrentUser()
  const canEdit = !!user && hasPagePermission(user, '/creator-space', 'edit')
  const canManage = !!user && hasPagePermission(user, '/creator-space', 'manage')
  const reviewAttempt = useRef<{ id: string; payload: string } | null>(null)
  const reviewing = useRef(false)
  const [payment, setPayment] = useState<CreatorSpaceSubmissionView | null>(null)
  const realtime = useCreatorSpaceEvents('staff')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [view, setView] = useState<CreatorSpaceView>('table')
  const [selectionNonce, setSelectionNonce] = useState(0)
  const [discussionRequest, setDiscussionRequest] = useState<DiscussionOpenRequest | null>(null)
  const [rows, setRows] = useState<CreatorSpaceSubmissionView[]>([]), [error, setError] = useState(false)
  const openDiscussion = useCallback((row: CreatorSpaceSubmissionView) => {
    const target = { submissionId: row.id, revisionId: row.firstUnreadRevisionId ?? row.unreadDiscussionAuthors?.[0]?.firstUnreadRevisionId ?? null }
    if (!window.dispatchEvent(new CustomEvent('creator-space-before-discussion-open', { detail: target, cancelable: true }))) return
    setSelectedId(row.id)
    setDiscussionRequest((before) => ({ ...target, nonce: (before?.nonce ?? 0) + 1 }))
  }, [])
  const selectSubmission = useCallback((id: string) => {
    const row = rows.find((item) => item.id === id)
    if (!row) return
    const unreadCount = row.unreadDiscussionCount ?? (row.unreadDiscussionAuthors ?? []).reduce((sum, author) => sum + author.count, 0)
    if (unreadCount > 0) { openDiscussion(row); return }
    setSelectedId(id)
    setSelectionNonce(value => value + 1)
  }, [openDiscussion, rows])
  const [filters, setFilters] = useState<CreatorSpaceViewFilter[]>(initialFilter ? [initialFilter] : []), [search, setSearch] = useState('')
  useDiscussionTarget(useCallback(target => { setFilters([]); setSearch(''); setSelectedId(target.submissionId); setDiscussionRequest(before => ({ ...target, nonce: (before?.nonce ?? 0) + 1 })) }, []))
  const [review, setReview] = useState<{ row: CreatorSpaceSubmissionView; decision: 'approved' | 'rejected' } | null>(null), [reason, setReason] = useState('')
  const [history, setHistory] = useState<History | null>(null), [importRow, setImportRow] = useState<CreatorSpaceSubmissionView | null>(null)
  const [attempted, setAttempted] = useState(false), [saving, setSaving] = useState(false)
  const listRequest = useRef(0)
  const load = useCallback(async () => { const version = ++listRequest.current; try { const all: CreatorSpaceSubmissionView[] = []; for (let offset = 0; ; offset += 100) { const response = await fetch(`/api/creator-space/review?offset=${offset}`); if (!response.ok) throw new Error('failed'); const data: { submissions: CreatorSpaceSubmissionView[] } = await response.json(); all.push(...data.submissions); if (data.submissions.length < 100) break } if (version !== listRequest.current) return; setRows(all); setError(false) } catch { if (version === listRequest.current) setError(true) } }, [])
  useEffect(() => { void load(); return () => { listRequest.current++ } }, [load, realtime.update])
  const filtered = useMemo(() => rows.filter((row) => matchesCreatorSpaceViewFilters(row, filters) && `${row.submissionCode} ${row.title} ${row.brand} ${row.creatorName}`.toLowerCase().includes(search.toLowerCase())), [rows, filters, search])
  const historyFor = useCallback(async (id: string) => { try { const response = await fetch(`/api/creator-space/review/${id}`); if (!response.ok) throw new Error('failed'); setHistory(await response.json() as History) } catch { toast.error('Gagal membuka riwayat') } }, [])
  useEffect(() => { reviewAttempt.current = review ? { id: crypto.randomUUID(), payload: '' } : null }, [review])
  const requestReview = useCallback((row: CreatorSpaceSubmissionView, decision: 'approved' | 'rejected') => { setReview({ row, decision }); setReason(''); setAttempted(false) }, [])
  const columns = useMemo(() => creatorSpaceColumns({ onOpenDiscussion: openDiscussion, onSelect: selectSubmission, onHistory: historyFor, onReview: canEdit ? requestReview : undefined, onPayment: canManage ? setPayment : undefined, onRegister: canRegister && canManage ? setImportRow : undefined }), [canEdit, canManage, canRegister, historyFor, requestReview, openDiscussion, selectSubmission])
  const { columnSizing, onColumnSizingChange } = usePersistentColumnSizing('creator-space', preferenceUserId)
  const table = useTable({ features: dataGridFeatures, data: filtered, columns, onColumnSizingChange, state: { columnSizing, columnPinning: { start: ['status'], end: [] } }, manualPagination: true, getRowId: (row: CreatorSpaceSubmissionView) => row.id })
  return <div className={cn(theme.space, 'flex flex-col gap-2 md:gap-4')}><div className="flex items-center justify-between gap-3"><h2 className="text-2xl font-semibold">Creator Space</h2><div className="flex items-center gap-3"><CreatorSpaceConnectionBadge connection={realtime.connection} /><MobileNavigationAvatar /></div></div><CreatorSpaceWorkspace selectionNonce={selectionNonce} discussionRequest={discussionRequest} onDiscussionRead={load} realtimeVersion={realtime.update} onReview={canEdit ? requestReview : undefined} view={view} onViewChange={setView} filters={<CreatorSpaceListFilters label={<span className="text-xl font-bold" aria-label="Cakupan Creator: semua">ALL</span>} search={search} onSearchChange={setSearch} filters={filters} onFiltersChange={setFilters} mode="staff" view={view} onViewChange={setView} />} mode="staff" selected={filtered.find((row) => row.id === selectedId) ?? null} table={<DataGrid tableLayout={{ width: 'fixed', columnsResizable: true, columnsMovable: true, columnsVisibility: true, columnsPinnable: true, headerSticky: true }} table={table} emptyMessage={error ? <Button variant="outline" onClick={() => void load()}>Coba lagi</Button> : undefined} recordCount={filtered.length} onRowClick={(row) => selectSubmission(row.id)}><Card className="h-full min-h-0 w-full flex-1 border border-border p-0"><CreatorSpaceTableSelection selectedId={filtered.some((row) => row.id === selectedId) ? selectedId : null}><DataGridContainer className="min-h-0 flex-1 [&>div]:h-full"><DataGridScrollArea className="h-full w-full" viewportClassName="overscroll-contain"><DataGridTableVirtual /></DataGridScrollArea></DataGridContainer></CreatorSpaceTableSelection></Card></DataGrid>} kanban={<CreatorSpaceKanban rows={filtered} selectedId={filtered.some((row) => row.id === selectedId) ? selectedId : null} onSelect={selectSubmission} onHistory={historyFor} onOpenDiscussion={openDiscussion} error={error} onRetry={load} />} />
    <Dialog open={review !== null} onOpenChange={(next) => { if (!next && !saving) setReview(null) }}><DialogContent className="motion-reduce:data-open:animate-none motion-reduce:data-closed:animate-none"><DialogHeader><DialogTitle>{review?.decision === 'approved' ? 'Approve' : 'Revise'} versi {review?.row.latestSequence}?</DialogTitle></DialogHeader><p>{review?.row.title}</p><FieldGroup><Field data-invalid={attempted && review?.decision === 'rejected' && !reason.trim()}><FieldLabel htmlFor="review-reason">{review?.decision === 'rejected' ? 'Alasan Revise (wajib)' : 'Catatan (opsional)'}</FieldLabel><Textarea maxLength={1980} id="review-reason" value={reason} onChange={(event) => setReason(event.target.value)} aria-invalid={attempted && review?.decision === 'rejected' && !reason.trim()} />{attempted && review?.decision === 'rejected' && !reason.trim() && <FieldError>Alasan Revise wajib diisi.</FieldError>}</Field><div className="flex justify-end gap-2"><Button variant="outline" disabled={saving} onClick={() => setReview(null)}>Batal</Button><Button disabled={saving} onClick={async () => { if (!review || reviewing.current) return; setAttempted(true); if ((review.decision === 'rejected' && !reason.trim()) || reason.trim().length > 1980) return; const payload = JSON.stringify({ decision: review.decision, reason: reason.trim(), expectedRevision: review.row.revision }); if (!reviewAttempt.current || (reviewAttempt.current.payload && reviewAttempt.current.payload !== payload)) reviewAttempt.current = { id: crypto.randomUUID(), payload }; reviewAttempt.current.payload = payload; reviewing.current = true; setSaving(true); try { const response = await fetch(`/api/creator-space/review/${review.row.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...JSON.parse(payload) as { decision: string; reason: string; expectedRevision: number }, requestId: reviewAttempt.current.id }) }); const data: { error?: string } = await response.json(); if (!response.ok) throw new Error(data.error); setReview(null); await load() } catch (error) { toast.error(error instanceof Error ? error.message : 'Review gagal') } finally { reviewing.current = false; setSaving(false) } }}>{saving ? 'Mengirim…' : 'Send'}</Button></div></FieldGroup></DialogContent></Dialog>
    <AlertDialog open={payment !== null} onOpenChange={(open) => { if (!open && !saving) setPayment(null) }}><AlertDialogContent className="motion-reduce:data-open:animate-none motion-reduce:data-closed:animate-none"><AlertDialogHeader><AlertDialogTitle>Tandai PAID?</AlertDialogTitle><AlertDialogDescription>{payment?.submissionCode} · {payment?.creatorName}. Konfirmasi bahwa pembayaran sudah diselesaikan secara manual. Aksi ini tidak mentransfer uang.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={saving}>Batal</AlertDialogCancel><Button disabled={saving} onClick={async () => {
      if (!payment || saving) return
      setSaving(true)
      try {
        const response = await fetch(`/api/creator-space/review/${payment.id}/payment`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expectedRevision: payment.revision }) })
        const data: { error?: string } = await response.json()
        if (!response.ok) throw new Error(data.error ?? 'Payment gagal dicatat')
        setPayment(null); await load(); toast.success('Payment ditandai PAID')
      } catch (error) { toast.error(error instanceof Error ? error.message : 'Payment belum terkonfirmasi') }
      finally { setSaving(false) }
    }}>{saving ? 'Menyimpan…' : 'Tandai PAID'}</Button></AlertDialogFooter></AlertDialogContent></AlertDialog>
    {importRow && <NewContentSheet key={importRow.id} products={products} picMembers={members} creatorSpaceSource={importRow} onCreated={load} onClose={() => setImportRow(null)} />}
    <Dialog open={history !== null} onOpenChange={(next) => { if (!next) setHistory(null) }}><DialogContent className={cn(theme.space, 'max-h-[85dvh] overflow-y-auto p-6 motion-reduce:data-open:animate-none motion-reduce:data-closed:animate-none sm:max-w-3xl sm:p-8')}><DialogHeader><DialogTitle>Riwayat Kiriman</DialogTitle></DialogHeader>{history && <CreatorSpaceHistoryTimeline history={history} />}</DialogContent></Dialog>
  </div>
}
