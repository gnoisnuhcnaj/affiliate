import { redirect } from 'next/navigation'
import { resolveSessionMember } from './api-auth-middleware'
import { firstAccessiblePage, hasPagePermission } from './pages'
import type { TeamMemberView } from './api-team'

/** The shared shell authenticates without requiring Overview visibility. */
export async function requireDashboardSession(): Promise<TeamMemberView> {
  const { member, response } = await resolveSessionMember()
  if (!member || response) redirect('/login')
  return member
}

/** Page gates resolve fresh grants and never redirect to a hidden Overview. */
export async function requirePageAccess(pageKey: string): Promise<void> {
  const member = await requireDashboardSession()
  const key = pageKey === 'overview' ? '/' : pageKey
  if (hasPagePermission(member, key, 'view')) return
  const destination = firstAccessiblePage(member)
  redirect(destination ?? '/access-denied')
}
