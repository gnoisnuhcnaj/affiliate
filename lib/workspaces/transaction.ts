import 'server-only'
import { sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { resolveWorkspaceContext, type VerifiedWorkspacePrincipal, type WorkspaceContext } from './context'

/** Internal transaction seam: role provisioning and production RLS coverage remain release gates. */
export async function withWorkspaceTransaction<T>(db: DbConnection, principal: VerifiedWorkspacePrincipal, workspaceId: string, operation: (tx: DbConnection, context: WorkspaceContext) => Promise<T>) {
  return db.transaction(async transaction => {
    const tx = transaction as DbConnection
    {
      const result = await tx.execute(sql`select rolsuper, rolbypassrls from pg_roles where rolname = current_user`)
      const rows = ('rows' in result ? result.rows : result) as Array<{ rolsuper: boolean; rolbypassrls: boolean }>
      if (rows.length !== 1 || rows[0].rolsuper || rows[0].rolbypassrls) throw new Error('Workspace runtime wajib memakai role non-superuser tanpa BYPASSRLS')
      const owned = await tx.execute(sql`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname in ('workspace_settings', 'workspace_media', 'workspace_bridges', 'workspace_devices', 'workspace_device_bindings', 'workspace_device_account_slots', 'workspace_device_jobs', 'workspace_launch_jobs', 'workspace_mobile_commands', 'native_mobile_sessions', 'native_mobile_jobs', 'native_mcp_client_sessions', 'native_operation_consents', 'native_resource_ownerships', 'native_operation_requests', 'agent_delegations', 'agent_delegation_devices', 'agent_access_tokens', 'agent_authorization_codes', 'agent_clients', 'agent_consent_requests', 'agent_token_families', 'agent_refresh_tokens') and pg_has_role(current_user, c.relowner, 'USAGE')`)
      if (('rows' in owned ? owned.rows : owned).length) throw new Error('Workspace runtime tidak boleh menjadi pemilik tabel atau mewarisi role pemilik')
    }
    const context = await resolveWorkspaceContext(tx, principal, workspaceId)
    if (!context) throw new Error('Akses workspace ditolak')
    // true = transaction-local; COMMIT/ROLLBACK resets this on pooled connections.
    await tx.execute(sql`select set_config('app.workspace_id', ${context.workspaceId}, true)`)
    return operation(tx, context)
  })
}
