import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { SESSION_COOKIE, dashboardAuthEnabled, parseSessionToken, warnAuthDisabled } from './dashboard-auth'
import { getActiveStaffMember } from './api-team'
import { getDbOrThrow } from '@/db'
import { canAccessPage } from './pages'
import { AUTH_CONFIGURATION_ERROR, dashboardAuthMisconfigured } from './session-config'

/**
 * Page-level gate (ADR-0011) — the server-side counterpart of the sidebar
 * filter. Called at the top of each governed page.tsx; mirrors requireRole's
 * doctrine: authorization is a fresh DB read, never taken from the token.
 *
 * - No secret configured (local dev): fail-open with the loud warning.
 * - No/invalid session or archived member: redirect to /login.
 * - Member without access to this page: redirect to / (always reachable —
 *   Overview and /docs are ungoverned).
 *
 * redirect() throws NEXT_REDIRECT — callers must not wrap this in try/catch.
 */
export async function requirePageAccess(pageKey: string): Promise<void> {
  if (dashboardAuthMisconfigured()) throw new Error(AUTH_CONFIGURATION_ERROR)
  if (!dashboardAuthEnabled()) {
    warnAuthDisabled()
    return
  }
  const session = parseSessionToken((await cookies()).get(SESSION_COOKIE)?.value)
  if (!session) redirect('/login')
  const db = await getDbOrThrow()
  const member = db ? await getActiveStaffMember(db, session.memberId) : null
  if (!member) redirect('/login') // archived/unknown → force re-login
  if (!canAccessPage(member.allowedPages, member.role, pageKey)) redirect('/')
}
