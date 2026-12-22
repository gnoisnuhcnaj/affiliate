import * as React from 'react'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { dashboardAuthEnabled, warnAuthDisabled, SESSION_COOKIE } from './dashboard-auth'
import { resolveStaffToken } from './auth/runtime'
import { requireCompanyOwner } from './auth/admin-access'
import { readAuthRuntimeConfig } from './auth/runtime-config'
import { canEditAffiliateLinks, hasPagePermission, type PagePermission } from './pages'
import { getDbOrThrow } from '@/db'
import type { StaffRole } from '@/db/schema'
import type { TeamMemberView } from './api-team'
import { AUTH_CONFIGURATION_ERROR, dashboardAuthMisconfigured } from './session-config'

function configurationUnavailable(): NextResponse {
  return NextResponse.json({ error: AUTH_CONFIGURATION_ERROR }, { status: 503 })
}

export type RoleGate =
  | { ok: true; member: TeamMemberView; role: StaffRole }
  | { ok: false; response: NextResponse }

/** Synthetic identity used only in fail-open dev mode (no secret configured). */
export const DEV_MEMBER: TeamMemberView & { role: StaffRole } = {
  id: 'dev',
  name: 'Dev Mode',
  type: 'human',
  status: 'active',
  notes: null,
  createdAt: '',
  username: null,
  role: 'admin',
  accountLevel: 'founder',
  pagePermissions: null,
  allowedPages: null,
  canManageAffiliateLinks: true,
}

function unauthorized(): NextResponse {
  return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
}

function providerUnavailable(): NextResponse {
  return NextResponse.json({ error: 'Layanan autentikasi tidak tersedia' }, { status: 503 })
}

async function resolveStaffOrUnavailable(
  db: NonNullable<Awaited<ReturnType<typeof getDbOrThrow>>>,
  token: string | undefined,
): Promise<{ ok: true; member: Awaited<ReturnType<typeof resolveStaffToken>> } | { ok: false; response: NextResponse }> {
  try {
    return { ok: true, member: await resolveStaffToken(db, token) }
  } catch {
    return { ok: false, response: providerUnavailable() }
  }
}

function forbidden(): NextResponse {
  return NextResponse.json({ error: 'Akses ditolak — peran Anda tidak mencukupi' }, { status: 403 })
}

function forbiddenAffiliateLinks(): NextResponse {
  return NextResponse.json({ error: 'Akses ditolak — Anda tidak diberi hak mengisi link affiliate' }, { status: 403 })
}

const ROLE_RANK: Record<StaffRole, number> = { viewer: 0, editor: 1, admin: 2 }

export async function requireRoleWithToken(
  minimum: StaffRole,
  token: string | undefined,
  db: NonNullable<Awaited<ReturnType<typeof getDbOrThrow>>>,
): Promise<RoleGate> {
  const resolved = await resolveStaffOrUnavailable(db, token)
  if (!resolved.ok) return resolved
  const member = resolved.member
  if (!member) return { ok: false, response: unauthorized() }
  if (ROLE_RANK[member.role] < ROLE_RANK[minimum]) return { ok: false, response: forbidden() }
  return { ok: true, member, role: member.role }
}

/** Fresh session/principal check for GET handlers; enrolled sessions also require current app access. */
export async function requireAuth(): Promise<NextResponse | null> {
  if (dashboardAuthMisconfigured()) return configurationUnavailable()
  if (!dashboardAuthEnabled()) {
    warnAuthDisabled()
    return null
  }
  const token = (await cookies()).get(SESSION_COOKIE)?.value
  try {
    const db = await getDbOrThrow()
    return await resolveStaffToken(db, token) ? null : unauthorized()
  } catch {
    return configurationUnavailable()
  }
}

/** Gate for editing affiliate links, which retains its narrower entitlement. */
export function requireAffiliateLinkAccess(gate: RoleGate): RoleGate {
  if (!gate.ok) return gate
  if (!canEditAffiliateLinks(gate.member)) return { ok: false, response: forbiddenAffiliateLinks() }
  return gate
}

/** Authenticate + authorize a legacy role-based mutation. */
export async function requireRole(minimum: StaffRole): Promise<RoleGate> {
  if (dashboardAuthMisconfigured()) return { ok: false, response: configurationUnavailable() }
  if (!dashboardAuthEnabled()) {
    warnAuthDisabled()
    return { ok: true, member: DEV_MEMBER, role: 'admin' }
  }
  const token = (await cookies()).get(SESSION_COOKIE)?.value
  const db = await getDbOrThrow()
  return requireRoleWithToken(minimum, token, db)
}

