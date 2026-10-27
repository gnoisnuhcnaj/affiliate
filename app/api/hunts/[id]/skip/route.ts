import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { getDbOrThrow } from '@/db'
import { hunts } from '@/db/schema'
import { requirePagePermission } from '@/lib/api-auth-middleware'

export const dynamic = 'force-dynamic'

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePagePermission('/hunting', 'edit')
  if (!auth.ok) return auth.response
  const db = await getDbOrThrow()
  const { id } = await params
  const hunt = (await db.select().from(hunts).where(eq(hunts.id, id)))[0]
  if (!hunt) return NextResponse.json({ error: 'Hunt tidak ditemukan' }, { status: 404 })
  await db.update(hunts).set({ status: 'skipped' }).where(eq(hunts.id, id))
  return NextResponse.json({ ok: true })
}
