import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { getDbOrThrow } from '@/db'
import { hunts } from '@/db/schema'
import { requireAuth } from '@/lib/api-auth-middleware'

export const dynamic = 'force-dynamic'

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireAuth()
  if (denied) return denied
  const db = await getDbOrThrow()
  const { id } = await params
  const hunt = (await db.select().from(hunts).where(eq(hunts.id, id)))[0]
  if (!hunt) return NextResponse.json({ error: 'Hunt tidak ditemukan' }, { status: 404 })
  await db.update(hunts).set({ status: 'skipped' }).where(eq(hunts.id, id))
  return NextResponse.json({ ok: true })
}
