import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { accounts } from '@/db/schema'

export const dynamic = 'force-dynamic'

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = (await request.json().catch(() => null)) as { status?: 'active' | 'paused'; dailyLimit?: number } | null
  if (!body) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400 })

  const updates: Record<string, unknown> = {}
  if (body.status !== undefined) updates.status = body.status
  if (body.dailyLimit !== undefined && body.dailyLimit > 0) updates.dailyLimit = Math.min(body.dailyLimit, 250)

  await db.update(accounts).set(updates).where(eq(accounts.id, id))
  return NextResponse.json({ ok: true })
}
