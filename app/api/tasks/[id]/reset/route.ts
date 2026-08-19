import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { getDb } from '@/db'
import { tasks } from '@/db/schema'
import { requireAuth, withAuthAndErrorHandling } from '@/lib/api-auth-middleware'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    // Auth check
    const isAuthenticated = await requireAuth(request)
    if (!isAuthenticated) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { id } = await params
    const db = await getDb()
    const task = (await db.select().from(tasks).where(eq(tasks.id, id)))[0]
    if (!task) return NextResponse.json({ error: 'Task tidak ditemukan' }, { status: 404 })
    if (task.status !== 'failed') {
      return NextResponse.json({ error: 'Hanya task gagal yang bisa di-reset' }, { status: 409 })
    }

    await db
      .update(tasks)
      .set({ status: 'pending', failureReason: null, completedAt: null, accountId: null, assignedAt: null })
      .where(eq(tasks.id, id))
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Reset task failed:', error)
    return NextResponse.json({ error: 'Failed to reset task' }, { status: 500 })
  }
}
