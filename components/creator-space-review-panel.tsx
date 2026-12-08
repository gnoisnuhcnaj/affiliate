'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useDiscussionTarget } from '@/hooks/use-discussion-target'
import { cn } from '@/lib/utils'
import theme from './creator-space-theme.module.css'
import { useCreatorSpaceEvents } from '@/hooks/use-creator-space-events'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel } from '@/components/ui/alert-dialog'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldGroup, FieldLabel, FieldError } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import { NewContentSheet, type UploadableProduct } from '@/components/content-upload-sheet'
import { type CreatorSpaceSubmissionView } from '@/lib/creator-space-types'
import { CreatorSpaceHistoryTimeline, type CreatorSpaceHistory as History } from './creator-space-history-timeline'
import { type DiscussionOpenRequest } from './creator-space-workspace'
import { CreatorSpaceLiquidHub } from './creator-space-liquid-hub'
import { notifyCreatorSpaceUnreadSync } from './creator-space-sidebar-inbox'
import { type CreatorSpaceViewFilter } from '@/lib/creator-space-view-filters'
import { useCurrentUser } from '@/hooks/use-current-user'
import { hasPagePermission } from '@/lib/pages'

export function CreatorSpaceReviewPanel({ canRegister, products, members, initialFilter }: { preferenceUserId?: string; canRegister: boolean; products: UploadableProduct[]; members: { id: string; name: string }[]; initialFilter?: CreatorSpaceViewFilter }) {
  const { user } = useCurrentUser()
  const canManage = !!user && hasPagePermission(user, '/creator-space', 'manage')
  const reviewAttempt = useRef<{ id: string; payload: string } | null>(null)
  const reviewing = useRef(false)
  const [payment, setPayment] = useState<CreatorSpaceSubmissionView | null>(null)
  const realtime = useCreatorSpaceEvents('staff')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [discussionRequest, setDiscussionRequest] = useState<DiscussionOpenRequest | null>(null)
  const [rows, setRows] = useState<CreatorSpaceSubmissionView[]>([]), [error, setError] = useState(false)
  const [filters, setFilters] = useState<CreatorSpaceViewFilter[]>(initialFilter ? [initialFilter] : [])
  useDiscussionTarget(useCallback(target => { setFilters([]); setSelectedId(target.submissionId); setDiscussionRequest(before => ({ ...target, nonce: (before?.nonce ?? 0) + 1 })) }, []))
  const [review, setReview] = useState<{ row: CreatorSpaceSubmissionView; decision: 'approved' | 'rejected' } | null>(null), [reason, setReason] = useState('')
  const [history, setHistory] = useState<History | null>(null), [importRow, setImportRow] = useState<CreatorSpaceSubmissionView | null>(null)
  const [attempted, setAttempted] = useState(false), [saving, setSaving] = useState(false)
  const listRequest = useRef(0)
  const load = useCallback(async () => { const version = ++listRequest.current; try { const all: CreatorSpaceSubmissionView[] = []; for (let offset = 0; ; offset += 100) { const response = await fetch(`/api/creator-space/review?offset=${offset}`); if (!response.ok) throw new Error('failed'); const data: { submissions: CreatorSpaceSubmissionView[] } = await response.json(); all.push(...data.submissions); if (data.submissions.length < 100) break } if (version !== listRequest.current) return; setRows(all); setError(false) } catch { if (version === listRequest.current) setError(true) } }, [])
  useEffect(() => { void load(); return () => { listRequest.current++ } }, [load, realtime.update])
  const historyFor = useCallback(async (id: string) => { try { const response = await fetch(`/api/creator-space/review/${id}`); if (!response.ok) throw new Error('failed'); setHistory(await response.json() as History) } catch { toast.error('Gagal membuka riwayat') } }, [])
  useEffect(() => { reviewAttempt.current = review ? { id: crypto.randomUUID(), payload: '' } : null }, [review])

  return <div className={cn(theme.space, 'flex flex-col gap-2 md:gap-4')}>
    <CreatorSpaceLiquidHub
      mode="staff"
      userName={user?.name}
      rows={rows}
      loadError={error}
      onRetryLoad={() => void load()}
      connection={realtime.connection}
      realtimeVersion={realtime.update}
      filters={filters}
      onFiltersChange={setFilters}
      selectedId={selectedId}
      onSelectedIdChange={setSelectedId}
      discussionRequest={discussionRequest}
      onDiscussionRead={() => { void load(); notifyCreatorSpaceUnreadSync() }}
      onSubmissionMutated={() => { void load(); notifyCreatorSpaceUnreadSync() }}
      onHistory={historyFor}
      onPayment={canManage ? setPayment : undefined}
      onRegister={canRegister && canManage ? setImportRow : undefined}
    />
    <Dialog open={review !== null} onOpenChange={(next) => { if (!next && !saving) setReview(null) }}><DialogContent className="motion-reduce:data-open:animate-none motion-reduce:data-closed:animate-none"><DialogHeader><DialogTitle>{review?.decision === 'approved' ? 'Approve' : 'Revise'} versi {review?.row.latestSequence}?</DialogTitle></DialogHeader><p>{review?.row.title}</p><FieldGroup><Field data-invalid={attempted && review?.decision === 'rejected' && !reason.trim()}><FieldLabel htmlFor="review-reason">{review?.decision === 'rejected' ? 'Alasan Revise (wajib)' : 'Catatan (opsional)'}</FieldLabel><Textarea maxLength={1980} id="review-reason" value={reason} onChange={(event) => setReason(event.target.value)} aria-invalid={attempted && review?.decision === 'rejected' && !reason.trim()} />{attempted && review?.decision === 'rejected' && !reason.trim() && <FieldError>Alasan Revise wajib diisi.</FieldError>}</Field><div className="flex justify-end gap-2"><Button variant="outline" disabled={saving} onClick={() => setReview(null)}>Batal</Button><Button disabled={saving} onClick={async () => { if (!review || reviewing.current) return; setAttempted(true); if ((review.decision === 'rejected' && !reason.trim()) || reason.trim().length > 1980) return; const payload = JSON.stringify({ decision: review.decision, reason: reason.trim(), expectedRevision: review.row.revision }); if (!reviewAttempt.current || (reviewAttempt.current.payload && reviewAttempt.current.payload !== payload)) reviewAttempt.current = { id: crypto.randomUUID(), payload }; reviewAttempt.current.payload = payload; reviewing.current = true; setSaving(true); try { const response = await fetch(`/api/creator-space/review/${review.row.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...JSON.parse(payload) as { decision: string; reason: string; expectedRevision: number }, requestId: reviewAttempt.current.id }) }); const data: { error?: string } = await response.json(); if (!response.ok) throw new Error(data.error); setReview(null); await load() } catch (error) { toast.error(error instanceof Error ? error.message : 'Review gagal') } finally { reviewing.current = false; setSaving(false) } }}>{saving ? 'Mengirim…' : 'Send'}</Button></div></FieldGroup></DialogContent></Dialog>
    <AlertDialog open={payment !== null} onOpenChange={(open) => { if (!open && !saving) setPayment(null) }}><AlertDialogContent className="motion-reduce:data-open:animate-none motion-reduce:data-closed:animate-none"><AlertDialogHeader><AlertDialogTitle>Tandai Paid?</AlertDialogTitle><AlertDialogDescription>{payment?.submissionCode} · {payment?.creatorName}. Konfirmasi bahwa pembayaran sudah diselesaikan secara manual. Aksi ini tidak mentransfer uang.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={saving}>Batal</AlertDialogCancel><Button disabled={saving} onClick={async () => {
      if (!payment || saving) return
      setSaving(true)
      try {
        const response = await fetch(`/api/creator-space/review/${payment.id}/payment`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expectedRevision: payment.revision }) })
        const data: { error?: string } = await response.json()
        if (!response.ok) throw new Error(data.error ?? 'Payment gagal dicatat')
        setPayment(null); await load(); toast.success('Payment ditandai Paid')
      } catch (error) { toast.error(error instanceof Error ? error.message : 'Payment belum terkonfirmasi') }
      finally { setSaving(false) }
    }}>{saving ? 'Menyimpan…' : 'Tandai Paid'}</Button></AlertDialogFooter></AlertDialogContent></AlertDialog>
    {importRow && <NewContentSheet key={importRow.id} products={products} picMembers={members} creatorSpaceSource={importRow} onCreated={load} onClose={() => setImportRow(null)} />}
    <Dialog open={history !== null} onOpenChange={(next) => { if (!next) setHistory(null) }}><DialogContent className={cn(theme.space, 'max-h-[85dvh] overflow-y-auto p-6 motion-reduce:data-open:animate-none motion-reduce:data-closed:animate-none sm:max-w-3xl sm:p-8')}><DialogHeader><DialogTitle>Riwayat Kiriman</DialogTitle></DialogHeader>{history && <CreatorSpaceHistoryTimeline history={history} />}</DialogContent></Dialog>
  </div>
}
