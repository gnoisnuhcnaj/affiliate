import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { getDb } from '@/db'
import { hunts } from '@/db/schema'

export const dynamic = 'force-dynamic'

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const db = await getDb()
  const hunt = (await db.select().from(hunts).where(eq(hunts.id, id)))[0]
  if (!hunt) return NextResponse.json({ error: 'Hunt tidak ditemukan' }, { status: 404 })
  await db.update(hunts).set({ status: 'skipped' }).where(eq(hunts.id, id))
  return NextResponse.json({ ok: true })
}
