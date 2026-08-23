import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { getDbOrThrow } from '@/db'
import { affiliateAccounts } from '@/db/schema'
import { requireAuth } from '@/lib/api-auth-middleware'
import { deleteAffiliateAccount } from '@/lib/api-affiliate-accounts'

export const dynamic = 'force-dynamic'

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const denied = await requireAuth()
    if (denied) return denied

    const { id } = await params
    const body = (await request.json().catch(() => null)) as { status?: string; name?: string; notes?: string | null } | null
    if (!body) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400 })
    if (body.status !== undefined && body.status !== 'active' && body.status !== 'paused') {
      return NextResponse.json({ error: 'Status harus active atau paused' }, { status: 400 })
    }

    const updates: Record<string, unknown> = {}
    if (body.status !== undefined) updates.status = body.status
    if (body.name !== undefined && body.name.trim()) updates.name = body.name.trim()
    if (body.notes !== undefined) updates.notes = body.notes?.trim() || null
    if (Object.keys(updates).length === 0) return NextResponse.json({ ok: true })

    const db = await getDbOrThrow()
    await db.update(affiliateAccounts).set(updates).where(eq(affiliateAccounts.id, id))
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Update affiliate account failed:', error)
    return NextResponse.json({ error: 'Failed to update affiliate account' }, { status: 500 })
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const denied = await requireAuth()
    if (denied) return denied

    const { id } = await params
    const db = await getDbOrThrow()
    const deletedLinkCount = await deleteAffiliateAccount(db, id)
    return NextResponse.json({ ok: true, deletedLinkCount })
  } catch (error) {
    console.error('Delete affiliate account failed:', error)
    return NextResponse.json({ error: 'Failed to delete affiliate account' }, { status: 500 })
  }
}
