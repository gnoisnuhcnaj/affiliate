import { NextResponse } from 'next/server'
import { nanoid } from 'nanoid'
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
import { readAuthRuntimeConfig, type SupabaseRuntimeConfig } from '@/lib/auth/runtime-config'
import { createAuthProvider } from '@/lib/auth/supabase-client'
import { provisionNewPrincipal, type ProvisionPrincipalInput } from '@/lib/auth/provisioning'
import { getAccountManagement, listPrincipalAuthViews } from '@/lib/auth/account-management'
import { credentialsSecretConfigured } from '@/lib/crypto'
import { sessionSecret } from '@/lib/session-config'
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
    return NextResponse.json({ members: members.map(member => ({ ...member, auth: auth.get(member.id) ?? { state: 'none' } })), accountManagement }, { headers: noStore })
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
    if (password !== undefined && !isValidPassword(password)) return NextResponse.json({ error: 'Password minimal 8 karakter' }, { status: 400, headers: noStore })
    if (username !== undefined && !isValidUsername(username)) return NextResponse.json({ error: 'Username 3-20 karakter: huruf kecil, angka, titik, garis bawah, atau strip' }, { status: 400, headers: noStore })

    const config = readAuthRuntimeConfig(process.env)
    const db = await getDbOrThrow()
    if (username && await usernameTaken(db, username)) return NextResponse.json({ error: 'Username sudah dipakai' }, { status: 409, headers: noStore })

    if (config.provider === 'supabase' && password !== undefined && (type !== 'human' || !username)) {
      return NextResponse.json({ error: 'Kredensial hanya berlaku untuk human dengan username saat Supabase Auth aktif' }, { status: 400, headers: noStore })
    }
    if (type === 'human' && username && config.provider === 'supabase') {
      let adminConfig: SupabaseRuntimeConfig
      try {
        const adminRuntime = readAuthRuntimeConfig(process.env, { admin: true })
        if (adminRuntime.provider !== 'supabase') return NextResponse.json({ error: 'Supabase Auth belum diaktifkan' }, { status: 503, headers: noStore })
        adminConfig = adminRuntime
      } catch { return NextResponse.json({ error: 'Konfigurasi Supabase Auth belum siap' }, { status: 503, headers: noStore }) }
      if (!sessionSecret() || !credentialsSecretConfigured()) return NextResponse.json({ error: 'Konfigurasi sesi atau enkripsi Auth belum siap' }, { status: 503, headers: noStore })
      if (typeof body?.email !== 'string' || body.email.length > 320 || body.emailOwnershipConfirmed !== true || typeof password !== 'string' || password.length < 12 || password.length > 256) {
        return NextResponse.json({ error: 'Email, konfirmasi kepemilikan, dan password 12–256 karakter diperlukan' }, { status: 400, headers: noStore })
      }
      const id = nanoid()
      const provisionInput: ProvisionPrincipalInput = { ...adminConfig, realm: 'staff', principalId: id, username, email: body.email,
        password, emailOwnershipConfirmed: true, actorStaffId: auth.member.id }
      try {
        const remote = createAuthProvider(adminConfig).provision
        const result = await provisionNewPrincipal(db, provisionInput, remote, async tx => {
          await createTeamMember(tx, { id, name: body.name!, type, notes: body?.notes, username,
            role: (body?.role as StaffRole | undefined) ?? undefined, allowedPages: body?.allowedPages })
          return username
        })
        return NextResponse.json({ id, state: result.state, identityId: result.identityId, operationId: result.operationId },
          { status: result.state === 'uncertain' ? 202 : 201, headers: noStore })
      } catch {
        return NextResponse.json({ error: 'Akun tidak dapat dibuat atau sudah direservasi. Periksa status sebelum mencoba lagi.' }, { status: 409, headers: noStore })
      }
    }

    if (config.provider === 'supabase' && password !== undefined) return NextResponse.json({ error: 'Kredensial lokal dinonaktifkan saat Supabase Auth aktif' }, { status: 400, headers: noStore })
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
