'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ArrowUpIcon, ReplyIcon, XIcon, LoaderCircleIcon, ExternalLinkIcon, PlayIcon, Maximize2Icon, GripIcon } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'
import { Drawer as VaulDrawer } from 'vaul'
import { Drawer, DrawerContent, DrawerTitle } from '@/components/ui/drawer'
import { useIsMobile } from '@/hooks/use-mobile'
import { type CreatorSpaceView } from './creator-space-view-toggle'
import { cn } from '@/lib/utils'
import { useCurrentUser } from '@/hooks/use-current-user'
import { hasPagePermission } from '@/lib/pages'
import theme from './creator-space-theme.module.css'
import { BorderTrail } from '@/components/core/border-trail'
import { toast } from 'sonner'
import { DiscussionStatusCard } from './discussion-status-card'
import { CreatorSpaceSwipeReply } from './creator-space-swipe-reply'
import { DrivePreview } from './drive-preview'
import { CreatorSpaceMediaPreview, type CreatorSpacePreviewMedia } from './creator-space-media-preview'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Bubble, BubbleContent } from '@/components/ui/bubble'
import { Message, MessageAvatar, MessageContent, MessageGroup, MessageHeader } from '@/components/ui/message'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from '@/components/ui/input-group'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Badge } from '@/components/reui/badge'
import { businessDayKey } from '@/lib/day-window'
import { discussionClock, discussionDate, formatDiscussionTime } from '@/lib/creator-space-types'
import { drivePreviewUrl, type DiscussionStatusEvent, type DiscussionReply, type DiscussionMessage, type CreatorSpaceSubmissionView } from '@/lib/creator-space-types'

const AUTHOR_COLORS = ['#3b82f6', '#8b5cf6', '#0d9488', '#d97706', '#db2777', '#16a34a'] as const
function authorColor(name: string): string {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)!) >>> 0
  return AUTHOR_COLORS[hash % AUTHOR_COLORS.length]
}

