import 'server-only'
import type { DbConnection } from '@/db'
import { handleAgentReadMcp } from './server'
import { readAgentCredentialDevices, resolveAgentCredential } from '@/lib/agent-auth/runtime'
import { AGENT_CONTROL_SCOPE, AGENT_READ_SCOPE, agentResource, type AgentAuthorization } from '@/lib/agent-auth/contract'
import { withAgentAccessToken } from '@/lib/agent-auth/access-tokens'
import { withWorkspaceTransaction } from '@/lib/workspaces/transaction'
import { queueWorkspaceLaunch } from '@/lib/workspaces/launch-jobs'
import { queueWorkspaceMobileCommand } from '@/lib/workspaces/mobile-command-queue'
import type { compileMobileAcceptancePolicy } from '@/lib/workspaces/mobile-acceptance-policy'
/** Internal resource handler. Public entrypoint remains release-gated and must supply a restricted pool. */
export async function handleScopedAgentMcp(request: Request, db: DbConnection, origin: string, scope: AgentAuthorization['scope'] = AGENT_READ_SCOPE, stagingPolicy?: ReturnType<typeof compileMobileAcceptancePolicy>) {
  const resource = agentResource(origin)
  const canonical = new URL(resource)
  if (request.headers.get('host') && request.headers.get('host') !== canonical.host) return Response.json({ error: 'host_denied' }, { status: 403, headers: { 'Cache-Control': 'no-store' } })
  const presentedOrigin = request.headers.get('origin')
  if (presentedOrigin && presentedOrigin !== new URL(resource).origin) return Response.json({ error: 'origin_denied' }, { status: 403, headers: { 'Cache-Control': 'no-store' } })
  const token = /^Bearer (agt1_[A-Za-z0-9_-]{43})$/.exec(request.headers.get('authorization') ?? '')?.[1]
  if (!token) return Response.json({ error: 'unauthorized' }, { status: 401, headers: { 'Cache-Control': 'no-store', 'WWW-Authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/api/agent-mcp"` } })
  const response = await handleAgentReadMcp(request, {
    verify: async () => {
      try {
        const context = await resolveAgentCredential(db, 'access', token)
        if (scope === AGENT_CONTROL_SCOPE && stagingPolicy &&
            !stagingPolicy.matchesGrant(context.workspaceId, context.delegationId, Date.now())) return null
        if (scope === AGENT_CONTROL_SCOPE) {
          await withWorkspaceTransaction(db, context.principal, context.workspaceId, tx => withAgentAccessToken(tx, context.principal, context.workspaceId, token, origin, Date.now(), scope, async () => undefined))
        } else {
          await readAgentCredentialDevices(db, origin, token)
        }
        return { grantId: context.delegationId, workspaceId: context.workspaceId, staffId: context.principal.staffId, scopes: [scope] }
      } catch { return null }
    },
    readDevices: async () => readAgentCredentialDevices(db, origin, token),
    queueLaunch: scope === AGENT_CONTROL_SCOPE && !stagingPolicy ? input => queueWorkspaceLaunch(db, origin, token, input) : undefined,
    stagingCommands: scope === AGENT_CONTROL_SCOPE && stagingPolicy ? {
      tools: stagingPolicy.tools,
      enqueue: async (_access, { deviceId, operationId, tool, arguments: args }) =>
        queueWorkspaceMobileCommand(db, origin, token, stagingPolicy, { deviceId, operationId, tool, arguments: args }),
    } : undefined,
  })
  if (response.status === 401) response.headers.set('WWW-Authenticate', `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/api/agent-mcp"`)
  return response
}
