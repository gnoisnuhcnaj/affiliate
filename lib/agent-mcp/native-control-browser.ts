import 'server-only'
import { cookies } from 'next/headers'
import type { DbConnection } from '@/db'
import { SESSION_COOKIE } from '@/lib/dashboard-auth'
import { AGENT_NATIVE_PENDING_COOKIE } from '@/lib/agent-auth/pending'
import { handleAgentBrowserRequest } from '@/lib/agent-auth/browser'
import { AGENT_CONTROL_SCOPE } from '@/lib/agent-auth/contract'
import { resolveWorkspaceSession } from '@/lib/workspaces/session'
import type { NativeControlRuntime } from './native-control-runtime'
import { nativeControlWorkspaceIdSchema } from './native-control-connector'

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
  if (!await resolveWorkspaceSession(sessionDb, cookie, runtime.binding.workspaceId)) return Response.json({ error: 'Unauthorized' }, { status: 401, headers })
  const response = await handleAgentBrowserRequest(request, runtime.user, sessionDb, cookie, runtime.binding.workspaceId, runtime.binding.origin, jar.get(AGENT_NATIVE_PENDING_COOKIE)?.value, AGENT_CONTROL_SCOPE, AGENT_CONTROL_SCOPE)
  if (request.method === 'GET' && response.ok) {
    const payload = await response.json() as Record<string, unknown>
    return Response.json({ ...payload, mcpUrl: `${runtime.binding.origin}/api/agent-mcp/native` }, { status: response.status, headers })
  }
  return response
}
