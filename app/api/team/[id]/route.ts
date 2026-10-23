import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { TEAM_MEMBER_TYPES, type StaffRole, type TeamMemberType } from '@/db/schema'
import { requireRole } from '@/lib/api-auth-middleware'
import { archiveTeamMember, updateTeamMember, usernameTaken, validateStaffCredentials } from '@/lib/api-team'
import { hashPassword, isValidPassword, isValidUsername, normalizeUsername } from '@/lib/staff-auth'
import { readAuthRuntimeConfig } from '@/lib/auth/runtime-config'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'
import { principalMappings } from '@/lib/auth/enrollment-guard'
import { z } from 'zod'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'no-store' }
const patchSchema = z.object({
  name: z.string().optional(), firstName: z.string().optional(), lastName: z.string().optional(),
  type: z.string().optional(), status: z.string().optional(), notes: z.string().nullable().optional(),
  username: z.string().optional(), password: z.string().optional(), role: z.string().optional(),
  allowedPages: z.array(z.string()).nullable().optional(), canManageAffiliateLinks: z.boolean().optional(),
  email: z.string().optional(), emailOwnershipConfirmed: z.boolean().optional(),
}).strict()

/**
 * Staff management is admin-only (ADR-0010). PATCH accepts the generic member
 * fields plus admin-only credential fields: username, password (plaintext in,
 * hashed before store), role. `username: ""` clears the credentials entirely
 * (both username and password hash go NULL).
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireRole('admin')
    if (!auth.ok) return auth.response

    const { id } = await params
    if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403, headers: noStore })
    const parsed = patchSchema.safeParse(await readAuthJson(request))
    if (!parsed.success) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400, headers: noStore })
    const body = parsed.data

    const updates: Parameters<typeof updateTeamMember>[2] = {}
    if (body.firstName !== undefined || body.lastName !== undefined) {
      updates.firstName = body.firstName
      updates.lastName = body.lastName
    } else if (body.name !== undefined) {
      if (!body.name.trim()) return NextResponse.json({ error: 'Nama wajib diisi' }, { status: 400, headers: noStore })
      updates.name = body.name.trim()
    }
    if (body.type !== undefined) {
      if (!(TEAM_MEMBER_TYPES as readonly string[]).includes(body.type.trim())) {
        return NextResponse.json({ error: 'Tipe harus human atau agent' }, { status: 400, headers: noStore })
      }
      updates.type = body.type.trim() as TeamMemberType
    }
    if (body.status !== undefined) {
      if (body.status !== 'active' && body.status !== 'inactive') {
        return NextResponse.json({ error: 'Status harus active atau inactive' }, { status: 400, headers: noStore })
      }
      updates.status = body.status
    }
    if (body.notes !== undefined) updates.notes = body.notes?.trim() || null

    const config = readAuthRuntimeConfig(process.env)
    if (config.provider === 'supabase' && body.password !== undefined) return NextResponse.json({ error: 'Gunakan aksi reset password; edit profil tidak menerima password lokal' }, { status: 400, headers: noStore })
    const clearCredentials = body.username === ''
    const username = body.username !== undefined && body.username !== '' ? normalizeUsername(body.username) : undefined
    const credentialError = validateStaffCredentials({
      username,
      password: body.password,
      role: body.role,
      type: updates.type,
    })
    if (credentialError) return NextResponse.json({ error: credentialError }, { status: 400, headers: noStore })
    if (body.password !== undefined && !isValidPassword(body.password)) {
      return NextResponse.json({ error: 'Password harus 6–256 karakter' }, { status: 400, headers: noStore })
    }
    if (username !== undefined && !isValidUsername(username)) {
      return NextResponse.json({ error: 'Username 3-20 karakter: huruf kecil, angka, titik, garis bawah, atau strip' }, { status: 400, headers: noStore })
    }
    if (body.role !== undefined) updates.role = body.role as StaffRole
    if (clearCredentials) {
      updates.username = null
      updates.passwordHash = null
    } else {
      if (username !== undefined) updates.username = username
      if (body.password !== undefined) updates.passwordHash = hashPassword(body.password)
    }

    // Page access (ADR-0011) — humans only; agents have no dashboard to see.
    if (body.allowedPages !== undefined && updates.type !== 'agent') {
      updates.allowedPages = body.allowedPages
    }
    // Affiliate-link permission — humans only; agents never log in, so the
    // flag would be meaningless (and is never consulted on their behalf).
    if (body.canManageAffiliateLinks !== undefined && updates.type !== 'agent') {
      if (typeof body.canManageAffiliateLinks !== 'boolean') {
        return NextResponse.json({ error: 'canManageAffiliateLinks harus boolean' }, { status: 400, headers: noStore })
      }
      updates.canManageAffiliateLinks = body.canManageAffiliateLinks
    }

    const db = await getDbOrThrow()
    if (config.provider === 'supabase' && (username !== undefined || clearCredentials) && (await principalMappings(db, 'staff', id)).length === 0) {
      return NextResponse.json({ error: 'Login belum terdaftar; profil tidak dapat mengatur kredensial lokal' }, { status: 400, headers: noStore })
    }
    if (username !== undefined && (await usernameTaken(db, username, id))) {
      return NextResponse.json({ error: 'Username sudah dipakai' }, { status: 400, headers: noStore })
    }

    await updateTeamMember(db, id, updates)
    return NextResponse.json({ ok: true }, { headers: noStore })
  } catch (error) {
    console.error('Update team member failed:', error)
    return NextResponse.json({ error: 'Failed to update team member' }, { status: 500, headers: noStore })
  }
}

// "Delete" is an ARCHIVE: the member row is kept (status → inactive) so every
// PIC reference keeps resolving the name. Reactivation is the toggle. It is
// also the login kill-switch: inactive members cannot authenticate.
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireRole('admin')
    if (!auth.ok) return auth.response

    const { id } = await params
    const db = await getDbOrThrow()
    await archiveTeamMember(db, id)
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Archive team member failed:', error)
    return NextResponse.json({ error: 'Failed to archive team member' }, { status: 500 })
  }
}
