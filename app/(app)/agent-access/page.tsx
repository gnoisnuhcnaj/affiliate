import { cookies } from 'next/headers'
import { getDbOrThrow } from '@/db'
import { AgentGrantFlow } from '@/components/agent-grant-flow'
import { InternalInventoryConnections } from '@/components/internal-inventory-connections'
import { AgentWorkspaceConsent } from '@/components/agent-workspace-consent'
import { SESSION_COOKIE } from '@/lib/dashboard-auth'
import { requirePageAccess } from '@/lib/page-access'
import { AGENT_PENDING_COOKIE } from '@/lib/agent-auth/pending'
import { getInternalInventoryRuntime } from '@/lib/agent-auth/internal-inventory-runtime'
import { listSessionAgentWorkspaces } from '@/lib/workspaces/session'

export default async function AgentAccessPage() {
  await requirePageAccess('/accounts')
  // The explicit single-company inventory gate does not enable customer/native-control routes.
  const { binding } = await getInternalInventoryRuntime()
  const jar = await cookies()
  const choices = (await listSessionAgentWorkspaces(await getDbOrThrow(), jar.get(SESSION_COOKIE)?.value) ?? []).filter(workspace => workspace.id === binding.workspaceId)
  return <div className="mx-auto flex w-full max-w-lg flex-col gap-4 p-4">
    {jar.has(AGENT_PENDING_COOKIE) && <AgentWorkspaceConsent workspaces={choices} />}
    {choices.length > 0 && <InternalInventoryConnections />}
    {choices.map(workspace => <AgentGrantFlow key={workspace.id} endpoint={`/api/workspaces/${encodeURIComponent(workspace.id)}/agent-access`} />)}
  </div>
}
