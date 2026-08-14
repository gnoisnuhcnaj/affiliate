import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { getDb } from '@/db'
import { tasks } from '@/db/schema'

export const dynamic = 'force-dynamic'

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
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
}
