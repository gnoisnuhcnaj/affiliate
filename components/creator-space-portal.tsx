'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { DiscussionNotifications } from './discussion-notifications'
import { cn } from '@/lib/utils'
import theme from './creator-space-theme.module.css'
import { useRouter } from 'next/navigation'
import { useDiscussionTarget } from '@/hooks/use-discussion-target'
import { useCreatorSpaceEvents } from '@/hooks/use-creator-space-events'
import { CreatorSpaceConnectionBadge, CreatorSpaceSubmitFeedback, CREATOR_SPACE_SUBMIT_SUCCESS_DIALOG_CLASS, type CreatorSpaceSubmitFeedbackStatus } from './creator-space-submit-feedback'
import { toast } from 'sonner'
import { useTable } from '@tanstack/react-table'
import { usePersistentColumnSizing } from '@/hooks/use-persistent-column-sizing'
import { DataGrid, DataGridContainer, dataGridFeatures } from '@/components/reui/data-grid/data-grid'
import { DataGridTableVirtual } from '@/components/reui/data-grid/data-grid-table-virtual'
import { DataGridScrollArea } from '@/components/reui/data-grid/data-grid-scroll-area'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { NewActionButton } from '@/components/new-action-button'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Field, FieldGroup, FieldLabel, FieldError } from '@/components/ui/field'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { type CreatorSpaceSubmissionView } from '@/lib/creator-space-types'
import { changedCreatorMediaLinks, parseCreatorSpaceMediaLinks, type CreatorSpaceMediaFormat } from '@/lib/creator-space-media-links'
import { CreatorSpaceMediaLinkFields } from './creator-space-media-link-fields'
import { useCreatorLinkValidation } from '@/hooks/use-creator-link-validation'
import { CreatorSpaceHistoryTimeline, type CreatorSpaceHistory as History } from './creator-space-history-timeline'
import { CreatorSpaceTableSelection } from './creator-space-table-selection'
import { CreatorSpaceKanban } from './creator-space-kanban'
import { CreatorSpaceListFilters } from './creator-space-list-filters'
import { creatorSpaceColumns } from './creator-space-columns'
import { CreatorSpaceWorkspace, type DiscussionOpenRequest } from './creator-space-workspace'
import { type CreatorSpaceView } from './creator-space-view-toggle'
import { matchesCreatorSpaceViewFilters, type CreatorSpaceViewFilter } from '@/lib/creator-space-view-filters'
export function CreatorSpacePortal({ name, preferenceUserId }: { name: string; preferenceUserId?: string }) {
  const router = useRouter()
  const realtime = useCreatorSpaceEvents('creator')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [rows, setRows] = useState<CreatorSpaceSubmissionView[]>([]), [brands, setBrands] = useState<string[]>([]), [error, setError] = useState(false)
  const [view, setView] = useState<CreatorSpaceView>('table')
  const [selectionNonce, setSelectionNonce] = useState(0)
  const [discussionRequest, setDiscussionRequest] = useState<DiscussionOpenRequest | null>(null)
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
  const [search, setSearch] = useState(''), [filters, setFilters] = useState<CreatorSpaceViewFilter[]>([])
  useDiscussionTarget(useCallback(target => { setFilters([]); setSearch(''); setSelectedId(target.submissionId); setDiscussionRequest(before => ({ ...target, nonce: (before?.nonce ?? 0) + 1 })) }, []))
  const [open, setOpen] = useState(false), [editing, setEditing] = useState<CreatorSpaceSubmissionView | null>(null), [history, setHistory] = useState<History | null>(null)
  const [editMode, setEditMode] = useState<'edit' | 'revise'>('edit')
  const [brand, setBrand] = useState('')
  const [mediaLinks, setMediaLinks] = useState<string[]>([''])
  const [attempted, setAttempted] = useState(false), [saving, setSaving] = useState(false)
  const [submitStatus, setSubmitStatus] = useState<CreatorSpaceSubmitFeedbackStatus>('idle')
  const [submitError, setSubmitError] = useState('')
  const [retryAvailable, setRetryAvailable] = useState(false)
  const submitInFlight = useRef(false)
  const listRequest = useRef(0)
  const resetSubmitState = useCallback(() => {
    setSubmitStatus('idle')
    setSubmitError('')
    setRetryAvailable(false)
  }, [])
  const openNewSubmission = useCallback(() => {
    resetSubmitState()
    setEditing(null)
    setBrand('')
    setMediaLinks([''])
    setAttempted(false)
    setOpen(true)
  }, [resetSubmitState])
  const closeSubmission = useCallback(() => {
    if (saving) return
    setOpen(false)
    setMediaLinks([''])
    setAttempted(false)
    // Keep feedback and its surface stable until the dialog finishes exiting.
    // Opening a new submission or revision resets them before the next entry.
  }, [saving])
  const handleDialogOpenChange = useCallback((next: boolean) => {
    if (saving) return
    if (next) {
      setOpen(true)
      return
    }
    closeSubmission()
  }, [closeSubmission, saving])
  const previousLinks = editing && editMode === 'revise' ? editing.mediaLinks ?? [editing.driveUrl] : undefined
  const changedSlides = previousLinks ? changedCreatorMediaLinks(mediaLinks, previousLinks) : undefined
  const revisionUnchanged = !!previousLinks && previousLinks.length === mediaLinks.length && !changedSlides?.some(Boolean)
  const linkValidation = useCreatorLinkValidation(open && submitStatus === 'idle' ? mediaLinks : [], 'auto', editing?.id)
  const mediaFormat: CreatorSpaceMediaFormat | undefined = mediaLinks.length > 1 ? 'carousel' : linkValidation.states[0]?.kind === 'video' ? 'reel' : linkValidation.states[0]?.kind === 'photo' ? 'single_photo' : undefined
  let driveError = ''
  try { parseCreatorSpaceMediaLinks('auto', mediaLinks) } catch (error) { driveError = error instanceof Error ? error.message : 'Link media tidak valid' }
  const submitStatusVisible = submitStatus !== 'idle'
  const load = useCallback(async () => { const version = ++listRequest.current; try { const all: CreatorSpaceSubmissionView[] = []; for (let offset = 0; ; offset += 100) { const response = await fetch(`/api/creator-space/submissions?offset=${offset}`); if (response.status === 401) { router.replace('/creator-space/login'); return } if (!response.ok) throw new Error('failed'); const data: { submissions: CreatorSpaceSubmissionView[] } = await response.json(); all.push(...data.submissions); if (data.submissions.length < 100) break } if (version !== listRequest.current) return; setRows(all); const options = await fetch('/api/creator-space/brands'); if (!options.ok) throw new Error('failed'); const choices: { brands: string[] } = await options.json(); if (version !== listRequest.current) return; setBrands(choices.brands); setError(false) } catch { if (version === listRequest.current) setError(true) } }, [router])
  useEffect(() => { void load(); return () => { listRequest.current++ } }, [load, realtime.update])
  const submit = useCallback(async () => {
    if (submitInFlight.current) return
    setAttempted(true)
    if (driveError || !brand || !linkValidation.allValid || revisionUnchanged) return
    submitInFlight.current = true
    setSaving(true)
    setRetryAvailable(false)
    setSubmitStatus('checking')
    setSubmitError('')
    try {
      const response = await fetch(editing ? `/api/creator-space/submissions/${editing.id}` : '/api/creator-space/submissions', { method: editing ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(editing ? { brand, mediaLinks, mediaFormat: 'auto', expectedRevision: editing.revision, mode: editMode } : { brand, mediaLinks, mediaFormat: 'auto' }) })
      const data: { error?: string } = await response.json()
      if (!response.ok) throw new Error(data.error ?? 'Gagal menyimpan')
      setSubmitStatus('success')
      void load()
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Gagal menyimpan')
      setSubmitStatus('error')
    } finally {
      submitInFlight.current = false
      setSaving(false)
    }
  }, [brand, driveError, editing, editMode, load, mediaLinks, linkValidation.allValid, revisionUnchanged])
  const revise = useCallback((row: CreatorSpaceSubmissionView) => {
    if (row.status === 'approved') return
    resetSubmitState()
    setEditing(row)
    setEditMode('revise')
    setBrand(row.brand)
    setMediaLinks(row.mediaLinks ?? [row.driveUrl])
    setAttempted(false)
    setOpen(true)
  }, [resetSubmitState])
  const edit = useCallback((row: CreatorSpaceSubmissionView) => {
    if (row.status === 'approved') return
    resetSubmitState()
    setEditing(row)
    setEditMode('edit')
    setBrand(row.brand)
    setMediaLinks(row.mediaLinks ?? [row.driveUrl])
    setAttempted(false)
    setOpen(true)
  }, [resetSubmitState])
  const showHistory = useCallback(async (id: string) => { try { const response = await fetch(`/api/creator-space/submissions/${id}`); if (!response.ok) throw new Error('failed'); setHistory(await response.json() as History) } catch { toast.error('Riwayat tidak dapat dibuka') } }, [])
  useEffect(() => {
    if (!open || (submitStatus !== 'success' && submitStatus !== 'error')) return
    const timer = setTimeout(() => {
      if (submitStatus === 'success') {
        setOpen(false)
        return
      }
      setMediaLinks(before => before.map(() => ''))
      setAttempted(false)
      setSubmitError('')
      setRetryAvailable(true)
      setSubmitStatus('idle')
    }, submitStatus === 'success' ? 1400 : 3000)
    return () => clearTimeout(timer)
  }, [open, submitStatus])
  const columns = useMemo(() => creatorSpaceColumns({ onOpenDiscussion: openDiscussion, onSelect: selectSubmission, onHistory: showHistory, onRevise: revise, onEdit: edit, owner: true }), [showHistory, revise, edit, openDiscussion, selectSubmission])
  const filtered = useMemo(() => rows.filter((row) => matchesCreatorSpaceViewFilters(row, filters) && `${row.submissionCode} ${row.title} ${row.brand}`.toLowerCase().includes(search.toLowerCase())), [rows, search, filters])
  const { columnSizing, onColumnSizingChange } = usePersistentColumnSizing('creator-space', preferenceUserId)
  const table = useTable({ features: dataGridFeatures, data: filtered, columns, onColumnSizingChange, state: { columnSizing, columnPinning: { start: ['status'], end: [] } }, manualPagination: true, getRowId: (row: CreatorSpaceSubmissionView) => row.id })
  return <div className={cn(theme.space, 'relative flex flex-col gap-4')}><DiscussionNotifications mode="creator" /><header className="flex items-center justify-between gap-3 md:pr-40"><div className="flex flex-wrap items-center gap-3"><h1 className="text-2xl font-bold">Creator Space</h1><CreatorSpaceConnectionBadge connection={realtime.connection} /></div><Avatar className="shrink-0 md:hidden" aria-label={name}><AvatarFallback>{name.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join('')}</AvatarFallback></Avatar></header>
    {error && <FieldError>Gagal memuat kiriman.</FieldError>}<CreatorSpaceWorkspace selectionNonce={selectionNonce} discussionRequest={discussionRequest} onDiscussionRead={load} realtimeVersion={realtime.update} onRevise={revise} view={view} onViewChange={setView} filters={<CreatorSpaceListFilters label={<div className="flex min-w-0 items-center justify-between gap-3"><span className="min-w-0 truncate text-xl font-bold" aria-label="Creator aktif">{name}</span><NewActionButton className="shrink-0 md:absolute md:top-0 md:right-0" onClick={openNewSubmission}>+ New Content</NewActionButton></div>} search={search} onSearchChange={setSearch} filters={filters} onFiltersChange={setFilters} mode="creator" view={view} onViewChange={setView} />} mode="creator" selected={filtered.find((row) => row.id === selectedId) ?? null} table={<DataGrid tableLayout={{ width: 'fixed', columnsResizable: true, columnsMovable: true, columnsVisibility: true, columnsPinnable: true, headerSticky: true }} table={table} recordCount={filtered.length} onRowClick={(row) => selectSubmission(row.id)}><Card className="h-full min-h-0 w-full flex-1 border border-border p-0"><CreatorSpaceTableSelection selectedId={filtered.some((row) => row.id === selectedId) ? selectedId : null}><DataGridContainer className="min-h-0 flex-1 [&>div]:h-full"><DataGridScrollArea className="h-full w-full" viewportClassName="overscroll-contain"><DataGridTableVirtual /></DataGridScrollArea></DataGridContainer></CreatorSpaceTableSelection></Card></DataGrid>} kanban={<CreatorSpaceKanban rows={filtered} selectedId={filtered.some((row) => row.id === selectedId) ? selectedId : null} onSelect={selectSubmission} onHistory={showHistory} onOpenDiscussion={openDiscussion} error={error} onRetry={load} />} />    <Dialog open={open} onOpenChange={handleDialogOpenChange}><DialogContent showCloseButton={!saving} className={cn('max-h-[90dvh] overflow-y-auto motion-reduce:data-open:animate-none motion-reduce:data-closed:animate-none', submitStatus === 'success' && CREATOR_SPACE_SUBMIT_SUCCESS_DIALOG_CLASS)}><DialogHeader className={submitStatusVisible ? 'sr-only' : undefined}><DialogTitle>{editing ? 'Edit Content' : 'New Content'}</DialogTitle></DialogHeader>{submitStatusVisible ? <CreatorSpaceSubmitFeedback status={submitStatus} errorMessage={submitError} /> : <FieldGroup>
      <FieldGroup className="grid grid-cols-2 items-start gap-3">
        <Field className="min-w-0" data-invalid={attempted && !brand}><FieldLabel>Brand</FieldLabel><Select value={brand} onValueChange={setBrand}><SelectTrigger className="w-full min-w-0" aria-invalid={attempted && !brand}><SelectValue placeholder="Pilih brand" /></SelectTrigger><SelectContent><SelectGroup>{brands.map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectGroup></SelectContent></Select>{attempted && !brand && <FieldError>Brand wajib dipilih.</FieldError>}</Field>
        <Field className="min-w-0"><FieldLabel htmlFor="submission-auto-format">Format</FieldLabel><Input id="submission-auto-format" disabled placeholder="Auto" value={mediaFormat === 'single_photo' ? 'Single Photo' : mediaFormat === 'reel' ? 'Reel' : mediaFormat === 'carousel' ? 'Carousel' : ''} /></Field>
      </FieldGroup>
      <CreatorSpaceMediaLinkFields format={mediaFormat} automatic links={mediaLinks} attempted={attempted} onLinksChange={setMediaLinks} validation={linkValidation.states} changedSlides={changedSlides} />
      {previousLinks && <p className="text-sm text-muted-foreground">Ganti hanya link slide yang perlu direvisi dengan file Drive baru. Minimal satu link harus berubah; jangan menimpa file lama.</p>}
      <div className="flex justify-end gap-2"><Button disabled={saving || !brand || !!driveError || !linkValidation.allValid || revisionUnchanged} onClick={() => { void submit() }}>{saving ? 'Mengirim…' : retryAvailable ? 'Retry' : 'Kirim'}</Button></div>
    </FieldGroup>}</DialogContent></Dialog>
    <Dialog open={history !== null} onOpenChange={(next) => { if (!next) setHistory(null) }}><DialogContent className={cn(theme.space, 'max-h-[85dvh] overflow-y-auto p-6 motion-reduce:data-open:animate-none motion-reduce:data-closed:animate-none sm:max-w-3xl sm:p-8')}><DialogHeader><DialogTitle>Riwayat Kiriman</DialogTitle></DialogHeader>{history && <CreatorSpaceHistoryTimeline history={history} />}</DialogContent></Dialog>
  </div>
}
