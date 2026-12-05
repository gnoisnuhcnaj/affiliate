import 'server-only'
import { randomBytes } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { agentClients } from '@/db/schema'
import { readAuthJson } from '@/lib/auth/request-security'
import { redirectUrl } from '@/lib/agent-auth/contract'
import { reserveAgentAttempt } from '@/lib/agent-auth/rate-limit'
import { nativeControlWorkspaceIdSchema } from './native-control-connector'

const responseHeaders = {
  'Cache-Control': 'no-store',
  Pragma: 'no-cache',
  'X-Content-Type-Options': 'nosniff',
}

// RFC 7591 §2: ignore unknown client metadata fields instead of rejecting compliant MCP clients.
const dcrMetadataSchema = z.object({
  client_name: z.string().trim().min(1).max(100).optional(),
  redirect_uris: z.array(z.string().min(1).max(2048)).min(1).max(8),
  grant_types: z.array(z.enum(['authorization_code', 'refresh_token'])).min(1).optional(),
  response_types: z.tuple([z.literal('code')]).optional(),
  token_endpoint_auth_method: z.literal('none').optional().default('none'),
})

type DcrTransaction = <T>(run: (tx: DbConnection) => Promise<T>) => Promise<T>

async function withRestrictedDcrTransaction<T>(db: DbConnection, workspaceId: string, operation: (tx: DbConnection) => Promise<T>): Promise<T> {
  return db.transaction(async transaction => {
    const tx = transaction as DbConnection
    const result = await tx.execute(sql`select rolsuper, rolbypassrls from pg_roles where rolname = current_user`)
    const rows = ('rows' in result ? result.rows : result) as Array<{ rolsuper: boolean; rolbypassrls: boolean }>
    if (rows.length !== 1 || rows[0].rolsuper || rows[0].rolbypassrls) {
      throw new Error('Workspace runtime wajib memakai role non-superuser tanpa BYPASSRLS')
    }
    const owned = await tx.execute(sql`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname in ('workspace_settings', 'workspace_media', 'workspace_bridges', 'workspace_devices', 'workspace_device_bindings', 'workspace_device_account_slots', 'workspace_device_jobs', 'workspace_launch_jobs', 'workspace_mobile_commands', 'native_mobile_sessions', 'native_mobile_jobs', 'native_mcp_client_sessions', 'native_operation_consents', 'native_resource_ownerships', 'native_operation_requests', 'agent_delegations', 'agent_delegation_devices', 'agent_access_tokens', 'agent_authorization_codes', 'agent_clients', 'agent_consent_requests', 'agent_token_families', 'agent_refresh_tokens') and pg_has_role(current_user, c.relowner, 'USAGE')`)
    if (('rows' in owned ? owned.rows : owned).length) {
      throw new Error('Workspace runtime tidak boleh menjadi pemilik tabel atau mewarisi role pemilik')
    }
    await tx.execute(sql`select set_config('app.workspace_id', ${workspaceId}, true)`)
    return operation(tx)
  })
}

/** RFC 7591 dynamic client registration for public PKCE native-control MCP clients.
 * Only inserts new active=default client rows on the server-bound workspace using the
 * column-scoped INSERT privilege; existing clients can never be overwritten or reactivated.
 */
export async function handleNativeControlDcr(
  request: Request,
  db: DbConnection,
  workspaceId: string,
  options: { now?: number; transaction?: DcrTransaction } = {},
): Promise<Response> {
  if (request.method !== 'POST') {
    return new Response(null, { status: 405, headers: { ...responseHeaders, Allow: 'POST' } })
  }
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') ?? '')) {
    return Response.json({ error: 'invalid_client_metadata' }, { status: 415, headers: responseHeaders })
  }
  const raw = await readAuthJson(request, 8192)
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return Response.json({ error: 'invalid_client_metadata' }, { status: 400, headers: responseHeaders })
  }
  const parsed = dcrMetadataSchema.safeParse(raw)
  if (!parsed.success) {
    return Response.json({ error: 'invalid_client_metadata' }, { status: 400, headers: responseHeaders })
  }
  const redirectUris = [...new Set(parsed.data.redirect_uris)]
  for (const uri of redirectUris) {
    try {
      redirectUrl(uri)
    } catch {
      return Response.json({ error: 'invalid_redirect_uri' }, { status: 400, headers: responseHeaders })
    }
  }
  const clientName = parsed.data.client_name ?? 'MCP Client'
  let boundWorkspaceId: string
  try {
    boundWorkspaceId = nativeControlWorkspaceIdSchema.parse(workspaceId)
  } catch {
    return Response.json({ error: 'temporarily_unavailable' }, { status: 503, headers: responseHeaders })
  }

  const now = options.now ?? Date.now()
  const runInTransaction: DcrTransaction = options.transaction ?? (operation => withRestrictedDcrTransaction(db, boundWorkspaceId, operation))
  try {
    const outcome = await runInTransaction(async tx => {
      const allowed = await reserveAgentAttempt(tx, boundWorkspaceId, 'dcr', 'consent', now)
      if (!allowed) return { limited: true as const }
      const clientId = `dcr_${randomBytes(16).toString('base64url')}`
      await tx.insert(agentClients).values({
        workspaceId: boundWorkspaceId,
        id: clientId,
        name: clientName,
        redirectUris,
      })
      return { limited: false as const, clientId }
    })
    if (outcome.limited) {
      return Response.json({ error: 'temporarily_unavailable' }, { status: 429, headers: { ...responseHeaders, 'Retry-After': '60' } })
    }
    return Response.json(
      {
        client_id: outcome.clientId,
        client_name: clientName,
        redirect_uris: redirectUris,
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      },
      { status: 201, headers: responseHeaders },
    )
  } catch {
    return Response.json({ error: 'temporarily_unavailable' }, { status: 503, headers: responseHeaders })
  }
}
