import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { TEAM_MEMBER_TYPES, type StaffRole, type TeamMemberType } from '@/db/schema'
import { requireRole } from '@/lib/api-auth-middleware'
import { archiveTeamMember, updateTeamMember, usernameTaken, validateStaffCredentials } from '@/lib/api-team'
import { hashPassword, isValidPassword, isValidUsername, normalizeUsername } from '@/lib/staff-auth'

export const dynamic = 'force-dynamic'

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
    const body = (await request.json().catch(() => null)) as {
      name?: string
      type?: string
      status?: string
      notes?: string | null
      username?: string
      password?: string
      role?: string
      allowedPages?: string[] | null
      canManageAffiliateLinks?: boolean
    } | null
    if (!body) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400 })

    const updates: Parameters<typeof updateTeamMember>[2] = {}
    if (body.name !== undefined) {
      if (!body.name.trim()) return NextResponse.json({ error: 'Nama wajib diisi' }, { status: 400 })
      updates.name = body.name.trim()
    }
    if (body.type !== undefined) {
      if (!(TEAM_MEMBER_TYPES as readonly string[]).includes(body.type.trim())) {
        return NextResponse.json({ error: 'Tipe harus human atau agent' }, { status: 400 })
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

    const clearCredentials = body.username === ''
    const username = body.username !== undefined && body.username !== '' ? normalizeUsername(body.username) : undefined
    const credentialError = validateStaffCredentials({
      username,
      password: body.password,
      role: body.role,
      type: updates.type,
    })
    if (credentialError) return NextResponse.json({ error: credentialError }, { status: 400 })
    if (body.password !== undefined && !isValidPassword(body.password)) {
      return NextResponse.json({ error: 'Password minimal 8 karakter' }, { status: 400 })
    }
    if (username !== undefined && !isValidUsername(username)) {
      return NextResponse.json({ error: 'Username 3-20 karakter: huruf kecil, angka, titik, garis bawah, atau strip' }, { status: 400 })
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
        return NextResponse.json({ error: 'canManageAffiliateLinks harus boolean' }, { status: 400 })
      }
      updates.canManageAffiliateLinks = body.canManageAffiliateLinks
    }

    const db = await getDbOrThrow()
    if (username !== undefined && (await usernameTaken(db, username, id))) {
      return NextResponse.json({ error: 'Username sudah dipakai' }, { status: 400 })
    }

    await updateTeamMember(db, id, updates)
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Update team member failed:', error)
    return NextResponse.json({ error: 'Failed to update team member' }, { status: 500 })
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
