import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import type { TeamMemberType } from '@/db/schema'
import { requireFounder, requirePagePermission, resolveSessionMember } from '@/lib/api-auth-middleware'
import {
  createTeamMember,
  listTeamMembers,
  validateTeamMember,
} from '@/lib/api-team'
import { getAccountManagement, listPrincipalAuthViews } from '@/lib/auth/account-management'
import { readAuthRuntimeConfig } from '@/lib/auth/runtime-config'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'
import { z } from 'zod'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'no-store' }
const bodySchema = z.object({
  name: z.string().optional(), type: z.string().optional(), notes: z.string().optional(),
}).strict()

export async function GET() {
  try {
    const access = await requirePagePermission('/team', 'view')
    if (!access.ok) return access.response
    const db = await getDbOrThrow()
    const members = await listTeamMembers(db)
    const session = await resolveSessionMember()
    const founder = await requireFounder()
    if (!session.member || !founder.ok) return NextResponse.json({ members }, { headers: noStore })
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
    const auth = await requireFounder()
    if (!auth.ok) return auth.response

    if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403, headers: noStore })
    const parsedBody = bodySchema.safeParse(await readAuthJson(request))
    if (!parsedBody.success) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400, headers: noStore })
    const body = parsedBody.data
    const validationError = validateTeamMember(body)
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400, headers: noStore })

    const type = body.type!.trim() as TeamMemberType
    const config = readAuthRuntimeConfig(process.env)
    const db = await getDbOrThrow()
    const id = await createTeamMember(db, {
      name: body.name!, type, notes: body?.notes,
    })
    return NextResponse.json({ id }, { status: 201, ...(config.provider === 'supabase' ? { headers: noStore } : {}) })
  } catch (error) {
    console.error('POST team failed:', error)
    return NextResponse.json({ error: 'Failed to create team member' }, { status: 500, headers: noStore })
  }
}
