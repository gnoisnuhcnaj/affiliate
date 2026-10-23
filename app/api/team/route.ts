import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import type { TeamMemberType } from '@/db/schema'
import { requireAuth, requireRole, resolveSessionMember } from '@/lib/api-auth-middleware'
import {
  createTeamMember,
  listTeamMembers,
  usernameTaken,
  validateStaffCredentials,
  validateTeamMember,
} from '@/lib/api-team'
import { hashPassword, isValidPassword, isValidUsername, normalizeUsername } from '@/lib/staff-auth'
import type { StaffRole } from '@/db/schema'
import { readAuthRuntimeConfig } from '@/lib/auth/runtime-config'
import { getAccountManagement, listPrincipalAuthViews } from '@/lib/auth/account-management'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'
import { z } from 'zod'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'no-store' }
const bodySchema = z.object({
  name: z.string().optional(), type: z.string().optional(), notes: z.string().optional(), username: z.string().optional(),
  password: z.string().optional(), role: z.string().optional(), allowedPages: z.array(z.string()).nullable().optional(),
  email: z.string().optional(), emailOwnershipConfirmed: z.boolean().optional(),
}).strict()

export async function GET() {
  try {
    const denied = await requireAuth()
    if (denied) return denied
    const db = await getDbOrThrow()
    const members = await listTeamMembers(db)
    const session = await resolveSessionMember()
    if (!session.member || session.member.role !== 'admin') return NextResponse.json({ members }, { headers: noStore })
    const accountManagement = await getAccountManagement(db, session.member.id)
    const auth = await listPrincipalAuthViews(db, 'staff', members.map(member => member.id), session.member.id, accountManagement)
    return NextResponse.json({ members: members.map(member => ({ ...member, auth: auth.get(member.id) ?? { state: 'none' }, email: auth.get(member.id)?.email, emailVerified: auth.get(member.id)?.emailVerified })), accountManagement }, { headers: noStore })
  } catch (error) {
    console.error('GET team failed:', error)
    return NextResponse.json({ error: 'Failed to fetch team members' }, { status: 500, headers: noStore })
  }
}

/** Staff management is admin-only (ADR-0010). */
export async function POST(request: Request) {
  try {
    const auth = await requireRole('admin')
    if (!auth.ok) return auth.response

    if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403, headers: noStore })
    const parsedBody = bodySchema.safeParse(await readAuthJson(request))
    if (!parsedBody.success) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400, headers: noStore })
    const body = parsedBody.data
    const validationError = validateTeamMember(body)
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400, headers: noStore })

    const type = body.type!.trim() as TeamMemberType
    const username = body?.username?.trim() ? normalizeUsername(body.username) : undefined
    const password = body?.password
    const credentialError = validateStaffCredentials({ username, password, role: body?.role, type })
    if (credentialError) return NextResponse.json({ error: credentialError }, { status: 400, headers: noStore })
    if (password !== undefined && !isValidPassword(password)) return NextResponse.json({ error: 'Password harus 6–256 karakter' }, { status: 400, headers: noStore })
    if (username !== undefined && !isValidUsername(username)) return NextResponse.json({ error: 'Username 3-20 karakter: huruf kecil, angka, titik, garis bawah, atau strip' }, { status: 400, headers: noStore })

    const config = readAuthRuntimeConfig(process.env)
    const db = await getDbOrThrow()
    if (username && await usernameTaken(db, username)) return NextResponse.json({ error: 'Username sudah dipakai' }, { status: 409, headers: noStore })

    if (config.provider === 'supabase' && (username !== undefined || password !== undefined || body.email !== undefined || body.emailOwnershipConfirmed !== undefined)) {
      return NextResponse.json({ error: 'Pembuatan login langsung dihentikan. Gunakan undangan Staff.' }, { status: 410, headers: noStore })
    }
    const id = await createTeamMember(db, {
      name: body.name!, type, notes: body?.notes, username,
      passwordHash: password !== undefined ? hashPassword(password) : undefined,
      role: (body?.role as StaffRole | undefined) ?? undefined,
      allowedPages: type === 'human' ? body?.allowedPages : undefined,
    })
    return NextResponse.json({ id }, { status: 201, ...(config.provider === 'supabase' ? { headers: noStore } : {}) })
  } catch (error) {
    console.error('POST team failed:', error)
    return NextResponse.json({ error: 'Failed to create team member' }, { status: 500, headers: noStore })
  }
}
