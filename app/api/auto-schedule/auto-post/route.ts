import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireRole } from '@/lib/api-auth-middleware'
import { getPostnifyClient } from '@/lib/postnify'
import { postnifyConfigured } from '@/lib/postnify'
import { startAutoMain, type PostnifyStageClient } from '@/lib/publication-dispatch'

/**
 * POST /api/auto-schedule/auto-post — dispatch the MAIN post for one row.
 *
 * Accepting the request is what makes work durable, so this returns 202 once
 * the claim and the lock are written, not once a browser timer has been set.
 * Only the main post is dispatched: the provider exposes no comment endpoint,
 * so promising a full two-stage run here would be a lie (see
 * provider-contract-findings.md).
 */

/** Adapt the real client to the small interface the dispatch path needs. */
function stageClient(): PostnifyStageClient | null {
  const client = getPostnifyClient()
  if (!client) return null
  return {
    async submitMain(input) {
      const result = await client.submitPost({
        integrationId: input.integrationId,
        content: input.caption,
        mediaUrls: [],
        scheduledAt: input.scheduledAt,
      })
      return { kind: 'accepted', postId: result.postId }
    },
    async fetchState(postId: string) {
      const state = await client.fetchPostState(postId)
      if (!state) return null
      return {
        state: state.state,
        releaseURL: state.releaseURL,
        // The engine exposes no separate publish timestamp on this route, so
        // none is invented — the stage records 'unknown' precision instead.
        publishedAt: null,
      }
    },
  }
}

export async function POST(request: Request) {
  const auth = await requireRole('editor')
  if (!auth.ok) return auth.response

  const body = (await request.json().catch(() => null)) as
    | { queueId?: unknown; expectedRevision?: unknown }
    | null
  const queueId = typeof body?.queueId === 'string' ? body.queueId : ''
  if (!queueId) return NextResponse.json({ error: 'Baris wajib dipilih' }, { status: 400 })
  const expectedRevision = typeof body?.expectedRevision === 'number' ? body.expectedRevision : undefined

  const engineConfigured = postnifyConfigured()
  const client = stageClient()

  try {
    const db = await getDbOrThrow()
    const result = await startAutoMain(db, queueId, { client: client as PostnifyStageClient, engineConfigured, expectedRevision })
    if (!result.ok) {
      // A refused dispatch is a conflict or a precondition, not a server error:
      // the operator can act on the message.
      const status = /sedang diproses|sudah selesai|sudah berubah/i.test(result.error ?? '') ? 409 : 400
      return NextResponse.json({ error: result.error }, { status })
    }
    return NextResponse.json({ ok: true, stage: result.stage, externalId: result.externalId }, { status: 202 })
  } catch (error) {
    console.error('auto-post failed:', error)
    return NextResponse.json({ error: 'Gagal mengirim postingan' }, { status: 500 })
  }
}
