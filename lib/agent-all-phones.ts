import 'server-only'
import { and, eq, inArray, isNull, notInArray } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { agentDelegationDevices, agentDelegations, workspaceBridges, workspaceDevices } from '@/db/schema'
import { AGENT_CONTROL_SCOPE } from './agent-auth/contract'
import { grantSetting } from './agent-grant-setting'
import { getInternalInventoryPrefs } from './internal-inventory-prefs'

/**
 * Agents approved for every phone, later ones included (ADR-0107). Agents approved while phones
 * were still ticked one by one are not in here and keep exactly what was ticked.
 */
const allPhones = grantSetting('agent_all_phones_v1')
export const listAllPhonesGrants = allPhones.list
export const setAllPhonesGrant = allPhones.set

/** Adds phones that joined after the approval. Phones removed from the Devices page stay out. */
export async function includeNewPhones(db: DbConnection, workspaceId: string): Promise<void> {
  const ids = [...(await allPhones.list(db))]
  if (ids.length === 0) return
  const { hiddenDeviceIds } = await getInternalInventoryPrefs(db)
  const missing = await db
    .select({
      workspaceId: workspaceDevices.workspaceId,
      delegationId: agentDelegations.id,
      deviceId: workspaceDevices.id,
    })
    .from(agentDelegations)
    .innerJoin(workspaceDevices, eq(workspaceDevices.workspaceId, agentDelegations.workspaceId))
    .innerJoin(
      workspaceBridges,
      and(
        eq(workspaceBridges.workspaceId, workspaceDevices.workspaceId),
        eq(workspaceBridges.id, workspaceDevices.bridgeId),
        isNull(workspaceBridges.revokedAt),
      ),
    )
    .leftJoin(
      agentDelegationDevices,
      and(
        eq(agentDelegationDevices.workspaceId, workspaceDevices.workspaceId),
        eq(agentDelegationDevices.delegationId, agentDelegations.id),
        eq(agentDelegationDevices.deviceId, workspaceDevices.id),
      ),
    )
    .where(
      and(
        eq(agentDelegations.workspaceId, workspaceId),
        eq(agentDelegations.scope, AGENT_CONTROL_SCOPE),
        isNull(agentDelegations.revokedAt),
        inArray(agentDelegations.id, ids),
        isNull(agentDelegationDevices.deviceId),
        ...(hiddenDeviceIds.length > 0 ? [notInArray(workspaceDevices.id, hiddenDeviceIds)] : []),
      ),
    )
  if (missing.length > 0) await db.insert(agentDelegationDevices).values(missing).onConflictDoNothing()
}
