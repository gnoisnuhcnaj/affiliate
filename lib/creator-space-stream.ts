import 'server-only'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireRoleWithToken } from './api-auth-middleware'
import { SESSION_COOKIE } from './dashboard-auth'
import { freelancerIdentity } from './freelancer-auth'
import { FREELANCER_COOKIE } from './freelancer-session'
import { canAccessPage } from './pages'
import { creatorSpaceListenerReady, subscribeCreatorSpace, type CreatorSpaceChange } from './creator-space-events'

export async function creatorSpaceStream(request: Request, mode: 'staff' | 'creator') {
  const origin = request.headers.get('origin')
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  const jar = await cookies()
  const token = jar.get(mode === 'staff' ? SESSION_COOKIE : FREELANCER_COOKIE)?.value
  const db = await getDbOrThrow()
  const authorize = async (): Promise<{ ownerId: string | null } | null> => {
    if (mode === 'creator') {
      const identity = await freelancerIdentity(db, token)
      return identity ? { ownerId: identity.id } : null
    }
    const gate = await requireRoleWithToken('editor', token, db)
    return gate.ok && canAccessPage(gate.member.allowedPages, gate.role, '/creator-space') ? { ownerId: null } : null
  }
  const principal = await authorize()
  if (!principal) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  let stop: (() => void) | undefined
  let heartbeat: ReturnType<typeof setInterval> | undefined
  let lifetime: ReturnType<typeof setTimeout> | undefined
  let pendingTimer: ReturnType<typeof setTimeout> | undefined
  let closed = false
  let checking = false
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
    try {
      const current = await authorize()
      if (closed) return
      if (!current) { send('access-revoked', {}); close(); return }
      if (change === null) send('resync', {})
      else if (change && (current.ownerId === null || current.ownerId === change.ownerId)) send('change', { submissionId: change.submissionId })
      else if (change === undefined) send(creatorSpaceListenerReady() ? 'heartbeat' : 'unavailable', {})
    } catch { close() }
    finally {
      checking = false
      if (!closed && pending !== undefined) queue()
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
