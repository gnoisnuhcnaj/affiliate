import { describe, expect, it, vi } from 'vitest'
import { and, eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import {
  accounts,
  autoSchedulePublications,
  autoScheduleQueue,
  autoScheduleStages,
  contents,
  iamApplications,
  iamOrganizations,
  workspaceBridges,
  workspaceDevices,
  workspaces,
} from '@/db/schema'
import { ensureQueueRowForPlatform } from '@/lib/api-auto-schedule'
import { dispatchQueueMain } from '@/lib/provider-dispatch'
import { getPublicationCalendar } from '@/lib/publication-calendar'
import { availabilityForRow, usesMobileMcpForRow } from '@/lib/publication-dispatch'
import { findConflictingDeviceEntry } from '@/lib/publication-scheduling'
import { buildWorkspacePayload } from '@/lib/workspace-server'
import { assignAccountIdentityToDevice } from '@/lib/workspaces/device-account-slots'
import type { AccountDeviceSlotSummary } from '@/lib/device-slot-types'
import { createTestDb } from './helpers/test-db'

type TestDb = Awaited<ReturnType<typeof createTestDb>>

async function seedWorkspaceAndDevices(db: TestDb, opts?: { deviceAState?: string; deviceALastSeenAt?: string | null }) {
  const nowIso = new Date().toISOString()
  const orgId = `org-${nanoid(6)}`
  const appId = `app-${nanoid(6)}`
  const workspaceId = `ws-${nanoid(6)}`
  const bridgeId = `bridge-${nanoid(6)}`
  const deviceAId = `dev-a-${nanoid(6)}`
  const deviceBId = `dev-b-${nanoid(6)}`

  await db.insert(iamOrganizations).values({ id: orgId, name: 'Livou Org' })
  await db.insert(iamApplications).values({ id: appId, name: 'Affiliate App' })
  await db.insert(workspaces).values({
    id: workspaceId,
    organizationId: orgId,
    applicationId: appId,
    name: 'Livou Office',
    active: true,
  })
  await db.insert(workspaceBridges).values({
    id: bridgeId,
    workspaceId,
    hostId: `host-${nanoid(6)}`,
    name: 'Windows Office PC',
    lastSeenAt: nowIso,
  })
  await db.insert(workspaceDevices).values([
    {
      id: deviceAId,
      workspaceId,
      bridgeId,
      serial: 'SER-HP-A',
      name: 'HP A',
      state: opts?.deviceAState ?? 'device',
      lastSeenAt: opts?.deviceALastSeenAt !== undefined ? opts.deviceALastSeenAt : nowIso,
    },
    {
      id: deviceBId,
      workspaceId,
      bridgeId,
      serial: 'SER-HP-B',
      name: 'HP B',
      state: 'device',
      lastSeenAt: nowIso,
    },
  ])

  return { workspaceId, bridgeId, deviceAId, deviceBId }
}

async function seedContentWithDraft(db: TestDb, input: { id: string; code: string; accountUsername: string; caption?: string }) {
  await db.insert(contents).values({
    id: input.id,
    contentCode: input.code,
    filename: `${input.id}.jpg`,
    accountUsername: input.accountUsername,
  })
  await db.insert(autoSchedulePublications).values({
    id: `pub-${input.id}`,
    contentId: input.id,
    caption: input.caption ?? 'Caption siap upload mobile',
    commentText: '',
    commentBlocks: [],
    revision: 1,
  })
}

describe('Mobile MCP row availability rules', () => {
  const now = Date.parse('2099-11-03T02:00:00.000Z')
  const liveSlot: AccountDeviceSlotSummary = {
    deviceId: 'dev-a',
    deviceName: 'HP A',
    deviceState: 'device',
    deviceLastSeenAt: '2099-11-03T01:59:45.000Z',
    bridgeId: 'bridge-1',
    bridgeName: 'Windows PC',
    slotNumber: 1,
  }
  const offlineSlot: AccountDeviceSlotSummary = {
    ...liveSlot,
    deviceState: 'offline',
    deviceLastSeenAt: '2099-11-02T00:00:00.000Z',
  }

  it('routes mobile platforms to Mobile MCP when bound to an HP without an active API link', () => {
    for (const platform of ['tiktok', 'instagram', 'facebook', 'shopee']) {
      expect(
        usesMobileMcpForRow({
          platform,
          providerId: 'postnify',
          integrationId: null,
          connectionStatus: 'unknown',
          deviceSlot: liveSlot,
        }),
      ).toBe(true)
    }
  })

  it('keeps Threads and Buffer-connected Facebook on their API engine even when bound to an HP', () => {
    expect(
      usesMobileMcpForRow({
        platform: 'threads',
        providerId: 'buffer',
        integrationId: 'buf-1',
        connectionStatus: 'connected',
        deviceSlot: liveSlot,
      }),
    ).toBe(false)
    expect(
      usesMobileMcpForRow({
        platform: 'facebook',
        providerId: 'buffer',
        integrationId: 'buf-fb',
        connectionStatus: 'connected',
        deviceSlot: liveSlot,
      }),
    ).toBe(false)
  })

  it('reports live HP readiness, offline HP future scheduling, and unbound rejection accurately', () => {
    const shopeeLive = availabilityForRow(
      { platform: 'shopee', accountId: 'a1', status: 'pending', deviceSlot: liveSlot, now },
      false,
    )
    expect(shopeeLive).toMatchObject({ ready: true, supportedStages: 'main', reasonCode: 'ready' })

    const facebookLive = availabilityForRow(
      { platform: 'facebook', accountId: 'a2', status: 'pending', deviceSlot: liveSlot, now },
      false,
    )
    expect(facebookLive).toMatchObject({ ready: true, supportedStages: 'main_and_comment', reasonCode: 'ready' })

    const facebookOffline = availabilityForRow(
      { platform: 'facebook', accountId: 'a2', status: 'pending', deviceSlot: offlineSlot, now },
      false,
    )
    expect(facebookOffline).toMatchObject({
      ready: true,
      supportedStages: 'main_and_comment',
      reasonCode: 'device_offline',
    })

    const igOffline = availabilityForRow(
      { platform: 'instagram', accountId: 'a3', status: 'pending', deviceSlot: offlineSlot, now },
      false,
    )
    expect(igOffline).toMatchObject({ ready: true, supportedStages: 'main', reasonCode: 'device_offline' })

    const unboundShopee = availabilityForRow(
      { platform: 'shopee', accountId: 'a4', status: 'pending', deviceSlot: null, now },
      true,
    )
    expect(unboundShopee).toMatchObject({ ready: false, reasonCode: 'platform_unsupported' })
  })

  it('detects collisions strictly inside ±15 minutes on the same device', () => {
    const busy = [
      {
        queueId: 'q-1',
        contentId: 'c-1',
        contentCode: '001-S',
        accountId: 'acc-1',
        accountUsername: 'xyz',
        platform: 'tiktok',
        scheduledAt: '2099-11-03T02:00:00.000Z',
        status: 'progress',
      },
    ]
    expect(findConflictingDeviceEntry('2099-11-03T02:00:00.000Z', busy, 'q-2')?.queueId).toBe('q-1')
    expect(findConflictingDeviceEntry('2099-11-03T02:14:00.000Z', busy, 'q-2')?.queueId).toBe('q-1')
    expect(findConflictingDeviceEntry('2099-11-03T02:15:00.000Z', busy, 'q-2')).toBeNull()
    expect(findConflictingDeviceEntry('2099-11-03T02:00:00.000Z', busy, 'q-1')).toBeNull()
  })
})

describe('Mobile MCP scheduling, collision guard, calendar, and Workspace payload', () => {
  it('schedules tiktok, instagram, facebook, and shopee on HP A, blocks <15m same-HP collisions across accounts, and allows parallel HP B', async () => {
    const db = await createTestDb()
    const { workspaceId, deviceAId, deviceBId } = await seedWorkspaceAndDevices(db)

    await db.insert(accounts).values([
      { id: 'acc-s-tt', platform: 'tiktok', username: 'sliceoflivou' },
      { id: 'acc-s-ig', platform: 'instagram', username: '@sliceoflivou' },
      { id: 'acc-s-fb', platform: 'facebook', username: 'sliceoflivou' },
      { id: 'acc-s-sh', platform: 'shopee', username: 'sliceoflivou' },
      { id: 'acc-x-tt', platform: 'tiktok', username: 'xyz' },
      { id: 'acc-b-ig', platform: 'instagram', username: 'otherbrand' },
    ])

    await assignAccountIdentityToDevice(db, workspaceId, { deviceId: deviceAId, identityUsername: 'sliceoflivou', slotNumber: 1 })
    await assignAccountIdentityToDevice(db, workspaceId, { deviceId: deviceAId, identityUsername: 'xyz', slotNumber: 2 })
    await assignAccountIdentityToDevice(db, workspaceId, { deviceId: deviceBId, identityUsername: 'otherbrand', slotNumber: 1 })

    await seedContentWithDraft(db, { id: 'c-slice', code: '010-S', accountUsername: 'sliceoflivou' })
    await seedContentWithDraft(db, { id: 'c-xyz', code: '011-S', accountUsername: 'xyz' })
    await seedContentWithDraft(db, { id: 'c-other', code: '012-S', accountUsername: 'otherbrand' })

    const qSliceTt = await ensureQueueRowForPlatform(db, 'c-slice', 'tiktok')
    const qSliceIg = await ensureQueueRowForPlatform(db, 'c-slice', 'instagram')
    const qSliceFb = await ensureQueueRowForPlatform(db, 'c-slice', 'facebook')
    const qSliceSh = await ensureQueueRowForPlatform(db, 'c-slice', 'shopee')
    const qXyzTt = await ensureQueueRowForPlatform(db, 'c-xyz', 'tiktok')
    const qOtherIg = await ensureQueueRowForPlatform(db, 'c-other', 'instagram')

    expect(qSliceTt).toBeTruthy()
    expect(qSliceIg).toBeTruthy()
    expect(qSliceFb).toBeTruthy()
    expect(qSliceSh).toBeTruthy()
    expect(qXyzTt).toBeTruthy()
    expect(qOtherIg).toBeTruthy()

    // 09:00 WIB on HP A for @sliceoflivou (TikTok) succeeds
    const r1 = await dispatchQueueMain(db, qSliceTt!, 1, '2099-11-03T09:00:00+07:00')
    expect(r1.ok).toBe(true)
    expect(r1.stage).toBe('progress')

    const [stage1] = await db
      .select()
      .from(autoScheduleStages)
      .where(and(eq(autoScheduleStages.queueId, qSliceTt!), eq(autoScheduleStages.kind, 'main')))
    expect(stage1?.providerId).toBe('mobile-mcp')
    expect(stage1?.providerAccountId).toBe(deviceAId)
    expect(stage1?.status).toBe('progress')
    expect(stage1?.submissionSnapshot?.publicationMode).toBe('mobile_device')
    expect(stage1?.submissionSnapshot?.deviceId).toBe(deviceAId)
    expect(stage1?.submissionSnapshot?.deviceSlotNumber).toBe(1)

    // 09:10 WIB on HP A for @xyz (Slot 2) collides (< 15 min & inside @sliceoflivou's 1-hour block)
    const collision = await dispatchQueueMain(db, qXyzTt!, 1, '2099-11-03T09:10:00+07:00')
    expect(collision.ok).toBe(false)
    expect(collision.error).toMatch(/bentrok.*HP A.*@sliceoflivou/i)

    // 09:30 WIB and 09:50 WIB on HP A for @xyz are also blocked by @sliceoflivou's exclusive 1-hour block [09:00, 10:00)
    const blockCollisionMid = await dispatchQueueMain(db, qXyzTt!, 1, '2099-11-03T09:30:00+07:00')
    expect(blockCollisionMid.ok).toBe(false)
    expect(blockCollisionMid.error).toMatch(/bentrok.*HP A.*@sliceoflivou/i)
    const blockCollisionLate = await dispatchQueueMain(db, qXyzTt!, 1, '2099-11-03T09:50:00+07:00')
    expect(blockCollisionLate.ok).toBe(false)
    expect(blockCollisionLate.error).toMatch(/bentrok.*HP A.*@sliceoflivou/i)

    // Same account @sliceoflivou can pack its own 4 platforms at +00/+15/+30/+45 inside [09:00, 10:00)
    expect((await dispatchQueueMain(db, qSliceIg!, 1, '2099-11-03T09:15:00+07:00')).ok).toBe(true)
    expect((await dispatchQueueMain(db, qSliceFb!, 1, '2099-11-03T09:30:00+07:00')).ok).toBe(true)
    expect((await dispatchQueueMain(db, qSliceSh!, 1, '2099-11-03T09:45:00+07:00')).ok).toBe(true)

    // 10:00 WIB on HP A for @xyz (immediately after @sliceoflivou's 1-hour block) succeeds!
    const r2 = await dispatchQueueMain(db, qXyzTt!, 1, '2099-11-03T10:00:00+07:00')
    expect(r2.ok).toBe(true)

    // 09:00 WIB on HP B for @otherbrand succeeds in parallel with HP A!
    const parallel = await dispatchQueueMain(db, qOtherIg!, 1, '2099-11-03T09:00:00+07:00')
    expect(parallel.ok).toBe(true)

    // Calendar for @sliceoflivou (TikTok on HP A) returns device info + deviceBusyEntries from @xyz and @sliceoflivou's other platforms on HP A, but NOT HP B
    const cal = await getPublicationCalendar(db, qSliceTt!, '2099-11')
    expect(cal?.device).toMatchObject({
      id: deviceAId,
      name: 'HP A',
      bridgeName: 'Windows Office PC',
      slotNumber: 1,
    })
    expect(cal?.entries.map((entry) => entry.queueId)).toEqual([qSliceTt])
    expect(cal?.deviceBusyEntries?.map((entry) => entry.queueId).sort()).toEqual(
      [qXyzTt!, qSliceIg!, qSliceFb!, qSliceSh!].sort(),
    )
    expect(cal?.deviceBusyEntries?.some((entry) => entry.queueId === qOtherIg)).toBe(false)
  })

  it('attaches deviceSlot on Workspace contents & rows with constant SELECT count', async () => {
    const db = await createTestDb()
    const { workspaceId, deviceAId } = await seedWorkspaceAndDevices(db)

    await db.insert(accounts).values([
      { id: 'acc-ig', platform: 'instagram', username: 'sliceoflivou' },
      { id: 'acc-sh', platform: 'shopee', username: 'sliceoflivou' },
    ])
    await assignAccountIdentityToDevice(db, workspaceId, { deviceId: deviceAId, identityUsername: 'sliceoflivou', slotNumber: 1 })
    await seedContentWithDraft(db, { id: 'c1', code: '001-S', accountUsername: 'sliceoflivou' })
    await db.insert(autoScheduleQueue).values({
      id: 'q1',
      contentId: 'c1',
      accountId: 'acc-ig',
      platform: 'instagram',
      caption: 'Caption',
      productIds: '[]',
      scheduledFor: '2099-11-03',
    })

    const selects = vi.spyOn(db, 'select')
    const first = await buildWorkspacePayload(db)
    const initialSelectCount = selects.mock.calls.length
    expect(first.contents[0]?.deviceSlot).toMatchObject({ deviceId: deviceAId, deviceName: 'HP A', slotNumber: 1 })
    expect(first.rows[0]?.auto.ready).toBe(true)
    expect(first.rows[0]?.auto.reasonCode).toBe('ready')
    expect(first.rows[0]?.deviceSlot?.deviceName).toBe('HP A')

    await seedContentWithDraft(db, { id: 'c2', code: '002-S', accountUsername: 'sliceoflivou' })
    await db.insert(autoScheduleQueue).values({
      id: 'q2',
      contentId: 'c2',
      accountId: 'acc-sh',
      platform: 'shopee',
      caption: 'Caption 2',
      productIds: '[]',
      scheduledFor: '2099-11-03',
    })

    selects.mockClear()
    const second = await buildWorkspacePayload(db)
    expect(second.rows).toHaveLength(2)
    expect(selects.mock.calls.length).toBe(initialSelectCount)
    selects.mockRestore()
  })
})
