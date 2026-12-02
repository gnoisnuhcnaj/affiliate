import { and, eq, sql } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { getDbOrThrow, type DbConnection } from '@/db'
import { teamMembers } from '@/db/schema'
import { getActiveStaffMember, memberColumns, memberToView, type TeamMemberView } from '@/lib/api-team'
import { listCompanyOwnerStaffIds } from '@/lib/auth/admin-access'
import { readAuthRuntimeConfig } from '@/lib/auth/runtime-config'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'
import { requireFounder } from '@/lib/api-auth-middleware'
import {
  accountAccessRevision,
  isSelectableAccountLevel,
  resolveConfiguredUserPermissions,
  validateCompletePagePermissions,
} from '@/lib/pages'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'no-store' }

function unavailable(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: noStore })
}

function responseFor(member: TeamMemberView, storedAccountLevel: unknown = null) {
  const pagePermissions = resolveConfiguredUserPermissions(member)
  const accountLevel = member.accountLevel ?? 'user'
  const revision = accountAccessRevision(storedAccountLevel, accountLevel === 'founder' ? 'user' : accountLevel, pagePermissions, member.canManageDeviceConnections)
  return {
    canManageDeviceConnections: member.canManageDeviceConnections === true,
    member: { id: member.id, name: member.name, accountLevel },
    pagePermissions,
    revision,
  }
}

async function activeHuman(id: string) {
  const db = await getDbOrThrow()
  const member = await getActiveStaffMember(db, id)
  if (!member || member.type !== 'human') return { db, member: null }
  return { db, member }
}

async function isCompanyOwner(db: DbConnection, id: string) {
  const config = readAuthRuntimeConfig(process.env)
  if (config.provider !== 'supabase') return false
  return (await listCompanyOwnerStaffIds(db, config)).has(id)
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const founder = await requireFounder()
    if (!founder.ok) return founder.response
    const { id } = await params
    const { db, member } = await activeHuman(id)
    if (!member) return unavailable('Staff tidak ditemukan', 404)
    const [stored] = await db.select({ accountLevel: teamMembers.accountLevel }).from(teamMembers).where(eq(teamMembers.id, id)).limit(1)
    if (await isCompanyOwner(db, id)) member.accountLevel = 'founder'
    return NextResponse.json(responseFor(member, stored?.accountLevel), { headers: noStore })
  } catch (error) {
    console.error('GET team access failed:', error)
    return unavailable('Gagal membaca akses Staff', 500)
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const founder = await requireFounder()
    if (!founder.ok) return founder.response
    if (!sameOriginMutation(request)) return unavailable('Origin ditolak', 403)

    const rawBody: unknown = await readAuthJson(request)
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) return unavailable('Body tidak valid', 400)
    const body = rawBody as Record<string, unknown>
    if (Object.keys(body).some(key => !['pagePermissions', 'accountLevel', 'expectedRevision', 'canManageDeviceConnections'].includes(key)) || ('canManageDeviceConnections' in body && (typeof body.canManageDeviceConnections !== 'boolean' || (body.canManageDeviceConnections && body.accountLevel !== 'admin'))) || !('pagePermissions' in body) || !isSelectableAccountLevel(body.accountLevel) || typeof body.expectedRevision !== 'string') {
      return unavailable('Body tidak valid', 400)
    }
    const requestedLevel = body.accountLevel
    const parsed = validateCompletePagePermissions(body.pagePermissions)
    if (!parsed.ok) return unavailable(parsed.error, 400)

    const { id } = await params
    const db = await getDbOrThrow()
    const config = readAuthRuntimeConfig(process.env)
    const result = await db.transaction(async (tx) => {
      const [row] = await tx.select(memberColumns).from(teamMembers)
        .where(and(eq(teamMembers.id, id), eq(teamMembers.status, 'active'), eq(teamMembers.type, 'human')))
        .for('update').limit(1)
      if (!row) return { ok: false as const, error: 'Staff tidak ditemukan', status: 404 as const }

      const member = memberToView(row)
      if (config.provider === 'supabase' && (await listCompanyOwnerStaffIds(tx as DbConnection, config)).has(id)) {
        return { ok: false as const, error: 'Akses Founder tidak dapat diubah', status: 409 as const }
      }
      const currentPermissions = resolveConfiguredUserPermissions(member)
      if (accountAccessRevision(row.accountLevel, member.accountLevel === 'founder' ? 'user' : member.accountLevel ?? 'user', currentPermissions, row.canManageDeviceConnections) !== body.expectedRevision) {
        return { ok: false as const, error: 'Akses berubah. Muat ulang sebelum menyimpan.', status: 409 as const }
      }

      await tx.update(teamMembers).set({ accountLevel: requestedLevel, pagePermissions: parsed.permissions,
        canManageDeviceConnections: requestedLevel === 'admin' && (body.canManageDeviceConnections === true || (body.canManageDeviceConnections === undefined && row.canManageDeviceConnections)), })
        .where(and(eq(teamMembers.id, id), eq(teamMembers.status, 'active'), eq(teamMembers.type, 'human')))
      const [updated] = await tx.select(memberColumns).from(teamMembers).where(eq(teamMembers.id, id)).limit(1)
      if (!updated) return { ok: false as const, error: 'Akses berubah. Muat ulang sebelum menyimpan.', status: 409 as const }
      return { ok: true as const, member: memberToView(updated), storedAccountLevel: updated.accountLevel }
    })
    if (result.ok === false) return unavailable(result.error, result.status)
    return NextResponse.json(responseFor(result.member, result.storedAccountLevel), { headers: noStore })
  } catch (error) {
    console.error('PATCH team access failed:', error)
    return unavailable('Gagal menyimpan akses Staff', 500)
  }
}
