'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useDiscussionTarget } from '@/hooks/use-discussion-target'
import { useCreatorSpaceEvents } from '@/hooks/use-creator-space-events'
import { Badge as ConnectionBadge } from '@/components/reui/badge'
import { toast } from 'sonner'
import { useTable } from '@tanstack/react-table'
import { DataGrid, DataGridContainer, dataGridFeatures } from '@/components/reui/data-grid/data-grid'
import { DataGridTableVirtual } from '@/components/reui/data-grid/data-grid-table-virtual'
import { DataGridScrollArea } from '@/components/reui/data-grid/data-grid-scroll-area'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel } from '@/components/ui/alert-dialog'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldGroup, FieldLabel, FieldError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { NewContentSheet, type UploadableProduct } from '@/components/content-upload-sheet'
import { CREATOR_SPACE_STATUS_LABELS, type CreatorSpaceSubmissionView } from '@/lib/creator-space-types'
import { formatDateTime } from '@/lib/format'
import { CreatorSpaceTableSelection } from './creator-space-table-selection'
import { creatorSpaceColumns } from './creator-space-columns'
import { CreatorSpaceWorkspace, type DiscussionOpenRequest } from './creator-space-workspace'
interface History { submission: { paidAt: string | null; paidByName: string | null }; revisions: { id: string; sequence: number; driveUrl: string; submittedAt: string }[]; reviews: { id: string; revisionId: string; decision: string; reason: string | null; reviewerName: string; occurredAt: string }[] }
export function CreatorSpaceReviewPanel({ canRegister, products, members }: { canRegister: boolean; products: UploadableProduct[]; members: { id: string; name: string }[] }) {
  const reviewAttempt = useRef<{ id: string; payload: string } | null>(null)
  const reviewing = useRef(false)
  const [payment, setPayment] = useState<CreatorSpaceSubmissionView | null>(null)
  const realtime = useCreatorSpaceEvents('staff')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [discussionRequest, setDiscussionRequest] = useState<DiscussionOpenRequest | null>(null)
  const openDiscussion = useCallback((row: CreatorSpaceSubmissionView) => { setSelectedId(row.id); setDiscussionRequest((before) => ({ submissionId: row.id, revisionId: row.firstUnreadRevisionId ?? null, nonce: (before?.nonce ?? 0) + 1 })) }, [])
  const [rows, setRows] = useState<CreatorSpaceSubmissionView[]>([]), [error, setError] = useState(false)
  const [filter, setFilter] = useState('all'), [search, setSearch] = useState('')
  useDiscussionTarget(useCallback(target => { setFilter('all'); setSearch(''); setSelectedId(target.submissionId); setDiscussionRequest(before => ({ ...target, nonce: (before?.nonce ?? 0) + 1 })) }, []))
  const [review, setReview] = useState<{ row: CreatorSpaceSubmissionView; decision: 'approved' | 'rejected' } | null>(null), [reason, setReason] = useState('')
  const [history, setHistory] = useState<History | null>(null), [importRow, setImportRow] = useState<CreatorSpaceSubmissionView | null>(null)
  const [attempted, setAttempted] = useState(false), [saving, setSaving] = useState(false)
  const listRequest = useRef(0)
  const load = useCallback(async () => { const version = ++listRequest.current; try { const all: CreatorSpaceSubmissionView[] = []; for (let offset = 0; ; offset += 100) { const response = await fetch(`/api/creator-space/review?offset=${offset}`); if (!response.ok) throw new Error('failed'); const data: { submissions: CreatorSpaceSubmissionView[] } = await response.json(); all.push(...data.submissions); if (data.submissions.length < 100) break } if (version !== listRequest.current) return; setRows(all); setError(false) } catch { if (version === listRequest.current) setError(true) } }, [])
  useEffect(() => { void load(); return () => { listRequest.current++ } }, [load, realtime.update])
  const filtered = useMemo(() => rows.filter((row) => (filter === 'all' || row.status === filter) && `${row.submissionCode} ${row.title} ${row.brand} ${row.creatorName}`.toLowerCase().includes(search.toLowerCase())), [rows, filter, search])
  const historyFor = useCallback(async (id: string) => { try { const response = await fetch(`/api/creator-space/review/${id}`); if (!response.ok) throw new Error('failed'); setHistory(await response.json() as History) } catch { toast.error('Gagal membuka riwayat') } }, [])
  useEffect(() => { reviewAttempt.current = review ? { id: crypto.randomUUID(), payload: '' } : null }, [review])
  const requestReview = useCallback((row: CreatorSpaceSubmissionView, decision: 'approved' | 'rejected') => { setReview({ row, decision }); setReason(''); setAttempted(false) }, [])
  const columns = useMemo(() => creatorSpaceColumns({ onOpenDiscussion: openDiscussion, onSelect: setSelectedId, onHistory: historyFor, onReview: requestReview, onPayment: setPayment, onRegister: canRegister ? setImportRow : undefined }), [canRegister, historyFor, requestReview, openDiscussion])
  const table = useTable({ features: dataGridFeatures, data: filtered, columns, state: { columnPinning: { start: ['status'], end: [] } }, manualPagination: true, getRowId: (row: CreatorSpaceSubmissionView) => row.id })
  return <div className="flex flex-col gap-4"><div className="flex items-center justify-between gap-3"><h2 className="text-2xl font-semibold">Creator Space</h2><ConnectionBadge variant={realtime.connection === 'live' ? 'success-light' : 'outline'}>{realtime.connection === 'live' ? 'Terhubung' : realtime.connection === 'offline' ? 'Offline' : realtime.connection === 'denied' ? 'Akses berakhir' : realtime.connection === 'fallback' ? 'Sinkron berkala' : 'Menyambungkan…'}</ConnectionBadge></div><CreatorSpaceWorkspace discussionRequest={discussionRequest} onDiscussionRead={load} realtimeVersion={realtime.update} onReview={requestReview} filters={<div className="flex flex-wrap items-center gap-3"><span className="text-xl font-bold" aria-label="Cakupan Creator: semua">ALL</span><div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-3"><Input className="h-8 w-40 min-w-0 max-w-full text-xs" placeholder="Cari konten…" aria-label="Cari kode, konten, creator, brand" value={search} onChange={(event) => setSearch(event.target.value)} /><Select value={filter} onValueChange={setFilter}><SelectTrigger size="sm" className="w-32 text-xs"><SelectValue /></SelectTrigger><SelectContent><SelectGroup><SelectItem value="all">Semua status</SelectItem>{Object.entries(CREATOR_SPACE_STATUS_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectGroup></SelectContent></Select></div></div>} mode="staff" selected={filtered.find((row) => row.id === selectedId) ?? null} table={<DataGrid tableLayout={{ width: 'fixed', columnsResizable: true, columnsMovable: true, columnsVisibility: true, columnsPinnable: true, headerSticky: true }} table={table} emptyMessage={error ? <Button variant="outline" onClick={() => void load()}>Coba lagi</Button> : undefined} recordCount={filtered.length} onRowClick={(row) => setSelectedId(row.id)}><Card className="h-full min-h-0 w-full flex-1 border border-border p-0"><CreatorSpaceTableSelection selectedId={filtered.some((row) => row.id === selectedId) ? selectedId : null}><DataGridContainer className="min-h-0 flex-1 [&>div]:h-full"><DataGridScrollArea className="h-full w-full" viewportClassName="overscroll-contain"><DataGridTableVirtual /></DataGridScrollArea></DataGridContainer></CreatorSpaceTableSelection></Card></DataGrid>} />
    <Dialog open={review !== null} onOpenChange={(next) => { if (!next && !saving) setReview(null) }}><DialogContent><DialogHeader><DialogTitle>{review?.decision === 'approved' ? 'Approve' : 'Need Revise'} versi {review?.row.latestSequence}?</DialogTitle></DialogHeader><p>{review?.row.title}</p><FieldGroup><Field data-invalid={attempted && review?.decision === 'rejected' && !reason.trim()}><FieldLabel htmlFor="review-reason">{review?.decision === 'rejected' ? 'Alasan Need Revise (wajib)' : 'Catatan (opsional)'}</FieldLabel><Textarea maxLength={1980} id="review-reason" value={reason} onChange={(event) => setReason(event.target.value)} aria-invalid={attempted && review?.decision === 'rejected' && !reason.trim()} />{attempted && review?.decision === 'rejected' && !reason.trim() && <FieldError>Alasan Need Revise wajib diisi.</FieldError>}</Field><div className="flex justify-end gap-2"><Button variant="outline" disabled={saving} onClick={() => setReview(null)}>Batal</Button><Button disabled={saving} onClick={async () => { if (!review || reviewing.current) return; setAttempted(true); if ((review.decision === 'rejected' && !reason.trim()) || reason.trim().length > 1980) return; const payload = JSON.stringify({ decision: review.decision, reason: reason.trim(), expectedRevision: review.row.revision }); if (!reviewAttempt.current || (reviewAttempt.current.payload && reviewAttempt.current.payload !== payload)) reviewAttempt.current = { id: crypto.randomUUID(), payload }; reviewAttempt.current.payload = payload; reviewing.current = true; setSaving(true); try { const response = await fetch(`/api/creator-space/review/${review.row.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...JSON.parse(payload) as { decision: string; reason: string; expectedRevision: number }, requestId: reviewAttempt.current.id }) }); const data: { error?: string } = await response.json(); if (!response.ok) throw new Error(data.error); setReview(null); await load() } catch (error) { toast.error(error instanceof Error ? error.message : 'Review gagal') } finally { reviewing.current = false; setSaving(false) } }}>{saving ? 'Mengirim…' : 'Send'}</Button></div></FieldGroup></DialogContent></Dialog>
    <AlertDialog open={payment !== null} onOpenChange={(open) => { if (!open && !saving) setPayment(null) }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Tandai PAID?</AlertDialogTitle><AlertDialogDescription>{payment?.submissionCode} · {payment?.creatorName}. Konfirmasi bahwa pembayaran sudah diselesaikan secara manual. Aksi ini tidak mentransfer uang.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={saving}>Batal</AlertDialogCancel><Button disabled={saving} onClick={async () => {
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
    <Dialog open={history !== null} onOpenChange={(next) => { if (!next) setHistory(null) }}><DialogContent className="max-h-[85dvh] overflow-y-auto"><DialogHeader><DialogTitle>Riwayat Kiriman</DialogTitle></DialogHeader>{history?.submission.paidAt && <p>Payment PAID · {formatDateTime(history.submission.paidAt)} · {history.submission.paidByName}</p>}{history?.revisions.map((revision) => <section key={revision.id} className="flex flex-col gap-2"><h3 className="font-semibold">Versi {revision.sequence} · {formatDateTime(revision.submittedAt)}</h3><a href={revision.driveUrl} target="_blank" rel="noopener noreferrer" className="break-all underline">{revision.driveUrl}</a>{history.reviews.filter((event) => event.revisionId === revision.id).map((event) => <div key={event.id}><p>{event.decision} · {formatDateTime(event.occurredAt)} · {event.reviewerName}</p><p>{event.reason}</p></div>)}</section>)}</DialogContent></Dialog>
  </div>
}
