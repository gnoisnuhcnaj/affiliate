import { cookies } from 'next/headers'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { AgentConsentFlow } from '@/components/agent-consent-flow'
import { NativeAgentAccess } from '@/components/native-agent-access'
import { Button } from '@/components/ui/button'
import { getDbOrThrow } from '@/db'
import { AGENT_NATIVE_PENDING_COOKIE } from '@/lib/agent-auth/pending'
import { nativeControlConfigured } from '@/lib/agent-mcp/native-control-policy'
import { getNativeControlRuntime } from '@/lib/agent-mcp/native-control-runtime'
import { SESSION_COOKIE } from '@/lib/dashboard-auth'
import { requirePageAccess } from '@/lib/page-access'
import { requireWorkspacePermission } from '@/lib/workspaces/access'
import { resolveWorkspaceSession } from '@/lib/workspaces/session'

export default async function NativeAgentAccessPage() {
  await requirePageAccess('/accounts')
  if (!nativeControlConfigured()) notFound()
  const runtime = await getNativeControlRuntime()
  const jar = await cookies()
  const sessionDb = await getDbOrThrow()
  const session = await resolveWorkspaceSession(
    sessionDb,
    jar.get(SESSION_COOKIE)?.value,
    runtime.binding.workspaceId,
  )
  if (!session) notFound()
  await requireWorkspacePermission(
    sessionDb,
    session.principal,
    runtime.binding.workspaceId,
    '/accounts',
    'manage',
  )

  if (jar.has(AGENT_NATIVE_PENDING_COOKIE)) {
    return (
      <div className="mx-auto flex w-full max-w-md flex-col gap-4 p-4">
        <AgentConsentFlow
          endpoint={`/api/agent-mcp/native/auth/${encodeURIComponent(runtime.binding.workspaceId)}`}
          controlKind="native"
        />
      </div>
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button asChild variant="outline" size="sm">
          <Link href="/accounts">Kelola perangkat di Accounts</Link>
        </Button>
      </div>
      <NativeAgentAccess
        workspaceId={runtime.binding.workspaceId}
        mcpUrl={`${runtime.binding.origin}/api/agent-mcp/native`}
        pendingConsent={false}
      />
    </div>
  )
}
