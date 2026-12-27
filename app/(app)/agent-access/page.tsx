import { cookies } from 'next/headers'
import Link from 'next/link'
import { AgentGrantFlow } from '@/components/agent-grant-flow'
import { AgentWorkspaceConsent } from '@/components/agent-workspace-consent'
import { MobileNavigationTitle } from '@/components/mobile-navigation'
import { Button } from '@/components/ui/button'
import { getDbOrThrow } from '@/db'
import { getInternalInventoryRuntime } from '@/lib/agent-auth/internal-inventory-runtime'
import { AGENT_PENDING_COOKIE } from '@/lib/agent-auth/pending'
import { nativeControlConfigured } from '@/lib/agent-mcp/native-control-policy'
import { SESSION_COOKIE } from '@/lib/dashboard-auth'
import { requirePageAccess } from '@/lib/page-access'
import { listSessionAgentWorkspaces } from '@/lib/workspaces/session'

export default async function AgentAccessPage() {
  await requirePageAccess('/accounts')
  // The explicit single-company inventory gate does not enable customer/native-control routes.
  const { binding } = await getInternalInventoryRuntime()
  const jar = await cookies()
  const choices = (
    (await listSessionAgentWorkspaces(await getDbOrThrow(), jar.get(SESSION_COOKIE)?.value)) ?? []
  ).filter(workspace => workspace.id === binding.workspaceId)

  if (jar.has(AGENT_PENDING_COOKIE)) {
    return (
      <div className="mx-auto flex w-full max-w-md flex-col gap-4 p-4">
        <AgentWorkspaceConsent workspaces={choices} />
      </div>
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-heading text-lg font-medium"><MobileNavigationTitle>Akses Agent</MobileNavigationTitle></h1>
        <div className="flex flex-wrap items-center gap-2">
          {choices.length > 0 && nativeControlConfigured() && (
            <Button asChild variant="outline" size="sm">
              <Link href="/agent-access/native">Hubungkan Claude</Link>
            </Button>
          )}
          <Button asChild variant="outline" size="sm">
            <Link href="/accounts">Kelola perangkat di Accounts</Link>
          </Button>
        </div>
      </div>
      {choices.length === 0 ? (
        <p className="text-sm text-muted-foreground">Belum ada workspace perangkat untuk akun ini.</p>
      ) : (
        choices.map(workspace => (
          <AgentGrantFlow
            key={workspace.id}
            endpoint={`/api/workspaces/${encodeURIComponent(workspace.id)}/agent-access`}
          />
        ))
      )}
    </div>
  )
}
