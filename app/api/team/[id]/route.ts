import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { TEAM_MEMBER_TYPES, type TeamMemberType } from '@/db/schema'
import { requireFounder, requirePagePermission } from '@/lib/api-auth-middleware'
import { archiveTeamMember, listTeamMembers, updateTeamMember } from '@/lib/api-team'
import { hashPassword } from '@/lib/staff-auth'
import { readAuthRuntimeConfig } from '@/lib/auth/runtime-config'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'
import { z } from 'zod'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'no-store' }
const patchSchema = z.object({
  name: z.string().optional(), firstName: z.string().optional(), lastName: z.string().optional(),
  notes: z.string().nullable().optional(), type: z.enum(TEAM_MEMBER_TYPES).optional(),
  status: z.enum(['active', 'inactive']).optional(), canManageAffiliateLinks: z.boolean().optional(),
  password: z.string().min(6).max(256).optional(),
}).strict()

async function protectedTarget(id: string) {
  const db = await getDbOrThrow()
  const target = (await listTeamMembers(db)).find(member => member.id === id)
  return { db, target, founder: target?.accountLevel === 'founder' }
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await requirePagePermission('/team', 'view')
  if (!access.ok) return access.response
  const { id } = await params
  const { target } = await protectedTarget(id)
  if (!target) return NextResponse.json({ error: 'Staff tidak ditemukan' }, { status: 404, headers: noStore })
  return NextResponse.json({ member: target }, { headers: noStore })
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403, headers: noStore })
    const raw = await readAuthJson(request)
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400, headers: noStore })
    const rawBody = raw as Record<string, unknown>
    const parsed = patchSchema.safeParse(rawBody)
    if (!parsed.success) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400, headers: noStore })
    const body = parsed.data

    const founderOnly = body.canManageAffiliateLinks !== undefined || body.password !== undefined
    const needsManage = body.status !== undefined || body.type !== undefined
    const access = founderOnly
      ? await requireFounder()
      : await requirePagePermission('/team', needsManage ? 'manage' : 'edit')
    if (!access.ok) return access.response
    const { id } = await params
    const { db, target, founder: targetIsFounder } = await protectedTarget(id)
    if (!target) return NextResponse.json({ error: 'Staff tidak ditemukan' }, { status: 404, headers: noStore })
    if (targetIsFounder) return NextResponse.json({ error: 'Profil Founder tidak dapat diubah' }, { status: 409, headers: noStore })

    const config = readAuthRuntimeConfig(process.env)
    if (body.password !== undefined && config.provider === 'supabase') {
      return NextResponse.json({ error: 'Gunakan aksi Reset password untuk akun Auth.' }, { status: 400, headers: noStore })
    }

    const updates: Parameters<typeof updateTeamMember>[2] = {}
    if (body.firstName !== undefined || body.lastName !== undefined) {
      updates.firstName = body.firstName
      updates.lastName = body.lastName
    } else if (body.name !== undefined) {
      if (!body.name.trim()) return NextResponse.json({ error: 'Nama wajib diisi' }, { status: 400, headers: noStore })
      updates.name = body.name.trim()
    }
    if (body.notes !== undefined) updates.notes = body.notes?.trim() || null
    if (body.type !== undefined) updates.type = body.type as TeamMemberType
    if (body.status !== undefined) updates.status = body.status
    if (body.canManageAffiliateLinks !== undefined) updates.canManageAffiliateLinks = body.canManageAffiliateLinks
    if (body.password !== undefined) updates.passwordHash = hashPassword(body.password)

    await updateTeamMember(db, id, updates)
    return NextResponse.json({ ok: true }, { headers: noStore })
  } catch (error) {
    console.error('Update team member failed:', error)
    return NextResponse.json({ error: 'Failed to update team member' }, { status: 500, headers: noStore })
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const access = await requirePagePermission('/team', 'manage')
    if (!access.ok) return access.response
    if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403, headers: noStore })
    const { id } = await params
    const { db, target, founder } = await protectedTarget(id)
    if (!target) return NextResponse.json({ error: 'Staff tidak ditemukan' }, { status: 404, headers: noStore })
    if (founder) return NextResponse.json({ error: 'Founder tidak dapat diarsipkan' }, { status: 409, headers: noStore })
    await archiveTeamMember(db, id)
    return NextResponse.json({ ok: true }, { headers: noStore })
  } catch (error) {
    console.error('Archive team member failed:', error)
    return NextResponse.json({ error: 'Failed to archive team member' }, { status: 500, headers: noStore })
  }
}
