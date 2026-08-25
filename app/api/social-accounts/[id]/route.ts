import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { HANDLED_BY, SOCIAL_PLATFORMS, type SocialPlatform } from '@/db/schema'
import { requireAuth } from '@/lib/api-auth-middleware'
import { deleteSocialAccount, updateSocialAccount } from '@/lib/api-social-accounts'

export const dynamic = 'force-dynamic'

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const denied = await requireAuth()
    if (denied) return denied

    const { id } = await params
    const body = (await request.json().catch(() => null)) as {
      name?: string
      platform?: string
      handledBy?: string
      status?: string
      notes?: string | null
    } | null
    if (!body) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400 })

    const updates: Parameters<typeof updateSocialAccount>[2] = {}
    if (body.name !== undefined) {
      if (!body.name.trim()) return NextResponse.json({ error: 'Nama wajib diisi' }, { status: 400 })
      updates.name = body.name.trim()
    }
    if (body.platform !== undefined) {
      if (!(SOCIAL_PLATFORMS as readonly string[]).includes(body.platform.trim())) {
        return NextResponse.json({ error: 'Platform tidak dikenal' }, { status: 400 })
      }
      updates.platform = body.platform.trim() as SocialPlatform
    }
    if (body.handledBy !== undefined) {
      if (!(HANDLED_BY as readonly string[]).includes(body.handledBy.trim())) {
        return NextResponse.json({ error: 'Penangan harus agent atau staff' }, { status: 400 })
      }
      updates.handledBy = body.handledBy.trim() as 'agent' | 'staff'
    }
    if (body.status !== undefined) {
      if (body.status !== 'active' && body.status !== 'paused') {
        return NextResponse.json({ error: 'Status harus active atau paused' }, { status: 400 })
      }
      updates.status = body.status
    }
    if (body.notes !== undefined) updates.notes = body.notes?.trim() || null

    const db = await getDbOrThrow()
    await updateSocialAccount(db, id, updates)
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Update social account failed:', error)
    return NextResponse.json({ error: 'Failed to update social account' }, { status: 500 })
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const denied = await requireAuth()
    if (denied) return denied

    const { id } = await params
    const db = await getDbOrThrow()
    const result = await deleteSocialAccount(db, id)
    if (!result.ok) {
      return NextResponse.json(
        { error: `Akun ini dipakai ${result.usedBy} unggahan — hapus unggahannya dulu` },
        { status: 409 },
      )
    }
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Delete social account failed:', error)
    return NextResponse.json({ error: 'Failed to delete social account' }, { status: 500 })
  }
}