/** Fresh session + page/action permission gate; legacy role rank is not consulted. */
export async function requirePagePermission(page: string, minimum: PagePermission): Promise<RoleGate> {
  if (dashboardAuthMisconfigured()) return { ok: false, response: configurationUnavailable() }
  if (!dashboardAuthEnabled()) {
    warnAuthDisabled()
    return { ok: true, member: DEV_MEMBER, role: 'admin' }
  }
  const token = (await cookies()).get(SESSION_COOKIE)?.value
  const db = await getDbOrThrow()
  const resolved = await resolveStaffOrUnavailable(db, token)
  if (!resolved.ok) return resolved
  const member = resolved.member
  if (!member) return { ok: false, response: unauthorized() }
  if (!hasPagePermission(member, page, minimum)) return { ok: false, response: forbidden() }
  return { ok: true, member, role: member.role }
}

/** Test seam for the same fresh member resolution and page-level policy. */
export async function requirePagePermissionWithToken(
  page: string,
  minimum: PagePermission,
  token: string | undefined,
  db: NonNullable<Awaited<ReturnType<typeof getDbOrThrow>>>,
): Promise<RoleGate> {
  const resolved = await resolveStaffOrUnavailable(db, token)
  if (!resolved.ok) return resolved
  const member = resolved.member
  if (!member) return { ok: false, response: unauthorized() }
  if (!hasPagePermission(member, page, minimum)) return { ok: false, response: forbidden() }
  return { ok: true, member, role: member.role }
}

/** Founder gate backed by fresh verified IAM company ownership, never role alone. */
export async function requireFounder(): Promise<RoleGate> {
  if (dashboardAuthMisconfigured()) return { ok: false, response: configurationUnavailable() }
  if (!dashboardAuthEnabled()) {
    warnAuthDisabled()
    return { ok: true, member: DEV_MEMBER, role: 'admin' }
  }
  const token = (await cookies()).get(SESSION_COOKIE)?.value
  const db = await getDbOrThrow()
  const resolved = await resolveStaffOrUnavailable(db, token)
  if (!resolved.ok) return resolved
  const member = resolved.member
  if (!member) return { ok: false, response: unauthorized() }
  try {
    const config = readAuthRuntimeConfig(process.env)
    if (config.provider !== 'supabase') return { ok: false, response: forbidden() }
    await requireCompanyOwner(db, config, member.id)
    return { ok: true, member: { ...member, accountLevel: 'founder' }, role: member.role }
  } catch {
    return { ok: false, response: forbidden() }
  }
}

/** Test seam for a token-based fresh Founder check. */
export async function requireFounderWithToken(
  token: string | undefined,
  db: NonNullable<Awaited<ReturnType<typeof getDbOrThrow>>>,
): Promise<RoleGate> {
  const resolved = await resolveStaffOrUnavailable(db, token)
  if (!resolved.ok) return resolved
  const member = resolved.member
  if (!member) return { ok: false, response: unauthorized() }
  try {
    const config = readAuthRuntimeConfig(process.env)
    if (config.provider !== 'supabase') return { ok: false, response: forbidden() }
    await requireCompanyOwner(db, config, member.id)
    return { ok: true, member: { ...member, accountLevel: 'founder' }, role: member.role }
  } catch {
    return { ok: false, response: forbidden() }
  }
}

// Memoize per RSC render pass; falls back gracefully when React.cache is unavailable.
const requestCache: <T extends (...args: never[]) => unknown>(fn: T) => T =
  typeof React.cache === 'function' ? React.cache : (fn) => fn

const resolveSessionMemberCached = requestCache(async (): Promise<{
  member: (TeamMemberView & { role: StaffRole }) | null
  response: NextResponse | null
}> => {
  if (dashboardAuthMisconfigured()) return { member: null, response: configurationUnavailable() }
  if (!dashboardAuthEnabled()) {
    warnAuthDisabled()
    return { member: DEV_MEMBER, response: null }
  }
  const token = (await cookies()).get(SESSION_COOKIE)?.value
  const db = await getDbOrThrow()
  const resolved = await resolveStaffOrUnavailable(db, token)
  if (!resolved.ok) return { member: null, response: resolved.response }
  const member = resolved.member
  if (!member) return { member: null, response: unauthorized() }
  return { member, response: null }
})

/**
 * The session member with its current role — powers GET /api/auth/identity.
 * Returns 401 when auth is enabled and the session member is missing/archived.
 */
export async function resolveSessionMember(): Promise<{
  member: (TeamMemberView & { role: StaffRole }) | null
  response: NextResponse | null
}> {
  return resolveSessionMemberCached()
}
