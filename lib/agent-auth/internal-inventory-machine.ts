import 'server-only'
import { Pool } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { sql } from 'drizzle-orm'
import * as schema from '@/db/schema'
import type { DbConnection } from '@/db'
import { getInternalInventoryBinding, validateInternalInventoryBinding } from './internal-inventory-policy'
import { agentServiceUnavailable } from './http'
import { handleWorkspaceBridgeRequest } from '@/lib/workspaces/bridge-protocol'

let machine: DbConnection | undefined

/** Pair/heartbeat only. No grant/token/session/business reads or job executor routing. */
export async function withInternalInventoryMachine(request: Request): Promise<Response> {
  try {
    const binding = getInternalInventoryBinding()
    if (!machine) {
      const url = process.env.INVENTORY_MACHINE_DATABASE_URL?.trim()
      if (!url || !['postgres:', 'postgresql:'].includes(new URL(url).protocol)) throw new Error('Dedicated inventory machine database required')
      machine = drizzle(new Pool({ connectionString: url, max: 2, connectionTimeoutMillis: 5000, statement_timeout: 8000 }), { schema })
    }
    const result = await machine.execute(sql`select 1 from pg_roles r where r.rolname=current_user and not r.rolsuper and not r.rolbypassrls and not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','iam') and c.relkind in ('r','p') and pg_has_role(current_user,c.relowner,'USAGE'))`)
    if (('rows' in result ? result.rows : result).length !== 1) throw new Error('Restricted inventory machine role required')
    await validateInternalInventoryBinding(machine, binding)
    return handleWorkspaceBridgeRequest(request, machine, 'inventory')
  } catch { return agentServiceUnavailable() }
}
