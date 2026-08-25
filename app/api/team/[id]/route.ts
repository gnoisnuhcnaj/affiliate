import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { TEAM_MEMBER_TYPES, type TeamMemberType } from '@/db/schema'
import { requireAuth } from '@/lib/api-auth-middleware'
import { deleteTeamMember, updateTeamMember } from '@/lib/api-team'

export const dynamic = 'force-dynamic'

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const denied = await requireAuth()
    if (denied) return denied

    const { id } = await params
    const body = (await request.json().catch(() => null)) as {
      name?: string
      type?: string
      status?: string
      notes?: string | null
    } | null
    if (!body) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400 })

    const updates: Parameters<typeof updateTeamMember>[2] = {}
    if (body.name !== undefined) {
      if (!body.name.trim()) return NextResponse.json({ error: 'Nama wajib diisi' }, { status: 400 })
      updates.name = body.name.trim()
    }
    if (body.type !== undefined) {
      if (!(TEAM_MEMBER_TYPES as readonly string[]).includes(body.type.trim())) {
        return NextResponse.json({ error: 'Tipe harus staff atau agent' }, { status: 400 })
      }
      updates.type = body.type.trim() as TeamMemberType
    }
    if (body.status !== undefined) {
      if (body.status !== 'active' && body.status !== 'inactive') {
        return NextResponse.json({ error: 'Status harus active atau inactive' }, { status: 400 })
      }
      updates.status = body.status
    }
    if (body.notes !== undefined) updates.notes = body.notes?.trim() || null

    const db = await getDbOrThrow()
    await updateTeamMember(db, id, updates)
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Update team member failed:', error)
    return NextResponse.json({ error: 'Failed to update team member' }, { status: 500 })
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const denied = await requireAuth()
    if (denied) return denied

    const { id } = await params
    const db = await getDbOrThrow()
    await deleteTeamMember(db, id)
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Delete team member failed:', error)
    return NextResponse.json({ error: 'Failed to delete team member' }, { status: 500 })
  }
}
