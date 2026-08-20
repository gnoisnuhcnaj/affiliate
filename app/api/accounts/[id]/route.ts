import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { type DbConnection, getDbOrThrow } from '@/db'
import { accounts } from '@/db/schema'
import { requireAuth } from '@/lib/api-auth-middleware'

export const dynamic = 'force-dynamic'

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    // Auth check
    const isAuthenticated = await requireAuth(request)
    if (!isAuthenticated) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { id } = await params
    const body = (await request.json().catch(() => null)) as { status?: string; dailyLimit?: number } | null
    if (!body) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400 })
    if (body.status !== undefined && body.status !== 'active' && body.status !== 'paused') {
      return NextResponse.json({ error: 'Status harus active atau paused' }, { status: 400 })
    }

    const updates: Record<string, unknown> = {}
    if (body.status !== undefined) updates.status = body.status
    if (body.dailyLimit !== undefined && body.dailyLimit > 0) updates.dailyLimit = Math.round(Math.min(Math.max(1, body.dailyLimit), 250))

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ ok: true })
    }

    const db = await getDbOrThrow()
    if (!db) throw new Error('Database not available')

    const typedDb = db as DbConnection
    await typedDb.update(accounts).set(updates).where(eq(accounts.id, id))
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Update account failed:', error)
    return NextResponse.json({ error: 'Failed to update account' }, { status: 500 })
  }
}
