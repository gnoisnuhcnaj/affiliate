import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { dashboardAuthEnabled, parseSessionToken, verifySessionToken, warnAuthDisabled, SESSION_COOKIE } from './dashboard-auth'
import { getActiveStaffMember } from './api-team'
import { canEditAffiliateLinks } from './pages'
import { getDbOrThrow } from '@/db'
import type { StaffRole } from '@/db/schema'
import type { TeamMemberView } from './api-team'
import { AUTH_CONFIGURATION_ERROR, dashboardAuthMisconfigured } from './session-config'

function configurationUnavailable(): NextResponse {
  return NextResponse.json({ error: AUTH_CONFIGURATION_ERROR }, { status: 503 })
}

/**
 * Server-side gates for dashboard API routes. Complements the proxy:
 * - requireAuth(): signature-only session check — GETs stay DB-free.
 * - requireRole(): session + fresh DB role check for mutations (ADR-0010).
 * - resolveSessionMember(): session member with current role, for /identity.
 *
 * When no secret is configured (local dev), everything passes with a loud
 * warning; requireRole admits a synthetic admin so local flows keep working.
 * The core logic lives in token-based functions (testable without mocking
 * next/headers); the cookie-reading wrappers are thin.
 */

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
  allowedPages: null,
  // Dev fail-open is deliberately permissive: it stands in for "whoever is
  // running this locally", and must not block a flow the operator is testing.
  canManageAffiliateLinks: true,
}

function unauthorized(): NextResponse {
  return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
}

function forbidden(): NextResponse {
  return NextResponse.json({ error: 'Akses ditolak — peran Anda tidak mencukupi' }, { status: 403 })
}

function forbiddenAffiliateLinks(): NextResponse {
  return NextResponse.json(
    { error: 'Akses ditolak — Anda tidak diberi hak mengisi link affiliate' },
    { status: 403 },
  )
}

const ROLE_RANK: Record<StaffRole, number> = { viewer: 0, editor: 1, admin: 2 }

/**
 * Core of requireRole against an explicit token + db — shared by the cookie
 * wrapper and tests. Admin passes every gate (rank-based hierarchy); the
 * member's role/status is read fresh so demotions/archives apply instantly.
 */
export async function requireRoleWithToken(
  minimum: StaffRole,
  token: string | undefined,
  db: NonNullable<Awaited<ReturnType<typeof getDbOrThrow>>>,
): Promise<RoleGate> {
  const session = parseSessionToken(token)
  if (!session) {
    return { ok: false, response: unauthorized() }
  }
  const member = await getActiveStaffMember(db, session.memberId)
  if (!member) {
    return { ok: false, response: unauthorized() } // inactive or unknown member
  }
  if (ROLE_RANK[member.role] < ROLE_RANK[minimum]) {
    return { ok: false, response: forbidden() }
  }
  return { ok: true, member, role: member.role }
}

/** Signature-only check — used by GET handlers (no DB roundtrip). */
export async function requireAuth(): Promise<NextResponse | null> {
  if (dashboardAuthMisconfigured()) return configurationUnavailable()
  // Fail-open dev mode: no secret configured — every request admitted.
  if (!dashboardAuthEnabled()) {
    warnAuthDisabled()
    return null
  }
  const token = (await cookies()).get(SESSION_COOKIE)?.value
  if (!verifySessionToken(token)) {
    return unauthorized()
  }
  return null
}

/**
 * Gate for editing a product's affiliate links.
 *
 * Role alone is not enough: every editor can already edit products, but
 * affiliate links decide who earns the commission, so they are narrower than
 * general editing. A member needs the `canManageAffiliateLinks` flag. Admins
 * bypass it — they grant the flag, so locking them out would be a dead end.
 */
export function requireAffiliateLinkAccess(gate: RoleGate): RoleGate {
  if (!gate.ok) return gate
  // Same predicate the UI hides the form fields with (canEditAffiliateLinks).
  if (!canEditAffiliateLinks(gate.member)) {
    return { ok: false, response: forbiddenAffiliateLinks() }
  }
  return gate
}

/** Authenticate + authorize a mutation via the request's session cookie. */
export async function requireRole(minimum: StaffRole): Promise<RoleGate> {
  if (dashboardAuthMisconfigured()) return { ok: false, response: configurationUnavailable() }
  // Fail-open dev mode: no secret configured — admit as synthetic admin.
  if (!dashboardAuthEnabled()) {
    warnAuthDisabled()
    return { ok: true, member: DEV_MEMBER, role: 'admin' }
  }

  const token = (await cookies()).get(SESSION_COOKIE)?.value
  const db = await getDbOrThrow()
  if (!db) return { ok: false, response: unauthorized() }
  return requireRoleWithToken(minimum, token, db)
}

/**
 * The session member with its current role — powers GET /api/auth/identity.
 * Returns a 401 response when auth is enabled and the session member is
 * missing or archived: the sidebar treats that as "logged out" and redirects
 * to /login, closing most of the read-revocation window (ADR-0010).
 * In dev fail-open mode returns the synthetic DEV_MEMBER so the dashboard UI
 * (admin-only Tim controls, member pickers) behaves like the server does —
 * everything admitted as admin.
 */
export async function resolveSessionMember(): Promise<{
  member: (TeamMemberView & { role: StaffRole }) | null
  response: NextResponse | null
}> {
  if (dashboardAuthMisconfigured()) return { member: null, response: configurationUnavailable() }
  if (!dashboardAuthEnabled()) {
    warnAuthDisabled()
    return { member: DEV_MEMBER, response: null } // dev fail-open: synthetic admin
  }

  const token = (await cookies()).get(SESSION_COOKIE)?.value
  const session = parseSessionToken(token)
  if (!session) {
    return { member: null, response: unauthorized() }
  }

  const db = await getDbOrThrow()
  if (!db) return { member: null, response: unauthorized() }
  const member = await getActiveStaffMember(db, session.memberId)
  if (!member) {
    return { member: null, response: unauthorized() } // archived/unknown → force re-login
  }
  return { member, response: null }
}
