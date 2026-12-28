import 'server-only'
import { and, eq } from 'drizzle-orm'
import { cookies } from 'next/headers'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { iamMemberships, teamMembers } from '@/db/schema'
import { memberColumns, memberToView } from '@/lib/api-team'
import { SESSION_COOKIE } from '@/lib/dashboard-auth'
import { AGENT_NATIVE_PENDING_COOKIE } from '@/lib/agent-auth/pending'
import { handleAgentBrowserRequest } from '@/lib/agent-auth/browser'
import { listAllPhonesGrants, setAllPhonesGrant } from '@/lib/agent-all-phones'
import { listWebsiteAccess, setWebsiteAccess } from '@/lib/agent-website-access'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'
import { AGENT_CONTROL_SCOPE } from '@/lib/agent-auth/contract'
import { canManageDeviceConnections } from '@/lib/pages'
import { resolveWorkspaceSession } from '@/lib/workspaces/session'
import type { NativeControlRuntime } from './native-control-runtime'
import { nativeControlWorkspaceIdSchema } from './native-control-connector'

const websiteAccessSchema = z.strictObject({
  action: z.literal('website_access'),
  delegationId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
  allowed: z.boolean(),
})

/** Browser consent/revocation for native control. It reuses the reviewed consent engine but is a
 * separate wrapper: only the control scope is allowed, the workspace must equal the configured
 * native binding, and the session is re-verified against the application session store.
 */
export async function handleNativeControlBrowserRequest(request: Request, runtime: NativeControlRuntime, sessionDb: DbConnection, workspaceId: string): Promise<Response> {
  const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie', 'Referrer-Policy': 'no-referrer' }
  const resolvedWorkspaceId = workspaceId === 'current' ? runtime.binding.workspaceId : workspaceId
  let parsed: string
  try { parsed = nativeControlWorkspaceIdSchema.parse(resolvedWorkspaceId) } catch { return Response.json({ error: 'Workspace tidak valid' }, { status: 400, headers }) }
  if (parsed !== runtime.binding.workspaceId) return Response.json({ error: 'Workspace di luar scope native control' }, { status: 403, headers })
  const jar = await cookies()
  const cookie = jar.get(SESSION_COOKIE)?.value
  if (!cookie) return Response.json({ error: 'Unauthorized' }, { status: 401, headers })
  const session = await resolveWorkspaceSession(sessionDb, cookie, runtime.binding.workspaceId)
  if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401, headers })
  if (
    session.context.organizationId !== runtime.binding.organizationId ||
    session.context.applicationId !== runtime.binding.applicationId
  ) {
    return Response.json({ error: 'Workspace di luar scope native control' }, { status: 403, headers })
  }
  const [memberRow] = await sessionDb
    .select({
      member: memberColumns,
      membershipRole: iamMemberships.role,
    })
    .from(teamMembers)
    .innerJoin(
      iamMemberships,
      and(
        eq(iamMemberships.organizationId, session.context.organizationId),
        eq(iamMemberships.identityId, session.context.identityId),
        eq(iamMemberships.active, true),
      ),
    )
    .where(
      and(
        eq(teamMembers.id, session.principal.staffId),
        eq(teamMembers.type, 'human'),
        eq(teamMembers.status, 'active'),
      ),
    )
    .limit(1)
  if (!memberRow) {
    return Response.json({ error: 'Akses koneksi perangkat ditolak' }, { status: 403, headers })
  }
  const baseMember = memberToView(memberRow.member)
  const member =
    memberRow.membershipRole === 'owner' && memberRow.member.role === 'admin'
      ? { ...baseMember, accountLevel: 'founder' as const }
      : baseMember
  if (!canManageDeviceConnections(member)) {
    return Response.json({ error: 'Akses koneksi perangkat ditolak' }, { status: 403, headers })
  }
  // Website data was always the owner's to give; other people who manage phones give the phone only.
  const mayGiveWebsiteData = member.accountLevel === 'founder'
  let allPhones = false
  if (request.method === 'POST') {
    const body = await readAuthJson(request.clone(), 8192).catch(() => null)
    allPhones = (body as { allPhones?: unknown } | null)?.allPhones === true
    const change = websiteAccessSchema.safeParse(body)
    if (change.success) {
      if (!sameOriginMutation(request)) return Response.json({ error: 'Origin ditolak' }, { status: 403, headers })
      if (!mayGiveWebsiteData) return Response.json({ error: 'Hanya pemilik yang bisa mengatur data website' }, { status: 403, headers })
      await setWebsiteAccess(sessionDb, change.data.delegationId, change.data.allowed)
      return Response.json({ ok: true }, { headers })
    }
  }
  const response = await handleAgentBrowserRequest(request, runtime.user, sessionDb, cookie, runtime.binding.workspaceId, runtime.binding.origin, jar.get(AGENT_NATIVE_PENDING_COOKIE)?.value, AGENT_CONTROL_SCOPE, AGENT_CONTROL_SCOPE)
  if (request.method === 'GET' && response.ok) {
    const payload = await response.json() as { grants?: { id: string }[] } & Record<string, unknown>
    const [websiteAccess, allPhonesGrants] = await Promise.all([listWebsiteAccess(sessionDb), listAllPhonesGrants(sessionDb)])
    return Response.json({
      ...payload,
      ...(payload.grants && { grants: payload.grants.map(grant => ({ ...grant, websiteData: websiteAccess.has(grant.id), allPhones: allPhonesGrants.has(grant.id) })) }),
      mayGiveWebsiteData,
      mcpUrl: `${runtime.binding.origin}/api/agent-mcp/native`,
    }, { status: response.status, headers })
  }
  if (request.method === 'POST' && response.ok) {
    // One approval gives everything the page listed. If saving fails the phones of today still work,
    // and the owner can switch the data on afterwards.
    const { delegationId } = await response.clone().json() as { delegationId?: string }
    if (delegationId && allPhones) {
      await setAllPhonesGrant(sessionDb, delegationId, true).catch(error => console.error('[agent-all-phones]', error))
    }
    if (delegationId && mayGiveWebsiteData) {
      await setWebsiteAccess(sessionDb, delegationId, true).catch(error => console.error('[agent-website-access]', error))
    }
  }
  return response
}
