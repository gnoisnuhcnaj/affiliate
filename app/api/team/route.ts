import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import type { TeamMemberType } from '@/db/schema'
import { requireAuth, requireRole } from '@/lib/api-auth-middleware'
import {
  createTeamMember,
  listTeamMembers,
  usernameTaken,
  validateStaffCredentials,
  validateTeamMember,
} from '@/lib/api-team'
import { hashPassword, isValidPassword, isValidUsername, normalizeUsername } from '@/lib/staff-auth'
import type { StaffRole } from '@/db/schema'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const denied = await requireAuth()
    if (denied) return denied

    const db = await getDbOrThrow()
    const members = await listTeamMembers(db)
    return NextResponse.json({ members })
  } catch (error) {
    console.error('GET team failed:', error)
    return NextResponse.json({ error: 'Failed to fetch team members' }, { status: 500 })
  }
}

/** Staff management is admin-only (ADR-0010). */
export async function POST(request: Request) {
  try {
    const auth = await requireRole('admin')
    if (!auth.ok) return auth.response

    const body = (await request.json().catch(() => null)) as {
      name?: string
      type?: string
      notes?: string
      username?: string
      password?: string
      role?: string
      allowedPages?: string[] | null
    } | null
    const validationError = validateTeamMember(body ?? {})
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 })

    const type = body!.type!.trim() as TeamMemberType
    const username = body?.username !== undefined && body.username !== '' ? normalizeUsername(body.username) : undefined
    const password = body?.password
    const credentialError = validateStaffCredentials({
      username,
      password,
      role: body?.role,
      type,
    })
    if (credentialError) return NextResponse.json({ error: credentialError }, { status: 400 })
    if (password !== undefined && !isValidPassword(password)) {
      return NextResponse.json({ error: 'Password minimal 8 karakter' }, { status: 400 })
    }
    if (username !== undefined && !isValidUsername(username)) {
      return NextResponse.json({ error: 'Username 3-20 karakter: huruf kecil, angka, titik, garis bawah, atau strip' }, { status: 400 })
    }

    const db = await getDbOrThrow()
    if (username && (await usernameTaken(db, username))) {
      return NextResponse.json({ error: 'Username sudah dipakai' }, { status: 400 })
    }

    const id = await createTeamMember(db, {
      name: body!.name!,
      type,
      notes: body?.notes,
      username,
      passwordHash: password !== undefined ? hashPassword(password) : undefined,
      role: (body?.role as StaffRole | undefined) ?? undefined,
      // Page access (ADR-0011) — humans only; agents have no dashboard.
      allowedPages: type === 'human' ? body?.allowedPages : undefined,
    })
    return NextResponse.json({ id }, { status: 201 })
  } catch (error) {
    console.error('POST team failed:', error)
    return NextResponse.json({ error: 'Failed to create team member' }, { status: 500 })
  }
}
