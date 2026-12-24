import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
  accounts,
  autoSchedulePublications,
  autoScheduleStages,
  contents,
  devicePlatformAccountSlots,
  devicePlatformStates,
  iamApplications,
  iamOrganizations,
  mobileDeviceExecutionLogs,
  workspaceBridges,
  workspaceDevices,
  workspaces,
} from '@/db/schema'
import { ensureQueueRowForPlatform } from '@/lib/api-auto-schedule'
import { completeMobileUploadJob, pollDueMobileUploadJobs } from '@/lib/mobile-upload-runner'
import { dispatchQueueMain } from '@/lib/provider-dispatch'
import { getPublicationCalendar } from '@/lib/publication-calendar'
import { findConflictingDeviceEntry } from '@/lib/publication-scheduling'
import { assignPlatformAccountToDevice } from '@/lib/workspaces/device-account-slots'
import { createTestDb } from './helpers/test-db'

/**
 * One `groupName` may join platform accounts whose handles differ. Schedules are
 * blocked per group, while the phone itself only ever knows the real handle.
 */
async function seedGroupedPhone() {
  const db = await createTestDb()
  const workspaceId = 'ws-group'
  const bridgeId = 'G'.repeat(21)
  const serial = 'HP-GROUP'
  await db.insert(iamOrganizations).values({ id: 'org-g', name: 'Org' })
  await db.insert(iamApplications).values({ id: 'app-g', name: 'App' })
  await db.insert(workspaces).values({
    id: workspaceId,
    organizationId: 'org-g',
    applicationId: 'app-g',
    name: 'Workspace',
  })
  await db.insert(workspaceBridges).values({ id: bridgeId, workspaceId, name: 'PC', hostId: 'host-g' })
  await db.insert(workspaceDevices).values({
    id: 'dev-g',
    workspaceId,
    bridgeId,
    serial,
    name: 'HP Grup',
    state: 'device',
    lastSeenAt: '2099-12-05T01:00:00.000Z',
  })
  await db.insert(accounts).values([
    { id: 'g-tt', platform: 'tiktok', username: 'livoudaily.id', groupName: 'Livou Daily' },
    { id: 'g-ig', platform: 'instagram', username: 'livoudaily', groupName: 'Livou Daily' },
  ])
  for (const accountId of ['g-tt', 'g-ig']) {
    await assignPlatformAccountToDevice(db, workspaceId, { deviceId: 'dev-g', accountId, slotNumber: 1 })
  }
  await db.insert(contents).values({
    id: 'c-g',
    workspaceId,
    contentCode: '001-R',
    jenis: 'reel',
    filename: 'cover.jpg',
    videoFilename: 'video.mp4',
    accountUsername: 'livou daily',
  })
  await db.insert(autoSchedulePublications).values({
    id: 'pub-g',
    contentId: 'c-g',
    caption: 'Caption',
    commentText: '',
    commentBlocks: [],
    revision: 1,
  })
  return { db, serial, scope: { workspaceId, bridgeId, generation: 1 } }
}

describe('phone execution for accounts grouped under one groupName', () => {
  it('does not mistake the group’s own hour block for another account when a job runs late', async () => {
    const { db, serial, scope } = await seedGroupedPhone()
    const queueId = await ensureQueueRowForPlatform(db, 'c-g', 'tiktok')
    expect((await dispatchQueueMain(db, queueId!, 1, '2099-12-05T09:00:00+07:00')).ok).toBe(true)

    const claimed = await pollDueMobileUploadJobs(db, scope, [serial], Date.parse('2099-12-05T09:20:00+07:00'))

    expect(claimed).toHaveLength(1)
    // The connector switches profiles by the real handle, never by the group label.
    expect(claimed[0]?.expectedUsername).toBe('livoudaily.id')
  })

  it('records the real handle, not the group label, as the verified phone session', async () => {
    const { db, serial, scope } = await seedGroupedPhone()
    const queueId = await ensureQueueRowForPlatform(db, 'c-g', 'tiktok')
    await dispatchQueueMain(db, queueId!, 1, '2099-12-05T09:00:00+07:00')
    const now = Date.parse('2099-12-05T09:01:00+07:00')
    const [job] = await pollDueMobileUploadJobs(db, scope, [serial], now)
    await completeMobileUploadJob(
      db,
      scope,
      {
        stageId: job!.stageId,
        deviceSerial: serial,
        fence: job!.fence,
        claimToken: job!.claimToken,
        outcome: 'published',
        publishedUrl: 'https://www.tiktok.com/@livoudaily.id/video/7400123456789012345',
      },
      now + 20_000,
    )

    const [state] = await db.select().from(devicePlatformStates).where(eq(devicePlatformStates.platform, 'tiktok'))
    expect(state?.activeHandle).toBe('@livoudaily.id')
    const [slot] = await db
      .select()
      .from(devicePlatformAccountSlots)
      .where(eq(devicePlatformAccountSlots.accountId, 'g-tt'))
    expect(slot?.detectedHandle).toBe('@livoudaily.id')
    const [log] = await db.select().from(mobileDeviceExecutionLogs)
    expect(log?.accountUsername).toBe('livoudaily.id')
  })

  it('offers the group its own hour block in the schedule calendar, like the server does', async () => {
    const { db } = await seedGroupedPhone()
    const tiktok = await ensureQueueRowForPlatform(db, 'c-g', 'tiktok')
    const instagram = await ensureQueueRowForPlatform(db, 'c-g', 'instagram')
    expect((await dispatchQueueMain(db, tiktok!, 1, '2099-12-05T09:00:00+07:00')).ok).toBe(true)

    const calendar = await getPublicationCalendar(db, instagram!, '2099-12')
    expect(calendar?.account.identity).toBe('livou daily')
    const conflict = findConflictingDeviceEntry(
      '2099-12-05T09:15:00+07:00',
      calendar!.deviceBusyEntries!,
      instagram!,
      { currentUsername: calendar!.account.identity },
    )
    expect(conflict).toBeNull()

    expect((await dispatchQueueMain(db, instagram!, 1, '2099-12-05T09:15:00+07:00')).ok).toBe(true)
    const stages = await db.select().from(autoScheduleStages).where(eq(autoScheduleStages.status, 'progress'))
    expect(stages).toHaveLength(2)
  })
})
