import 'server-only'
import { eq } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { teamMembers } from '@/db/schema'
import { memberToView } from '@/lib/api-team'
import { hasPagePermission, type PagePermission } from '@/lib/pages'
import { WorkspaceAccessError } from './errors'
import { resolveWorkspaceContext, type VerifiedWorkspacePrincipal } from './context'

export async function requireWorkspacePermission(db: DbConnection, principal: VerifiedWorkspacePrincipal, workspaceId: string, page: string, permission: PagePermission) {
  const context = await resolveWorkspaceContext(db, principal, workspaceId)
  if (!context) throw new WorkspaceAccessError('Akses workspace ditolak')
  const [member] = await db.select().from(teamMembers).where(eq(teamMembers.id, context.staffId))
  if (!member || !hasPagePermission(memberToView(member), page, permission)) throw new WorkspaceAccessError('Akses halaman ditolak')
  return context
}
