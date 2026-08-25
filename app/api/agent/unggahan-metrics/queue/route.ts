import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { verifyAgentAuth } from '@/lib/api-auth'
import { listQueuedRefresh } from '@/lib/api-unggahan-metrics'

export const dynamic = 'force-dynamic'

/** Pull the Unggahan currently queued for engagement measurement. */
export async function GET(request: Request) {
  try {
    if (!verifyAgentAuth(request)) {
      return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
    }
    const url = new URL(request.url)
    const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 20) || 20, 1), 100)
    const db = await getDbOrThrow()
    const queued = (await listQueuedRefresh(db)).slice(0, limit)
    return NextResponse.json({ queue: queued })
  } catch (error) {
    console.error('GET /api/agent/unggahan-metrics/queue error:', error)
    return NextResponse.json({ error: 'Failed to fetch metrics queue' }, { status: 500 })
  }
}
