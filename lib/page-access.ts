import { redirect } from 'next/navigation'
import { resolveSessionMember } from './api-auth-middleware'
import { firstAccessiblePage, hasPagePermission } from './pages'
import type { TeamMemberView } from './api-team'
import { AUTH_CONFIGURATION_ERROR, dashboardAuthMisconfigured } from './session-config'

/** The shared shell authenticates without requiring Overview visibility. */
export async function requireDashboardSession(): Promise<TeamMemberView> {
  if (dashboardAuthMisconfigured()) throw new Error(AUTH_CONFIGURATION_ERROR)
  const { member, response } = await resolveSessionMember()
  if (!member || response) redirect('/login')
  return member
}

/** Page gates resolve fresh grants, return the verified member, and never redirect to a hidden Overview. */
export async function requirePageAccessMember(pageKey: string): Promise<TeamMemberView> {
  const member = await requireDashboardSession()
  const key = pageKey === 'overview' ? '/' : pageKey
  if (hasPagePermission(member, key, 'view')) return member
  const destination = firstAccessiblePage(member)
  redirect(destination ?? '/access-denied')
}

/** Page gates resolve fresh grants and never redirect to a hidden Overview. */
export async function requirePageAccess(pageKey: string): Promise<void> {
  await requirePageAccessMember(pageKey)
}
