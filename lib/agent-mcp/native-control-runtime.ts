import 'server-only'
import { Pool } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { sql } from 'drizzle-orm'
import * as schema from '@/db/schema'
import type { DbConnection } from '@/db'
import { getNativeControlBinding, getNativeControlDatabaseUrls, nativeControlConfigured, type NativeControlBinding } from './native-control-policy'

/** Every native pool must be a non-owner, non-superuser, non-BYPASSRLS login. A caller cannot
 * trade that check for grants: the grant templates are reviewed separately.
 */
const restrictedRole = sql`select current_user as role_name from pg_roles r where r.rolname = current_user and not r.rolsuper and not r.rolbypassrls and not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public', 'iam') and c.relkind in ('r', 'p') and pg_has_role(current_user, c.relowner, 'USAGE'))`

const pools: { user?: DbConnection; machine?: DbConnection; authority?: DbConnection } = {}

function pool(role: 'user' | 'machine' | 'authority', url: string, max: number) {
  pools[role] ??= drizzle(new Pool({ connectionString: url, max, connectionTimeoutMillis: 5000, statement_timeout: 15_000, ...(role === 'authority' ? { options: '-c default_transaction_read_only=on' } : {}) }), { schema })
  return pools[role]
}

async function requireRestricted(db: DbConnection) {
  const result = await db.execute(restrictedRole)
  const rows = ('rows' in result ? result.rows : result) as Array<{ role_name: string }>
  if (rows.length !== 1 || !rows[0].role_name) throw new Error('Restricted native control role required')
  return rows[0].role_name
}

/** Validates the configured workspace against actual registry state. Never creates or backfills. */
async function validateBinding(db: DbConnection, binding: NativeControlBinding) {
  const rows = await db.select({ organizationId: schema.workspaces.organizationId, applicationId: schema.workspaces.applicationId, active: schema.workspaces.active })
    .from(schema.workspaces).where(sql`${schema.workspaces.id} = ${binding.workspaceId}`).limit(2)
  if (rows.length !== 1 || !rows[0].active || rows[0].organizationId !== binding.organizationId || rows[0].applicationId !== binding.applicationId) throw new Error('Native control workspace registration mismatch')
}

export interface NativeControlRuntime {
  binding: NativeControlBinding
  user: DbConnection
  machine: DbConnection
  authority: DbConnection
}

/** Three dedicated pools, opened only for an explicit, fully configured deployment. */
export async function getNativeControlRuntime(): Promise<NativeControlRuntime> {
  const binding = getNativeControlBinding()
  const urls = getNativeControlDatabaseUrls()
  const user = pool('user', urls.user, 4)
  const machine = pool('machine', urls.machine, 2)
  const authority = pool('authority', urls.authority, 2)
  if (new Set([user, machine, authority]).size !== 3) throw new Error('Native control pools must be distinct')
  const roles = await Promise.all([requireRestricted(user), requireRestricted(machine), requireRestricted(authority)])
  if (new Set(roles).size !== 3) throw new Error('Native control effective roles must be distinct')
  await validateBinding(user, binding)
  return { binding, user, machine, authority }
}

const unavailable = () => Response.json({ error: 'temporarily_unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } })

/** Fail closed before any pool allocation when the feature is disabled or misconfigured. */
export async function withNativeControlRoute(run: (runtime: NativeControlRuntime) => Promise<Response>): Promise<Response> {
  if (!nativeControlConfigured()) return unavailable()
  try { return await run(await getNativeControlRuntime()) } catch { return unavailable() }
}
