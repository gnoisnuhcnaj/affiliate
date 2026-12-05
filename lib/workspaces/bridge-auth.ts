import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import { sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import type { VerifiedBridgeScope } from './device-jobs'
import { assertConfiguredInventoryContext } from '@/lib/agent-auth/internal-inventory-policy'
import { WorkspaceAccessError, WorkspaceInputError } from './errors'
const hash = (value: string) => createHash('sha256').update(value).digest('hex')
type ScopeRow = { bridge_id: string; workspace_id: string; generation: number }
function scopeFromRows(rows: ScopeRow[]): VerifiedBridgeScope | null {
  if (rows.length !== 1 || !rows[0].bridge_id || !rows[0].workspace_id || !Number.isSafeInteger(rows[0].generation)) return null
  try { assertConfiguredInventoryContext(rows[0].workspace_id) }
  catch { throw new WorkspaceAccessError('Bridge di luar scope inventory internal') }
  return { bridgeId: rows[0].bridge_id, workspaceId: rows[0].workspace_id, generation: rows[0].generation }
}

/** Requires EXECUTE on a narrow SECURITY DEFINER function, not SELECT on all bridge credentials. */
export async function redeemScopedBridgePairing(db: DbConnection, bridgeId: string, code: string) {
  if (!/^[A-Za-z0-9_-]{21}$/.test(bridgeId) || !/^wpair_[A-Za-z0-9_-]{32}$/.test(code)) throw new WorkspaceInputError('Kode pairing tidak valid')
  const token = `wbridge_${bridgeId}_${randomBytes(32).toString('base64url')}`
  return db.transaction(async transaction => {
    const tx = transaction as DbConnection
    const result = await tx.execute(sql`select * from public.workspace_bridge_redeem(${bridgeId}, ${hash(code)}, ${hash(token)})`)
    const scope = scopeFromRows(('rows' in result ? result.rows : result) as ScopeRow[])
    if (!scope) throw new WorkspaceAccessError('Kode pairing tidak valid atau kedaluwarsa')
    return { token, ...scope }
  })
}

export async function resolveScopedBridgeCredential(db: DbConnection, token: string): Promise<VerifiedBridgeScope | null> {
  const parsed = /^wbridge_([A-Za-z0-9_-]{21})_([A-Za-z0-9_-]{43})$/.exec(token)
  if (!parsed) return null
  const result = await db.execute(sql`select * from public.workspace_bridge_verify(${parsed[1]}, ${hash(token)})`)
  return scopeFromRows(('rows' in result ? result.rows : result) as ScopeRow[])
}

/** Authenticates before choosing workspace; no caller-supplied tenant/generation is trusted. */
export async function withScopedBridgeTransaction<T>(db: DbConnection, token: string, operation: (tx: DbConnection, scope: VerifiedBridgeScope) => Promise<T>) {
  return db.transaction(async transaction => {
    const tx = transaction as DbConnection
    const role = await tx.execute(sql`select rolsuper, rolbypassrls from pg_roles where rolname=current_user`)
    const rows = ('rows' in role ? role.rows : role) as Array<{ rolsuper: boolean; rolbypassrls: boolean }>
    if (rows.length !== 1 || rows[0].rolsuper || rows[0].rolbypassrls) throw new WorkspaceAccessError('Role bridge tidak boleh superuser/BYPASSRLS')
    const owned = await tx.execute(sql`select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in ('workspace_bridges','workspace_devices','workspace_device_bindings','workspace_device_account_slots','workspace_device_jobs','workspace_launch_jobs','workspace_mobile_commands','native_mobile_sessions','native_mobile_jobs') and pg_has_role(current_user,c.relowner,'USAGE')`)
    if (('rows' in owned ? owned.rows : owned).length) throw new WorkspaceAccessError('Role bridge tidak boleh menjadi pemilik tabel')
    const scope = await resolveScopedBridgeCredential(tx, token)
    if (!scope) throw new WorkspaceAccessError('Credential bridge tidak berlaku')
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`bridge-credential:${scope.bridgeId}`}))`)
    const fresh = await resolveScopedBridgeCredential(tx, token)
    if (!fresh || fresh.generation !== scope.generation || fresh.workspaceId !== scope.workspaceId) throw new WorkspaceAccessError('Credential bridge dicabut')
    await tx.execute(sql`select set_config('app.workspace_id', ${fresh.workspaceId}, true)`)
    return operation(tx, fresh)
  })
}
