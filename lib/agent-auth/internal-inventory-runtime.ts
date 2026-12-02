import 'server-only'
import { Pool } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { sql } from 'drizzle-orm'
import * as schema from '@/db/schema'
import type { DbConnection } from '@/db'
import { agentServiceUnavailable } from './http'
import { getInternalInventoryBinding, validateInternalInventoryBinding } from './internal-inventory-policy'

let database: DbConnection | undefined
/** Configuration + restricted-role gate only; does not require the workspace row yet.
 * Activation needs this to break the registration chicken-and-egg safely.
 */
export async function getInternalInventoryRuntimeConnection() {
  const binding = getInternalInventoryBinding()
  if (!database) {
    const url = process.env.AGENT_RUNTIME_DATABASE_URL?.trim()
    if (!url || !['postgres:', 'postgresql:'].includes(new URL(url).protocol)) throw new Error('Dedicated inventory agent database required')
    database = drizzle(new Pool({ connectionString: url, max: 4, connectionTimeoutMillis: 5000, statement_timeout: 10_000 }), { schema })
  }
  const role = await database.execute(sql`select 1 from pg_roles r where r.rolname=current_user and not r.rolsuper and not r.rolbypassrls and not exists (select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','iam') and c.relkind in ('r','p') and pg_has_role(current_user,c.relowner,'USAGE'))`)
  if (('rows' in role ? role.rows : role).length !== 1) throw new Error('Restricted internal inventory runtime required')
  return { db: database, origin: binding.origin, binding }
}
/** Separate inventory-only runtime. The customer/business/native wrappers remain unchanged. */
export async function getInternalInventoryRuntime() {
  const runtime = await getInternalInventoryRuntimeConnection()
  await validateInternalInventoryBinding(runtime.db, runtime.binding)
  return runtime
}
export async function withInternalInventoryRoute(run: (runtime: Awaited<ReturnType<typeof getInternalInventoryRuntime>>) => Promise<Response>) {
  try { getInternalInventoryBinding() } catch { return agentServiceUnavailable() }
  try { return await run(await getInternalInventoryRuntime()) } catch { return agentServiceUnavailable() }
}
export function withInternalInventoryMetadata(build: (origin: string) => object) {
  try {
    const binding = getInternalInventoryBinding()
    return Response.json(build(binding.origin), { headers: { 'Cache-Control': 'no-store' } })
  } catch { return agentServiceUnavailable() }
}
