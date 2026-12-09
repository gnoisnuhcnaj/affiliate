import 'server-only'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermissionWithToken } from './api-auth-middleware'
import { SESSION_COOKIE } from './dashboard-auth'
import { creatorPortalIdentity } from './creator-portal-auth'
import { CREATOR_PORTAL_COOKIE } from './creator-portal-session'
import { sameOriginMutation } from './auth/request-security'
import { discussionNotifications } from './discussion-followers'
import { creatorSpaceListenerReady, subscribeCreatorSpace, type CreatorSpaceChange } from './creator-space-events'

export async function creatorSpaceStream(request: Request, mode: 'staff' | 'creator') {
  const origin = request.headers.get('origin')
  if ((origin && !sameOriginMutation(request)) || request.headers.get('sec-fetch-site') === 'cross-site') return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  const jar = await cookies()
  const token = jar.get(mode === 'staff' ? SESSION_COOKIE : CREATOR_PORTAL_COOKIE)?.value
  const db = await getDbOrThrow()
  const authorize = async (): Promise<{ ownerId: string | null; staffId?: string } | null> => {
    if (mode === 'creator') {
      const identity = await creatorPortalIdentity(db, token)
      return identity ? { ownerId: identity.id } : null
    }
    const gate = await requirePagePermissionWithToken('/creator-space', 'view', token, db)
    if (!gate.ok && gate.response.status >= 500) throw new Error('auth_unavailable')
    return gate.ok ? { ownerId: null, staffId: gate.member.id } : null
  }
  let principal: { ownerId: string | null; staffId?: string } | null
  try {
    principal = await authorize()
  } catch {
    return NextResponse.json({ error: 'Layanan autentikasi tidak tersedia' }, { status: 503 })
  }
  if (!principal) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  let stop: (() => void) | undefined
  let heartbeat: ReturnType<typeof setInterval> | undefined
  let lifetime: ReturnType<typeof setTimeout> | undefined
  let pendingTimer: ReturnType<typeof setTimeout> | undefined
  let closed = false
  let checking = false
  const messageIds = new Set<string>()
  let pending: CreatorSpaceChange | null | undefined
  let controller: ReadableStreamDefaultController<Uint8Array> | undefined
  const cleanup = () => {
    if (closed) return
    closed = true
    stop?.(); stop = undefined
    clearInterval(heartbeat); clearTimeout(lifetime); clearTimeout(pendingTimer)
    request.signal.removeEventListener('abort', close)
  }
  const close = () => { cleanup(); try { controller?.close() } catch { /* Already cancelled. */ } }
  const send = (event: string, data: object) => {
    if (closed || !controller) return
    if ((controller.desiredSize ?? 0) <= 0) { close(); return }
    controller.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
  }
  const flush = async () => {
    if (closed || checking) return
    checking = true
    const change = pending; pending = undefined
    const batch = [...messageIds]; messageIds.clear()
    try {
      const current = await authorize()
      if (closed) return
      if (!current) { send('access-revoked', {}); close(); return }
      if (batch.length && (current.ownerId || current.staffId)) {
        const viewer = current.ownerId ? { kind: 'creator' as const, id: current.ownerId } : { kind: 'staff' as const, id: current.staffId! }
        const notifications = await discussionNotifications(db, batch, viewer)
        const fresh = await authorize()
        if (!fresh || fresh.ownerId !== current.ownerId || fresh.staffId !== current.staffId) { send('access-revoked', {}); close(); return }
        for (const notification of notifications) send('discussion-message', notification)
      }
      if (change === null) send('resync', {})
      else if (change && (current.ownerId === null || current.ownerId === change.ownerId)) send('change', { submissionId: change.submissionId })
      else if (change === undefined) send(creatorSpaceListenerReady() ? 'heartbeat' : 'unavailable', {})
    } catch { close() }
    finally {
      checking = false
      if (!closed && (pending !== undefined || messageIds.size)) queue()
    }
  }
  const queue = () => {
    if (pendingTimer || closed) return
    pendingTimer = setTimeout(() => { pendingTimer = undefined; void flush() }, 100)
  }
  const stream = new ReadableStream<Uint8Array>({
    async start(value) {
      controller = value
      request.signal.addEventListener('abort', close, { once: true })
      if (request.signal.aborted) { close(); return }
      try {
        const unsubscribe = await subscribeCreatorSpace((event) => {
          if (closed || (event && principal.ownerId !== null && event.ownerId !== principal.ownerId)) return
          if (event && 'kind' in event && event.kind === 'message' && 'messageId' in event && typeof event.messageId === 'string') {
            if (messageIds.size >= 100) { messageIds.clear(); pending = null }
            else messageIds.add(event.messageId)
            queue(); return
          }
          if (event === null) messageIds.clear()
          // Multiple different changes in a burst collapse to a scoped snapshot resync.
          pending = pending === undefined ? event : null
          queue()
        })
        if (closed) { unsubscribe(); return }
        stop = unsubscribe
        pending = null; queue()
        heartbeat = setInterval(() => { if (pending === undefined) void flush() }, 15_000)
        lifetime = setTimeout(close, 5 * 60_000)
      } catch { send('unavailable', {}); close() }
    },
    cancel() { cleanup() },
  }, { highWaterMark: 16 })
  return new Response(stream, { headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'private, no-cache, no-transform', 'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff' } })
}
