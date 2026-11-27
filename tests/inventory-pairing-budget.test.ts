import { expect, it } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { iamOrganizations, iamApplications, workspaces, workspaceBridges } from '@/db/schema'
import { reserveInventoryPairing } from '@/lib/agent-auth/inventory-pairing-budget'
it('bounds all historical allocations and persists a fixed per-workspace creation window', async () => {
  const db = await createTestDb()
  await db.insert(iamOrganizations).values([{ id: 'budget-org', name: 'Test' }, { id: 'budget-other', name: 'Other' }])
  await db.insert(iamApplications).values({ id: 'budget-app', name: 'Test' })
  await db.insert(workspaces).values([{ id: 'budget-one', name: 'One', organizationId: 'budget-org', applicationId: 'budget-app' }, { id: 'budget-full', name: 'Full', organizationId: 'budget-other', applicationId: 'budget-app' }])
  for (let i = 0; i < 10; i++) expect(await db.transaction(tx => reserveInventoryPairing(tx, 'budget-one'))).toBe(true)
  expect(await db.transaction(tx => reserveInventoryPairing(tx, 'budget-one'))).toBe(false)
  await db.insert(workspaceBridges).values(Array.from({ length: 100 }, (_, i) => ({ id: 'budget-bridge-' + i, workspaceId: 'budget-full', name: 'Retained', hostId: 'budget-host-' + i, revokedAt: new Date().toISOString() })))
  expect(await db.transaction(tx => reserveInventoryPairing(tx, 'budget-full'))).toBe(false)
})