interface Detail {
  revisions: { id: string; sequence: number; driveUrl: string; submittedAt: string; media?: CreatorSpacePreviewMedia[] }[]
  reviews: { messageId: string | null; id: string; revisionId: string; decision: string; reason: string | null; reviewerName: string; occurredAt: string }[]
}
type ReviewAction = (row: CreatorSpaceSubmissionView, decision: 'approved' | 'rejected') => void
export interface DiscussionOpenRequest { submissionId: string; revisionId: string | null; nonce: number }
interface WorkspaceProps { selectionNonce?: number; discussionRequest?: DiscussionOpenRequest | null; onDiscussionRead?: () => void; realtimeVersion?: number; onRevise?: (row: CreatorSpaceSubmissionView) => void; onReview?: ReviewAction; table: ReactNode; kanban?: ReactNode; view?: CreatorSpaceView; onViewChange?: (view: CreatorSpaceView) => void; selected: CreatorSpaceSubmissionView | null; mode: 'staff' | 'creator'; filters?: ReactNode }
export function CreatorSpaceWorkspace({ table, kanban, view = 'table', selectionNonce = 0, selected, mode, filters, onReview, onRevise, discussionRequest, onDiscussionRead, realtimeVersion = 0 }: WorkspaceProps) {
  const isMobile = useIsMobile()
  const mobileBounds = useRef<HTMLDivElement>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [discussionFor, setDiscussionFor] = useState<string | null>(null)
  const selectedId = selected?.id
  useEffect(() => { if (selectedId) setDrawerOpen(true) }, [selectedId, selectionNonce, discussionRequest?.nonce])
  useEffect(() => { if (discussionRequest) setDiscussionFor(discussionRequest.submissionId) }, [discussionRequest])
  const discussionOpen = !!selected && discussionFor === selected.id
  const activeView = view === 'kanban' && kanban ? kanban : table
  // Keyed detail state prevents responses and composer drafts leaking across selections.
  return <div style={{ '--preview-width': 'clamp(340px, calc((100dvh - 240px) * 9 / 16 + 48px), 460px)' } as CSSProperties} className={`grid min-h-[32rem] min-w-0 gap-4 overflow-x-hidden xl:h-[calc(100dvh-120px)] xl:min-h-0 ${discussionOpen ? 'md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_var(--preview-width)_var(--preview-width)]' : 'xl:grid-cols-[minmax(0,1fr)_var(--preview-width)]'}`}>
    <Card className="min-h-0 min-w-0 ring-0 inset-ring-2 inset-ring-foreground/10 md:col-span-full xl:col-span-1 max-md:border-0 max-md:bg-transparent max-md:py-0 max-md:inset-ring-0"><CardContent className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 max-md:gap-3 max-md:px-0">{filters}<div className="flex h-[32rem] min-h-0 min-w-0 flex-1 flex-col overflow-hidden xl:h-auto">{activeView}</div></CardContent></Card>
    {selected && isMobile ? <Drawer open={drawerOpen} onOpenChange={setDrawerOpen} handleOnly={false} shouldScaleBackground={false}><DrawerContent className={cn(theme.space, 'h-[92dvh] data-[vaul-drawer-direction=bottom]:max-h-[92dvh] [&>div:first-child]:hidden')}><VaulDrawer.Handle aria-label="Tarik ke bawah untuk menutup preview" className="mx-auto my-3 shrink-0" /><DrawerTitle className="sr-only">{selected.submissionCode}</DrawerTitle><div ref={mobileBounds} className="relative flex min-h-0 flex-1 flex-col overflow-visible pb-[max(0.75rem,env(safe-area-inset-bottom))]"><SelectedWorkspace key={selected.id} mobile dragBounds={mobileBounds} active={drawerOpen} selected={selected} mode={mode} onReview={onReview} onRevise={onRevise} discussionRequest={discussionRequest} onDiscussionRead={onDiscussionRead} realtimeVersion={realtimeVersion} discussionOpen={discussionOpen} onDiscussionChange={open => setDiscussionFor(open ? selected.id : null)} /></div></DrawerContent></Drawer> : selected ? <SelectedWorkspace discussionRequest={discussionRequest} onDiscussionRead={onDiscussionRead} realtimeVersion={realtimeVersion} key={selected.id} selected={selected} mode={mode} onReview={onReview} onRevise={onRevise} discussionOpen={discussionOpen} onDiscussionChange={(open) => setDiscussionFor(open ? selected.id : null)} /> : <Card className="min-h-0 min-w-0 ring-0 inset-ring-2 inset-ring-foreground/10 max-md:inset-ring-0"><CardContent className="flex h-full min-h-64 items-center justify-center text-muted-foreground">Pilih kiriman pada {view === 'kanban' ? 'papan Kanban' : 'tabel'} untuk membuka preview.</CardContent></Card>}
  </div>
}
function SelectedWorkspace({ selected, mode, discussionOpen, onDiscussionChange, onReview, onRevise, realtimeVersion, discussionRequest, onDiscussionRead, mobile = false, active = true, dragBounds }: { dragBounds?: React.RefObject<HTMLDivElement | null>; mobile?: boolean; active?: boolean; discussionRequest?: DiscussionOpenRequest | null; onDiscussionRead?: () => void; realtimeVersion: number; onRevise?: (row: CreatorSpaceSubmissionView) => void; onReview?: ReviewAction; selected: CreatorSpaceSubmissionView; mode: 'staff' | 'creator'; discussionOpen: boolean; onDiscussionChange: (open: boolean) => void }) {
  const reduceMotion = useReducedMotion()
  const base = mode === 'staff' ? '/api/creator-space/review' : '/api/creator-space/submissions'
  const [detail, setDetail] = useState<Detail | null>(null), [error, setError] = useState('')
  const [revisionId, setRevisionId] = useState('')
  const mounted = useRef(true)
  const requestVersion = useRef(0)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const refresh = useCallback(async (signal?: AbortSignal) => {
    const version = ++requestVersion.current
    try {
      const response = await fetch(`${base}/${selected.id}`, { signal })
      if (!response.ok) throw new Error('Gagal memuat versi kiriman')
      const value: Detail = await response.json()
      if (!mounted.current || signal?.aborted || version !== requestVersion.current) return
      setDetail(value); setRevisionId((before) => value.revisions.some((item) => item.id === before) ? before : value.revisions.at(-1)?.id ?? ''); setError('')
    } catch { if (mounted.current && !signal?.aborted && version === requestVersion.current) setError('Detail kiriman tidak dapat dibaca. Coba Refresh.') }
  }, [base, selected.id])
  useEffect(() => { const controller = new AbortController(); void refresh(controller.signal); const focus = () => void refresh(controller.signal); window.addEventListener('focus', focus); return () => { controller.abort(); window.removeEventListener('focus', focus) } }, [refresh, selected.revision, realtimeVersion])
  const [consumedRequest, setConsumedRequest] = useState<number | null>(null)
  const pendingTarget = detail && discussionRequest?.submissionId === selected.id && consumedRequest !== discussionRequest.nonce
    ? detail.revisions.find((item) => item.id === discussionRequest.revisionId)?.id ?? detail.revisions.at(-1)?.id ?? ''
    : null
  const activeRevisionId = pendingTarget ?? revisionId
  useEffect(() => {
    if (!detail || discussionRequest?.submissionId !== selected.id || consumedRequest === discussionRequest.nonce) return
    setConsumedRequest(discussionRequest.nonce)
    setRevisionId(detail.revisions.find((item) => item.id === discussionRequest.revisionId)?.id ?? detail.revisions.at(-1)?.id ?? '')
  }, [consumedRequest, detail, discussionRequest, selected.id])
  const revision = detail?.revisions.find((item) => item.id === activeRevisionId)
  let preview: string | null = null
  try { if (revision) preview = drivePreviewUrl(revision.driveUrl) } catch { /* Invalid stored links never become arbitrary iframe sources. */ }
  const previewDragged = useRef(false)
  const [playerActive, setPlayerActive] = useState(false)
  const [floatingBounds, setFloatingBounds] = useState({ top: 0, left: 0, right: 200, bottom: 400 })
  const [floatingTop, setFloatingTop] = useState(12)
  useLayoutEffect(() => {
    if (!mobile || !discussionOpen) return
    const measure = () => {
      const host = dragBounds?.current?.getBoundingClientRect()
      setFloatingTop(12 - (host?.top ?? 0))
      setFloatingBounds({ top: 0, left: 0, right: Math.max(0, window.innerWidth - 144), bottom: Math.max(0, window.innerHeight - 236) })
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [mobile, discussionOpen, dragBounds])
  return <>
    <motion.div data-vaul-no-drag={mobile && discussionOpen ? '' : undefined} style={mobile && discussionOpen ? { top: floatingTop, left: 12 } : undefined} animate={mobile && !discussionOpen ? { x: 0, y: 0 } : undefined} drag={mobile && discussionOpen && !playerActive} dragConstraints={floatingBounds} dragMomentum={false} dragElastic={0} onDragStart={() => { previewDragged.current = true }} onDragEnd={() => { requestAnimationFrame(() => { previewDragged.current = false }) }} className={mobile ? discussionOpen ? 'absolute z-50 h-56 w-32 touch-none' : 'flex min-h-0 flex-1 flex-col' : 'contents'}>
    <Card className={cn('min-h-0 min-w-0 w-full max-w-[460px] justify-self-center overflow-y-auto ring-0 inset-ring-2 inset-ring-foreground/10 xl:max-w-none', mobile && 'max-w-none rounded-none border-0 bg-transparent py-0 inset-ring-0', mobile && !discussionOpen && 'flex-1', mobile && discussionOpen && 'relative h-full shrink-0 overflow-hidden rounded-xl p-0 shadow-md')}>
      {mobile && discussionOpen && <>
        {!playerActive && <Button type="button" variant="ghost" aria-label="Perbesar preview dan tutup diskusi" className="absolute inset-0 z-30 h-full w-full p-0" onClick={() => { if (!previewDragged.current) onDiscussionChange(false) }}><span className="sr-only">Perbesar preview</span></Button>}
        <div className="absolute inset-x-0 top-0 z-40 flex items-center justify-between bg-black/60 p-1 text-white">
          <Button type="button" variant="ghost" size="icon-xs" aria-label={playerActive ? 'Geser preview' : 'Aktifkan kontrol video'} title={playerActive ? 'Geser preview' : 'Aktifkan kontrol video Google Drive'} onPointerDown={event => event.stopPropagation()} onClick={() => setPlayerActive(value => !value)}>{playerActive ? <GripIcon /> : <PlayIcon />}</Button>
          <Button type="button" variant="ghost" size="icon-xs" aria-label="Perbesar preview" onPointerDown={event => event.stopPropagation()} onClick={() => { setPlayerActive(false); onDiscussionChange(false) }}><Maximize2Icon /></Button>
        </div>
      </>}
      <CardHeader className={cn('gap-3', mobile && discussionOpen && 'hidden')}>
        <div className="flex min-w-0 items-center justify-between gap-2">
          <span className="min-w-0 break-words font-mono text-xl font-semibold">{selected.submissionCode}</span>
          <Button size="sm" className="shrink-0 bg-blue-400 bg-linear-to-r from-blue-400 to-indigo-400 text-white hover:bg-blue-400 hover:from-blue-500 hover:to-indigo-400 aria-expanded:from-blue-500 aria-expanded:to-indigo-400" aria-expanded={discussionOpen} onClick={() => onDiscussionChange(!discussionOpen)}>Diskusi</Button>
        </div>
        <Tabs value={activeRevisionId} onValueChange={setRevisionId} className="min-w-0 overflow-x-auto pb-1">
          <TabsList variant="line" aria-label="Versi preview">
            {detail?.revisions.map((item) => <TabsTrigger key={item.id} value={item.id} className="relative overflow-hidden transition-colors"><span className="relative z-20">Versi {item.sequence}</span>{item.id === revisionId && (reduceMotion ? <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-[inherit] border-2 border-blue-500" /> : <BorderTrail size={36} className="from-blue-200 via-blue-500 to-blue-200 dark:from-blue-400 dark:via-blue-500 dark:to-blue-700" />)}</TabsTrigger>)}
          </TabsList>
        </Tabs>
      </CardHeader>
      <CardContent className={cn('flex min-h-0 flex-1 flex-col gap-3', mobile && discussionOpen && 'p-0')}>
        {error === 'Detail kiriman tidak dapat dibaca. Coba Refresh.' ? <Button variant="outline" size="sm" aria-label="Coba muat ulang detail kiriman" onClick={() => void refresh()}>Coba lagi</Button> : error && <FieldError>{error}</FieldError>}
        {(preview || revision?.media?.length) ? <div className={cn('relative aspect-[9/16] w-full xl:min-h-0 xl:flex-1 xl:[container-type:size]', mobile && discussionOpen && 'aspect-auto h-full overflow-hidden')}><div className={cn('relative mx-auto aspect-[9/16] w-full xl:w-[min(100cqw,calc(100cqh*9/16))]', mobile && discussionOpen && 'aspect-auto h-full overflow-hidden')}>
          {revision?.media?.length ? <CreatorSpaceMediaPreview key={`${selected.id}:${activeRevisionId}`} title={`Preview ${selected.title} versi ${revision.sequence}`} media={revision.media} /> : <DrivePreview key={`${selected.id}:${activeRevisionId}`} title={`Preview ${selected.title} versi ${revision?.sequence}`} src={preview!} sourceUrl={revision?.driveUrl ?? ''} miniature={mobile && discussionOpen} />}
          <Button asChild size="icon-sm" variant="secondary" className={cn('absolute top-2 right-2', mobile && discussionOpen && 'hidden')}><a href={revision?.driveUrl} target="_blank" rel="noopener noreferrer" aria-label="Buka di Google Drive" title="Buka di Google Drive"><ExternalLinkIcon /></a></Button>
        </div></div> : <p className="text-muted-foreground">{detail ? 'Preview tidak tersedia; periksa link file.' : 'Memuat versi kiriman…'}</p>}
      </CardContent>
    </Card>
    </motion.div>
    {(discussionOpen || mobile) && revision && detail && <div className={cn(mobile ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'contents', mobile && !discussionOpen && 'hidden')}><DiscussionRoom active={active && discussionOpen} onDiscussionRead={onDiscussionRead} realtimeVersion={realtimeVersion} key={revision.id} selected={selected} base={base} revision={revision} detail={detail} onRevise={mode === 'creator' ? onRevise : undefined} onReview={mode === 'staff' ? onReview : undefined} /></div> }
  </>
}

function DiscussionRoom({ selected, base, revision, detail, onReview, onRevise, realtimeVersion, onDiscussionRead, active = true }: { active?: boolean; onDiscussionRead?: () => void; realtimeVersion: number; onRevise?: (row: CreatorSpaceSubmissionView) => void; onReview?: ReviewAction; selected: CreatorSpaceSubmissionView; base: string; revision: Detail['revisions'][number]; detail: Detail }) {
  const isMobile = useIsMobile()
  const { user } = useCurrentUser({ enabled: base.includes('/review') })
  const canSend = !base.includes('/review') || (!!user && hasPagePermission(user, '/creator-space', 'edit'))
  const [messages, setMessages] = useState<DiscussionMessage[]>([]), [cursor, setCursor] = useState<string | null>(null)
  const [text, setText] = useState(''), [attempted, setAttempted] = useState(false), [sending, setSending] = useState(false)
  const [replyTarget, setReplyTarget] = useState<DiscussionReply | null>(null)
  useEffect(() => {
    const guard = (event: Event) => {
      if (!(event instanceof CustomEvent)) return
      const target = event.detail as { submissionId?: string; revisionId?: string }
      if ((text.trim() || replyTarget || sending) && (target.submissionId !== selected.id || target.revisionId !== revision.id)) {
        event.preventDefault()
        toast.info('Draft diskusi masih terbuka. Selesaikan atau kosongkan draft sebelum membuka diskusi lain.')
      }
    }
    window.addEventListener('creator-space-before-discussion-open', guard)
    return () => window.removeEventListener('creator-space-before-discussion-open', guard)
  }, [text, replyTarget, sending, selected.id, revision.id])
  const reduceMotion = useReducedMotion()
  const jumpTarget = useRef<{ id: string; behavior: ScrollBehavior } | null>(null)
  const [jumping, setJumping] = useState(false)
  const timelineRef = useRef<HTMLDivElement>(null)
  const stickToBottom = useRef(false)
  const knownMessages = useRef(new Set<string>())
  const [hasNewMessages, setHasNewMessages] = useState(false)
  const hideDateTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const prependAnchor = useRef<{ height: number; top: number } | null>(null)
  const [scrollDate, setScrollDate] = useState('')
  const [dateVisible, setDateVisible] = useState(false)
  useEffect(() => () => { if (hideDateTimer.current) clearTimeout(hideDateTimer.current) }, [])
  useLayoutEffect(() => {
    const viewport = timelineRef.current, anchor = prependAnchor.current
    if (viewport && stickToBottom.current && !anchor) { viewport.scrollTop = viewport.scrollHeight; stickToBottom.current = false }
    if (!viewport || !anchor) return
    viewport.scrollTop = anchor.top + viewport.scrollHeight - anchor.height
    prependAnchor.current = null
  }, [messages])
  const showScrollDate = () => {
    const viewport = timelineRef.current
    if (!viewport) return
    if (viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 80) setHasNewMessages(false)
    const top = viewport.getBoundingClientRect().top
    const first = [...viewport.querySelectorAll<HTMLElement>('[data-chat-date]')].find((node) => node.getBoundingClientRect().bottom > top)
    if (!first) return
    setScrollDate(first.dataset.chatDate ?? '')
    setDateVisible(true)
    if (hideDateTimer.current) clearTimeout(hideDateTimer.current)
    hideDateTimer.current = setTimeout(() => setDateVisible(false), 1000)
  }
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const sendAttempt = useRef<{ id: string; body: string; revisionId: string; replyToMessageId: string | null } | null>(null)
  const mounted = useRef(true)
  const messagesLoaded = useRef(false)
  const messageRequestVersion = useRef(0)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const loadMessages = useCallback(async (older?: string, signal?: AbortSignal) => {
    const version = ++messageRequestVersion.current
    try {
      const response = await fetch(`${base}/${selected.id}/messages?revisionId=${encodeURIComponent(revision.id)}${older ? `&cursor=${encodeURIComponent(older)}` : ''}`, { signal })
      if (!response.ok) throw new Error('failed')
      const page: { messages: DiscussionMessage[]; nextCursor: string | null } = await response.json()
      if (!mounted.current || signal?.aborted || version !== messageRequestVersion.current) return
      // A reconnect can hide more than one page of new messages. Fetch back to
      // the known window before merging, rather than silently leaving a gap.
      if (!older && messagesLoaded.current && page.messages.length && !page.messages.some((message) => knownMessages.current.has(message.id))) {
        let next = page.nextCursor
        const visited = new Set<string>()
        while (next && !visited.has(next)) {
          visited.add(next)
          const previous = await fetch(`${base}/${selected.id}/messages?revisionId=${encodeURIComponent(revision.id)}&cursor=${encodeURIComponent(next)}`, { signal })
          if (!previous.ok) throw new Error('failed')
          const olderPage: { messages: DiscussionMessage[]; nextCursor: string | null } = await previous.json()
          if (!mounted.current || signal?.aborted || version !== messageRequestVersion.current) return
          page.messages.unshift(...olderPage.messages)
          next = olderPage.nextCursor
          if (olderPage.messages.some((message) => knownMessages.current.has(message.id))) break
        }
      }
      if (older && timelineRef.current) prependAnchor.current = { height: timelineRef.current.scrollHeight, top: timelineRef.current.scrollTop }
      const firstLoad = !messagesLoaded.current
      const viewport = timelineRef.current
      const added = page.messages.some((message) => !knownMessages.current.has(message.id))
      if (!older && added) {
        stickToBottom.current = firstLoad || !!viewport && viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 80
        if (!stickToBottom.current) setHasNewMessages(true)
      }
      page.messages.forEach((message) => knownMessages.current.add(message.id))
      setMessages((before) => older ? [...page.messages, ...before.filter((item) => !page.messages.some((message) => message.id === item.id))] : [...before.filter((item) => !page.messages.some((message) => message.id === item.id)), ...page.messages].sort((a, b) => (a.ordinal ?? 0) - (b.ordinal ?? 0) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))); setCursor((before) => older || firstLoad ? page.nextCursor : before); messagesLoaded.current = true
    } catch { if (mounted.current && !signal?.aborted && !messagesLoaded.current) toast.error('Diskusi tidak dapat dibaca. Coba buka ulang Diskusi.', { id: `discussion-load:${selected.id}:${revision.id}` }) }
  }, [base, selected.id, revision.id])
  const revealMessage = useCallback((id: string, behavior: ScrollBehavior) => {
    const viewport = timelineRef.current
    const node = [...(viewport?.querySelectorAll<HTMLElement>('[data-message-id]') ?? [])].find((item) => item.dataset.messageId === id)
    if (!viewport || !node) return false
    viewport.scrollTo({ top: viewport.scrollTop + node.getBoundingClientRect().top - viewport.getBoundingClientRect().top - viewport.clientHeight / 3, behavior })
    node.focus({ preventScroll: true })
    return true
  }, [])
  useLayoutEffect(() => {
    const target = jumpTarget.current
    if (target && revealMessage(target.id, target.behavior)) jumpTarget.current = null
  }, [messages, revealMessage])
  const jumpToMessage = async (id: string, behavior: ScrollBehavior) => {
    if (jumping || revealMessage(id, behavior)) return
    setJumping(true)
    const version = ++messageRequestVersion.current
    let older = cursor
    const seen = new Set<string>()
    try {
      while (older && !seen.has(older)) {
        seen.add(older)
        const response = await fetch(`${base}/${selected.id}/messages?revisionId=${encodeURIComponent(revision.id)}&cursor=${encodeURIComponent(older)}`)
        if (!response.ok) throw new Error('Pesan asal tidak dapat dimuat')
        const page: { messages: DiscussionMessage[]; nextCursor: string | null } = await response.json()
        if (!mounted.current || version !== messageRequestVersion.current) return
        jumpTarget.current = { id, behavior }
        if (timelineRef.current) prependAnchor.current = { height: timelineRef.current.scrollHeight, top: timelineRef.current.scrollTop }
        setMessages((before) => [...page.messages, ...before.filter((item) => !page.messages.some((message) => message.id === item.id))])
        setCursor(page.nextCursor)
        if (page.messages.some((message) => message.id === id)) return
        older = page.nextCursor
      }
      jumpTarget.current = null
      toast.error('Pesan asal tidak ditemukan di versi ini')
    } catch (error) {
      jumpTarget.current = null
      if (mounted.current) toast.error(error instanceof Error ? error.message : 'Pesan asal tidak dapat dimuat')
    } finally { if (mounted.current) setJumping(false) }
  }
  useEffect(() => { const controller = new AbortController(); void loadMessages(undefined, controller.signal); const focus = () => void loadMessages(undefined, controller.signal); window.addEventListener('focus', focus); return () => { controller.abort(); window.removeEventListener('focus', focus) } }, [loadMessages, selected.revision, realtimeVersion])
  const acknowledgedMessage = useRef<string | null>(null)
  const readCallback = useRef(onDiscussionRead)
  useEffect(() => { readCallback.current = onDiscussionRead }, [onDiscussionRead])
  useEffect(() => {
    const viewport = timelineRef.current
    const newest = messages.at(-1)
    if (!viewport || !newest || jumping || acknowledgedMessage.current === newest.id) return
    const controller = new AbortController()
    let acknowledged = false, inFlight = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const visible = () => {
      if (!active || document.visibilityState !== 'visible' || !document.hasFocus()) return false
      const node = [...viewport.querySelectorAll<HTMLElement>('[data-message-id]')].find((item) => item.dataset.messageId === newest.id)
      const bounds = viewport.getBoundingClientRect(), messageBounds = node?.getBoundingClientRect()
      return !!messageBounds && bounds.height > 0 && bounds.width > 0 && bounds.right > 0 && bounds.left < window.innerWidth && bounds.bottom > 0 && bounds.top < window.innerHeight &&
        messageBounds.bottom <= Math.min(bounds.bottom, window.innerHeight) + 1 && messageBounds.bottom > Math.max(bounds.top, 0) &&
        viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 8
    }
    const check = () => {
      clearTimeout(timer)
      if (acknowledged || inFlight || !visible()) return
      timer = setTimeout(async () => {
        if (!visible()) return
        inFlight = true
        try {
          const response = await fetch(`${base}/${selected.id}/messages/read`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revisionId: revision.id, throughMessageId: newest.id }), signal: controller.signal })
          if (response.ok && !controller.signal.aborted) { acknowledged = true; acknowledgedMessage.current = newest.id; readCallback.current?.() }
        } catch { /* A failed receipt preserves unread state; the next visibility check retries. */ }
        finally { inFlight = false }
      }, 300)
    }
    const observer = new ResizeObserver(check)
    observer.observe(viewport)
    viewport.addEventListener('scroll', check)
    window.addEventListener('focus', check)
    window.addEventListener('scroll', check, true)
    document.addEventListener('visibilitychange', check)
    check()
    return () => { clearTimeout(timer); controller.abort(); observer.disconnect(); viewport.removeEventListener('scroll', check); window.removeEventListener('focus', check); window.removeEventListener('scroll', check, true); document.removeEventListener('visibilitychange', check) }
  }, [messages, jumping, base, selected.id, revision.id, active])
  const sendInFlight = useRef(false)
  const sendMessage = async () => {
    if (!canSend || sendInFlight.current) return

      setAttempted(true); if (!text.trim() || text.trim().length > 2000 || !revision) return
      const body = text.trim(), contextId = revision.id
      if (!sendAttempt.current || sendAttempt.current.body !== body || sendAttempt.current.revisionId !== contextId || sendAttempt.current.replyToMessageId !== (replyTarget?.id ?? null)) sendAttempt.current = { id: crypto.randomUUID(), body, revisionId: contextId, replyToMessageId: replyTarget?.id ?? null }
      const attempt = sendAttempt.current
      sendInFlight.current = true
      setSending(true)
      try { const response = await fetch(`${base}/${selected.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body, revisionId: contextId, requestId: attempt.id, replyToMessageId: attempt.replyToMessageId }) }); if (!response.ok) { const failure: { error?: string } = await response.json().catch(() => ({})); throw new Error(failure.error ?? 'Pesan belum terkonfirmasi. Teks tetap disimpan di form; coba kirim lagi untuk request yang sama.') } if (!mounted.current) return; stickToBottom.current = true; setText(''); setReplyTarget(null); setAttempted(false); sendAttempt.current = null; await loadMessages() }
      catch (error) { if (mounted.current) toast.error(error instanceof Error ? error.message : 'Pesan belum terkonfirmasi. Teks tetap disimpan di form; coba kirim lagi untuk request yang sama.') } finally { sendInFlight.current = false; if (mounted.current) setSending(false) }
  }
  const timeline = [
    ...(detail?.reviews.filter((item) => !item.messageId).map((item) => ({ id: `review:${item.id}`, statusEvent: (item.decision === 'approved' || item.decision === 'rejected' ? { status: item.decision, reason: item.reason } : null) as DiscussionStatusEvent | null, at: item.occurredAt, sequence: detail.revisions.find((value) => value.id === item.revisionId)?.sequence ?? 0, replyTo: null, message: null, senderKey: `review:${item.id}`, name: item.reviewerName, body: `${item.decision === 'approved' ? 'Approve' : 'Reject'}${item.reason ? `: ${item.reason}` : ''}` })) ?? []),
    ...messages.map((item) => ({ id: item.id, statusEvent: item.statusEvent ?? null, at: item.createdAt, sequence: item.sequence, replyTo: item.replyTo, message: item, senderKey: `message:${item.authorKind}:${item.authorName}`, name: item.authorName, body: item.body })),
  ].filter((item) => item.sequence === revision.sequence).sort((a, b) => a.message && b.message ? (a.message.ordinal ?? 0) - (b.message.ordinal ?? 0) || a.at.localeCompare(b.at) || a.id.localeCompare(b.id) : a.at.localeCompare(b.at) || a.id.localeCompare(b.id))
  const messageGroups: (typeof timeline)[] = []
  for (const item of timeline) {
    const last = messageGroups.at(-1)
    if (!item.statusEvent && !last?.[0].statusEvent && last?.[0].senderKey === item.senderKey && last[0].sequence === item.sequence && businessDayKey(last[0].at) === businessDayKey(item.at)) last.push(item)
    else messageGroups.push([item])
  }
  return <Card className={cn('min-h-0 min-w-0 flex-1 ring-0 inset-ring-2 inset-ring-foreground/10', isMobile && 'rounded-none border-0 bg-transparent inset-ring-0')}><CardHeader><div className="flex items-center justify-between gap-2"><CardTitle className="text-xl font-semibold">DISKUSI</CardTitle><span className="text-xl font-semibold">Versi {revision.sequence}</span></div></CardHeader><CardContent className="flex min-h-0 flex-1 flex-col gap-3"><div className="relative min-h-48 flex-1"><div aria-hidden="true" style={{ opacity: dateVisible ? 1 : 0 }} className="pointer-events-none absolute inset-x-0 top-2 z-10 flex justify-center transition-opacity duration-200 motion-reduce:transition-none"><Badge variant="secondary">{scrollDate}</Badge></div><ScrollArea ref={(node) => { timelineRef.current = node?.querySelector<HTMLDivElement>('[data-slot="scroll-area-viewport"]') ?? null }} onScrollCapture={showScrollDate} className="h-full min-h-0 rounded-2xl" aria-label="Timeline diskusi"><div className="flex min-w-0 flex-col gap-4 py-2 pr-4">{cursor && <Button size="sm" variant="outline" onClick={() => void loadMessages(cursor)}>Muat pesan lama</Button>}{messageGroups.map((group) => <MessageGroup key={group[0].id}>{group.map((item, index) => <CreatorSpaceSwipeReply key={item.id} disabled={!canSend || !isMobile || !item.message || !!item.message.statusEvent || sending} onReply={() => { if (!item.message) return; setReplyTarget({ id: item.message.id, body: item.body, authorName: item.name }); textareaRef.current?.focus() }}><Message align={item.message?.isOwn ? 'end' : 'start'} data-message-id={item.message?.id} data-chat-date={discussionDate(item.at)} tabIndex={0}><MessageAvatar>{index === group.length - 1 && <Avatar><AvatarFallback style={{ backgroundColor: authorColor(item.name), color: 'white' }}>{item.name.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join('')}</AvatarFallback></Avatar>}</MessageAvatar><MessageContent className="gap-1">{(item.statusEvent || (index === 0 && item.senderKey.startsWith('message:'))) && <MessageHeader className="group-has-data-[variant=ghost]/message:px-3">{item.name}</MessageHeader>}{item.statusEvent ? <><DiscussionStatusCard event={item.statusEvent} sequence={item.sequence} occurredAt={item.at} /></> : <Bubble align={item.message?.isOwn ? 'end' : 'start'} variant="muted"><BubbleContent className="whitespace-pre-wrap">{item.replyTo && <Button variant="ghost" disabled={jumping} aria-label={`Lihat pesan asal dari ${item.replyTo.authorName}`} style={{ borderLeft: `3px solid ${authorColor(item.replyTo.authorName)}` }} className="mb-2 h-auto w-full justify-start whitespace-normal rounded-md border-0 bg-foreground/5 p-2 text-left shadow-none hover:bg-foreground/10 dark:bg-background/30 dark:hover:bg-background/40 focus-visible:border-transparent focus-visible:ring-1" onClick={event => { if (item.replyTo) void jumpToMessage(item.replyTo.id, reduceMotion || event.detail === 0 ? 'instant' : 'smooth') }}><span className="min-w-0"><span className="block text-xs font-semibold">{item.replyTo.authorName}</span><span className="line-clamp-1 text-xs text-muted-foreground">{item.replyTo.body}</span></span></Button>}<div className="flex items-end gap-2"><span className="min-w-0 flex-1">{item.body}</span><time dateTime={item.at} aria-label={formatDiscussionTime(item.at)} className="shrink-0 translate-y-0.5 text-xs leading-none text-muted-foreground">{discussionClock(item.at)}</time></div></BubbleContent>{canSend && item.message && <Button size="sm" variant="outline" className={`discussion-reply absolute top-0 z-10 h-4 w-fit gap-0.5 px-1 text-[10px] leading-none [&_svg]:size-2.5 ${item.message.isOwn ? '-left-1 -translate-x-full' : '-right-1 translate-x-full'}`} disabled={sending} onClick={() => { setReplyTarget({ id: item.message.id, body: item.body, authorName: item.name }); textareaRef.current?.focus() }}><ReplyIcon aria-hidden="true" className="size-2.5" />Reply</Button>}</Bubble>}</MessageContent></Message></CreatorSpaceSwipeReply>)}</MessageGroup>)}</div></ScrollArea>{hasNewMessages && <Button size="sm" variant="secondary" className="absolute right-3 bottom-3" onClick={event => { timelineRef.current?.scrollTo({ top: timelineRef.current.scrollHeight, behavior: reduceMotion || event.detail === 0 ? 'instant' : 'smooth' }); setHasNewMessages(false) }}>Pesan baru ↓</Button>}</div>
    {((onReview && selected.status === 'need_review' && revision.sequence === selected.latestSequence) || (onRevise && selected.status === 'rejected' && revision.sequence === selected.latestSequence)) && <div data-slot="discussion-actions" className="flex flex-wrap items-center justify-start gap-2">
      {onReview && selected.status === 'need_review' && revision.sequence === selected.latestSequence && <>
        <Button type="button" size="sm" className="bg-success/15 text-green-800 hover:bg-success/25 dark:text-green-200" disabled={sending} onClick={() => onReview(selected, 'approved')}>Approve</Button>
        <Button type="button" size="sm" variant="destructive" disabled={sending} onClick={() => onReview(selected, 'rejected')}>Revise</Button>
      </>}
      {onRevise && selected.status === 'rejected' && revision.sequence === selected.latestSequence && <Button type="button" size="sm" className="bg-warning/15 text-amber-900 hover:bg-warning/25 dark:text-amber-200" disabled={sending} onClick={() => onRevise(selected)}>Kirim link revisi</Button>}
    </div>}
    {canSend && <Field data-invalid={attempted && (!text.trim() || text.trim().length > 2000)}><FieldLabel className="sr-only" htmlFor={`discussion-${selected.id}`}>Pesan diskusi · v{revision?.sequence ?? '—'}</FieldLabel><InputGroup className="grid! grid-cols-[minmax(0,1fr)_auto] rounded-2xl border-border/60 bg-muted/50 has-disabled:opacity-100 has-[textarea:disabled]:opacity-50 has-[[data-slot=input-group-control]:focus-visible]:ring-1">{replyTarget && <InputGroupAddon align="block-start" className="col-span-2 gap-2"><div style={{ borderLeft: `3px solid ${authorColor(replyTarget.authorName)}` }} className="min-w-0 flex-1 rounded-md bg-foreground/5 p-2 dark:bg-background/30"><p className="text-xs font-semibold">{replyTarget.authorName}</p><p className="line-clamp-1 text-xs">{replyTarget.body}</p></div><Button size="icon-sm" variant="ghost" aria-label="Batalkan balasan" disabled={sending} onClick={() => setReplyTarget(null)}><XIcon /></Button></InputGroupAddon>}<InputGroupTextarea ref={textareaRef} id={`discussion-${selected.id}`} placeholder="Tulis pesan…" rows={1} className="min-h-11 max-h-48 min-w-0 px-3 py-3" value={text} disabled={sending} onChange={(event) => setText(event.target.value)} onKeyDown={(event) => {
      if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
      event.preventDefault()
      if (!event.repeat) void sendMessage()
    }} aria-invalid={attempted && (!text.trim() || text.trim().length > 2000)} /><InputGroupAddon align="inline-end" className="self-end p-1.5 has-[>button]:mr-0"><InputGroupButton size="icon-sm" variant="default" className="ml-auto rounded-full" aria-label={sending ? 'Mengirim pesan' : 'Kirim pesan'} title="Kirim pesan" disabled={sending} onClick={() => void sendMessage()}>{sending ? <LoaderCircleIcon className="animate-spin" /> : <ArrowUpIcon />}</InputGroupButton></InputGroupAddon></InputGroup></Field>}</CardContent></Card>
}
