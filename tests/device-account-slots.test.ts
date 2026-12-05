import { describe, expect, it } from 'vitest'
import { sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import {
  accounts,
  iamApplications,
  iamOrganizations,
  workspaceBridges,
  workspaceDeviceBindings,
  workspaceDevices,
  workspaces,
} from '@/db/schema'
import { listAccounts } from '@/lib/api-accounts'
import {
  assignAccountIdentityToDevice,
  getAccountDeviceSlotMap,
  listWorkspaceDeviceAccountSlots,
  unassignAccountIdentityFromDevice,
} from '@/lib/workspaces/device-account-slots'
import { WorkspaceConflictError } from '@/lib/workspaces/errors'

async function seedWorkspaceAndDevices(
  db: Awaited<ReturnType<typeof createTestDb>>,
  options: { revokeBridge?: boolean } = {},
) {
  const workspaceId = 'ws-office'
  const bridgeId = 'bridge_1'
  const deviceAId = 'dev_hp_a'
  const deviceBId = 'dev_hp_b'

  await db.insert(iamOrganizations).values({ id: 'org-1', name: 'Office Org' })
  await db.insert(iamApplications).values({ id: 'app-1', name: 'Affiliate' })

  await db.insert(workspaces).values({
    id: workspaceId,
    organizationId: 'org-1',
    applicationId: 'app-1',
    name: 'Office Workspace',
    active: true,
  })

  await db.insert(workspaceBridges).values({
    id: bridgeId,
    workspaceId,
    name: 'PC Studio 1',
    hostId: 'host-1',
    revokedAt: options.revokeBridge ? new Date().toISOString() : null,
  })

  await db.insert(workspaceDevices).values([
    {
      id: deviceAId,
      workspaceId,
      bridgeId,
      serial: 'SER-A',
      name: 'HP A · Samsung A15',
      state: 'device',
      lastSeenAt: new Date().toISOString(),
    },
    {
      id: deviceBId,
      workspaceId,
      bridgeId,
      serial: 'SER-B',
      name: 'HP B · Redmi 13C',
      state: 'device',
      lastSeenAt: new Date().toISOString(),
    },
  ])

  return { workspaceId, bridgeId, deviceAId, deviceBId }
}

async function seedAccount(
  db: Awaited<ReturnType<typeof createTestDb>>,
  input: {
    platform: string
    username: string
    workspaceId?: string | null
    status?: string
    archivedAt?: string | null
  },
) {
  const id = nanoid()
  await db.insert(accounts).values({
    id,
    workspaceId: input.workspaceId ?? null,
    platform: input.platform,
    username: input.username,
    status: input.status ?? 'active',
    archivedAt: input.archivedAt ?? null,
    automateTool: 'mobile-mcp',
  })
  return id
}

describe('workspace device account slots (max 2 Akun Konten per HP)', () => {
  it('groups multi-platform accounts of one identity into a single slot and caps each device at 2 identities', async () => {
    const db = await createTestDb()
    const { workspaceId, deviceAId, deviceBId } = await seedWorkspaceAndDevices(db)

    // Identity 1: sliceoflivou across 4 platforms (legacy workspaceId=null + workspace-scoped row)
    const scopedTiktokId = await seedAccount(db, {
      platform: 'tiktok',
      username: '@SliceOfLivou',
      workspaceId,
    })
    await seedAccount(db, { platform: 'instagram', username: 'sliceoflivou' })
    await seedAccount(db, { platform: 'facebook', username: '@sliceoflivou' })
    await seedAccount(db, { platform: 'shopee', username: 'SliceOfLivou' })

    // Identity 2: xyz
    await seedAccount(db, { platform: 'tiktok', username: 'xyz' })
    await seedAccount(db, { platform: 'shopee', username: '@XYZ' })

    // Identity 3: livo.beauty
    await seedAccount(db, { platform: 'tiktok', username: 'livo.beauty' })

    // Assign sliceoflivou -> HP A (occupies Slot 1 across all 4 platforms)
    const first = await assignAccountIdentityToDevice(db, workspaceId, {
      deviceId: deviceAId,
      identityUsername: '@SliceOfLivou',
    })
    expect(first).toEqual({
      ok: true,
      deviceId: deviceAId,
      identityUsername: 'sliceoflivou',
      slotNumber: 1,
      changed: true,
    })

    // Sync workspace_device_bindings for workspace-scoped account rows
    const bindings = await db.select().from(workspaceDeviceBindings)
    expect(bindings).toEqual([
      { workspaceId, accountId: scopedTiktokId, deviceId: deviceAId, revision: 1 },
    ])

    // Assign xyz -> HP A (occupies Slot 2; now HP A is 2/2 full)
    const second = await assignAccountIdentityToDevice(db, workspaceId, {
      deviceId: deviceAId,
      identityUsername: 'xyz',
    })
    expect(second).toEqual({
      ok: true,
      deviceId: deviceAId,
      identityUsername: 'xyz',
      slotNumber: 2,
      changed: true,
    })

    // 3rd identity on HP A must be rejected
    await expect(
      assignAccountIdentityToDevice(db, workspaceId, {
        deviceId: deviceAId,
        identityUsername: 'livo.beauty',
      }),
    ).rejects.toThrowError(new WorkspaceConflictError('Batas maksimal 2 akun per HP sudah tercapai pada perangkat ini'))

    // Same identity cannot be bound to HP B while still bound to HP A
    await expect(
      assignAccountIdentityToDevice(db, workspaceId, {
        deviceId: deviceBId,
        identityUsername: 'sliceoflivou',
      }),
    ).rejects.toThrowError(/HP A · Samsung A15 \(Slot 1\/2\)/)

    // 3rd identity CAN be bound to HP B (parallel multi-HP)
    const third = await assignAccountIdentityToDevice(db, workspaceId, {
      deviceId: deviceBId,
      identityUsername: 'livo.beauty',
    })
    expect(third.slotNumber).toBe(1)

    const listed = await listWorkspaceDeviceAccountSlots(db, workspaceId)
    expect(listed.maxSlotsPerDevice).toBe(2)
    expect(listed.slotsByDevice[deviceAId]).toHaveLength(2)
    expect(listed.slotsByDevice[deviceAId][0]?.platforms).toEqual([
      'facebook',
      'instagram',
      'shopee',
      'tiktok',
    ])
    expect(listed.slotsByDevice[deviceBId]).toHaveLength(1)

    // listAccounts resolves deviceSlot consistently for every platform row of sliceoflivou
    const accountViews = await listAccounts(db)
    const sliceRows = accountViews.filter((row) => row.username.toLowerCase().includes('sliceoflivou'))
    expect(sliceRows).toHaveLength(4)
    for (const row of sliceRows) {
      expect(row.deviceSlot).toMatchObject({
        deviceId: deviceAId,
        deviceName: 'HP A · Samsung A15',
        slotNumber: 1,
      })
    }

    // Direct SQL CHECK constraint refuses slot_number = 3 at the database layer
    await expect(
      db.execute(
        sql`INSERT INTO workspace_device_account_slots (workspace_id, device_id, identity_username, slot_number, created_at, updated_at)
            VALUES (${workspaceId}, ${deviceAId}, 'bypass_attempt', 3, '2026-12-04T00:00:00.000Z', '2026-12-04T00:00:00.000Z')`,
      ),
    ).rejects.toThrow()
  })

  it('allows unassigning an identity to free the slot and rejects revoked bridges or archived accounts', async () => {
    const db = await createTestDb()
    const { workspaceId, bridgeId, deviceAId } = await seedWorkspaceAndDevices(db)

    await seedAccount(db, { platform: 'tiktok', username: 'alpha' })
    await seedAccount(db, { platform: 'tiktok', username: 'beta' })
    await seedAccount(db, { platform: 'tiktok', username: 'gamma' })
    await seedAccount(db, {
      platform: 'tiktok',
      username: 'archived_user',
      archivedAt: '2026-12-01T00:00:00.000Z',
    })

    await assignAccountIdentityToDevice(db, workspaceId, { deviceId: deviceAId, identityUsername: 'alpha' })
    await assignAccountIdentityToDevice(db, workspaceId, { deviceId: deviceAId, identityUsername: 'beta' })

    const removed = await unassignAccountIdentityFromDevice(db, workspaceId, '@Beta')
    expect(removed).toEqual({ ok: true, removed: true, deviceId: deviceAId, slotNumber: 2 })

    const slotMapBefore = await getAccountDeviceSlotMap(db, workspaceId)
    expect(slotMapBefore.has('beta')).toBe(false)
    expect(slotMapBefore.get('alpha')?.slotNumber).toBe(1)

    // Freed slot 2 can now be taken by gamma
    const reused = await assignAccountIdentityToDevice(db, workspaceId, {
      deviceId: deviceAId,
      identityUsername: 'gamma',
    })
    expect(reused.slotNumber).toBe(2)

    // Archived or missing accounts are rejected
    await expect(
      assignAccountIdentityToDevice(db, workspaceId, {
        deviceId: deviceAId,
        identityUsername: 'archived_user',
      }),
    ).rejects.toThrowError(new WorkspaceConflictError('Akun tidak ditemukan atau sudah diarsipkan'))

    // Revoking the bridge blocks new slot assignments and hides active slot lookup
    await db
      .update(workspaceBridges)
      .set({ revokedAt: new Date().toISOString() })
      .where(sql`${workspaceBridges.id} = ${bridgeId}`)

    await expect(
      assignAccountIdentityToDevice(db, workspaceId, {
        deviceId: deviceAId,
        identityUsername: 'beta',
      }),
    ).rejects.toThrowError(new WorkspaceConflictError('Perangkat tidak ditemukan atau koneksi PC sudah dicabut'))

    expect((await getAccountDeviceSlotMap(db, workspaceId)).size).toBe(0)
  })
})
