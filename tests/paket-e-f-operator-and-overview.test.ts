import { createHash } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
  accounts,
  autoSchedulePublications,
  autoScheduleStages,
  contentProducts,
  contents,
  iamApplications,
  iamOrganizations,
  mobileDeviceExecutionLogs,
  productAffiliateLinks,
  products,
  tiktokCartJobs,
  unggahanCartProducts,
  unggahans,
  workspaceBridges,
  workspaceDevices,
  workspaces,
} from '@/db/schema'
import { ensureQueueRowForPlatform } from '@/lib/api-auto-schedule'
import { createUnggahan, listUnggahans } from '@/lib/api-unggahan'
import {
  cancelMobileScheduledStage,
  getMobileScheduleTimeline,
  resolveUnknownMobileJob,
} from '@/lib/mobile-schedule-control'
import { listActiveUploadFailureAlerts } from '@/lib/mobile-upload-alerts'
import { completeMobileUploadJob, pollDueMobileUploadJobs } from '@/lib/mobile-upload-runner'
import { getOverviewData } from '@/lib/overview-server'
import { dispatchQueueMain } from '@/lib/provider-dispatch'
import { getPublicationView } from '@/lib/publication-draft'
import { setCaptionTemplate } from '@/lib/settings'
import { scheduleTikTokCartJob } from '@/lib/tiktok-cart-scheduling'
import { assignAccountIdentityToDevice } from '@/lib/workspaces/device-account-slots'
import { createTestDb } from './helpers/test-db'

type TestDb = Awaited<ReturnType<typeof createTestDb>>

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

async function seedWave3Workspace(db: TestDb) {
  const nowIso = '2099-12-05T03:00:00.000Z'
  const workspaceId = 'ws-wave3-1'
  const bridgeId = 'E'.repeat(21)
  const token = `wbridge_${bridgeId}_${'e'.repeat(43)}`
  const serialA = 'HP-W3-A'

  await db.insert(iamOrganizations).values({ id: 'org-w3', name: 'Org W3' })
  await db.insert(iamApplications).values({ id: 'app-w3', name: 'App W3' })
  await db.insert(workspaces).values({
    id: workspaceId,
    organizationId: 'org-w3',
    applicationId: 'app-w3',
    name: 'Wave 3 Workspace',
    active: true,
  })
  await db.insert(workspaceBridges).values({
    id: bridgeId,
    workspaceId,
    name: 'Office PC W3',
    hostId: 'host-w3',
    credentialHash: sha256(token),
    lastSeenAt: nowIso,
  })
  await db.insert(workspaceDevices).values([
    {
      id: 'dev-w3-online',
      workspaceId,
      bridgeId,
      serial: serialA,
      name: 'Samsung A55 Online',
      state: 'device',
      lastSeenAt: nowIso,
      batteryPercent: 88,
      freeStorageMb: 12000,
      screenLocked: false,
    },
    {
      id: 'dev-w3-offline',
      workspaceId,
      bridgeId,
      serial: 'HP-W3-B',
      name: 'Redmi Offline',
      state: 'offline',
      lastSeenAt: '2099-12-04T00:00:00.000Z',
    },
  ])
  await db.insert(products).values({
    id: 'prod-w3',
    workspaceId,
    brand: 'Livou',
    name: 'Sunscreen SPF50',
    photoFilename: 'products/sunscreen.jpg',
    shopeeLink: 'https://shopee.co.id/product/1/99',
    picName: 'Admin',
  })
  await db.insert(accounts).values([
    { id: 'acc-w3-tt', platform: 'tiktok', username: 'sliceoflivou', tiktokCartStatus: 'ready' },
    { id: 'acc-w3-ig', platform: 'instagram', username: 'sliceoflivou' },
    { id: 'acc-w3-sh', platform: 'shopee', username: 'sliceoflivou' },
  ])
  await db.insert(productAffiliateLinks).values([
    {
      id: 'pal-w3-tt',
      productId: 'prod-w3',
      affiliateAccountId: 'acc-w3-tt',
      platform: 'tiktok',
      link: 'https://vt.tiktok.com/aff-sun',
    },
    {
      id: 'pal-w3-sh',
      productId: 'prod-w3',
      affiliateAccountId: 'acc-w3-sh',
      platform: 'shopee',
      link: 'https://s.shopee.co.id/aff-sun',
    },
  ])
  await assignAccountIdentityToDevice(db, workspaceId, {
    deviceId: 'dev-w3-online',
    identityUsername: 'sliceoflivou',
    slotNumber: 1,
  })

  async function seedContent(id: string, code: string) {
    await db.insert(contents).values({
      id,
      workspaceId,
      contentCode: code,
      jenis: 'reel',
      filename: `contents/${code}/cover.jpg`,
      videoFilename: `contents/${code}/video.mp4`,
      accountUsername: 'sliceoflivou',
    })
    await db.insert(contentProducts).values({
      id: `cp-${id}`,
      workspaceId,
      contentId: id,
      productId: 'prod-w3',
      position: 1,
      productName: 'Sunscreen SPF50',
      brand: 'Livou',
      shopeeLink: 'https://shopee.co.id/product/1/99',
      affiliateLink: 'https://s.shopee.co.id/aff-sun',
    })
    await db.insert(autoSchedulePublications).values({
      id: `pub-${id}`,
      contentId: id,
      caption: `Review ${code}`,
      commentText: '',
      commentBlocks: [],
      revision: 1,
    })
  }

  return {
    workspaceId,
    bridgeId,
    serialA,
    scope: { workspaceId, bridgeId, generation: 1 },
    seedContent,
  }
}

describe('Paket E — Cancel/Reschedule, Perlu Cek HP Resolution, Template Caption, & Timeline Feed', () => {
  it('supports rescheduling an unclaimed scheduled Mobile MCP stage, canceling it, and blocking cancel while executing', async () => {
    const db = await createTestDb()
    const env = await seedWave3Workspace(db)
    await env.seedContent('c-e1', '501-R')

    const queueId = await ensureQueueRowForPlatform(db, 'c-e1', 'instagram')
    expect(queueId).toBeTruthy()

    // Schedule initially at 10:00 WIB.
    const first = await dispatchQueueMain(db, queueId!, 1, '2099-11-05T10:00:00+07:00')
    expect(first.ok).toBe(true)

    // Seamlessly reschedule unclaimed `progress` Mobile MCP stage to 14:00 WIB via dispatchQueueMain!
    const moved = await dispatchQueueMain(db, queueId!, 1, '2099-11-05T14:00:00+07:00')
    expect(moved.ok).toBe(true)
    const [stageAfterMove] = await db
      .select()
      .from(autoScheduleStages)
      .where(eq(autoScheduleStages.queueId, queueId!))
    expect(stageAfterMove?.scheduledAt).toBe(new Date('2099-11-05T14:00:00+07:00').toISOString())

    // Cancel while unclaimed -> resets to `pending` and clears `scheduledAt`.
    const canceled = await cancelMobileScheduledStage(db, { queueId: queueId! })
    expect(canceled.ok).toBe(true)
    const [stageAfterCancel] = await db
      .select()
      .from(autoScheduleStages)
      .where(eq(autoScheduleStages.queueId, queueId!))
    expect(stageAfterCancel?.status).toBe('pending')
    expect(stageAfterCancel?.scheduledAt).toBeNull()

    // Re-schedule, let phone claim it, then verify cancel refuses with 409!
    expect((await dispatchQueueMain(db, queueId!, 1, '2099-12-05T10:00:00+07:00')).ok).toBe(true)
    const claimed = await pollDueMobileUploadJobs(
      db,
      env.scope,
      [env.serialA],
      Date.parse('2099-12-05T10:01:00+07:00'),
    )
    expect(claimed).toHaveLength(1)
    const refused = await cancelMobileScheduledStage(db, { queueId: queueId! })
    expect(refused.ok).toBe(false)
    if (!refused.ok) expect(refused.statusCode).toBe(409)
  })

  it('resolves Perlu Cek HP (unknown) stages via both published (creating Unggahan) and reset, plus tiktok_cart unknown', async () => {
    const db = await createTestDb()
    const env = await seedWave3Workspace(db)
    await env.seedContent('c-u1', '502-R')
    await env.seedContent('c-u2', '503-R')

    const q1 = await ensureQueueRowForPlatform(db, 'c-u1', 'instagram')
    const q2 = await ensureQueueRowForPlatform(db, 'c-u2', 'tiktok')
    expect(q1 && q2).toBeTruthy()

    const t0 = Date.parse('2099-12-05T10:02:00+07:00')
    expect((await dispatchQueueMain(db, q1!, 1, '2099-12-05T10:00:00+07:00')).ok).toBe(true)
    const [claim1] = await pollDueMobileUploadJobs(db, env.scope, [env.serialA], t0)
    await completeMobileUploadJob(
      db,
      env.scope,
      {
        stageId: claim1!.stageId,
        deviceSerial: env.serialA,
        fence: claim1!.fence,
        claimToken: claim1!.claimToken,
        outcome: 'uncertain',
        failureCode: 'publish_outcome_uncertain',
      },
      t0 + 10_000,
    )

    expect((await listActiveUploadFailureAlerts(db)).totalCount).toBe(1)

    // 1. Resolve q1 as `published` -> creates Unggahan with providerId = 'mobile-mcp', marks completed, clears alert.
    const pubRes = await resolveUnknownMobileJob(
      db,
      {
        targetKind: 'stage',
        id: q1!,
        resolution: 'published',
        publishedUrl: 'https://www.instagram.com/reel/C9resolved123/',
      },
      t0 + 20_000,
    )
    expect(pubRes.ok).toBe(true)
    if (pubRes.ok) {
      expect(pubRes.status).toBe('completed')
      expect(pubRes.unggahanId).toBeTruthy()
    }
    expect((await listActiveUploadFailureAlerts(db)).totalCount).toBe(0)

    // 2. Put q2 into `unknown` and resolve as `reset` -> resets to `pending`.
    expect((await dispatchQueueMain(db, q2!, 1, '2099-12-05T10:15:00+07:00')).ok).toBe(true)
    const [claim2] = await pollDueMobileUploadJobs(
      db,
      env.scope,
      [env.serialA],
      Date.parse('2099-12-05T10:16:00+07:00'),
    )
    await completeMobileUploadJob(
      db,
      env.scope,
      {
        stageId: claim2!.stageId,
        deviceSerial: env.serialA,
        fence: claim2!.fence,
        claimToken: claim2!.claimToken,
        outcome: 'uncertain',
      },
      Date.parse('2099-12-05T10:17:00+07:00'),
    )
    const resetRes = await resolveUnknownMobileJob(db, {
      targetKind: 'stage',
      id: q2!,
      resolution: 'reset',
    })
    expect(resetRes.ok).toBe(true)
    if (resetRes.ok) expect(resetRes.status).toBe('pending')

    // 3. Put a TikTok cart job into `unknown` and resolve as `published` -> marks cartConfirmed & unggahan_cart_products.
    const ttUploadId = await createUnggahan(db, {
      contentId: 'c-u2',
      platform: 'tiktok',
      socialAccountId: 'acc-w3-tt',
      linkUpload: 'https://www.tiktok.com/@sliceoflivou/video/7400999',
      productIds: ['prod-w3'],
    })
    const cartJob = await scheduleTikTokCartJob(
      db,
      { unggahanId: ttUploadId, scheduledAt: '2099-12-05T10:30:00+07:00' },
      Date.parse('2099-12-05T10:20:00+07:00'),
    )
    expect(cartJob.ok).toBe(true)
    if (!cartJob.ok) throw new Error(cartJob.error)
    await db
      .update(tiktokCartJobs)
      .set({ status: 'unknown' })
      .where(eq(tiktokCartJobs.id, cartJob.jobId))

    const resolvedCart = await resolveUnknownMobileJob(db, {
      targetKind: 'tiktok_cart',
      id: cartJob.jobId,
      resolution: 'published',
    })
    expect(resolvedCart.ok).toBe(true)
    const [cartUpload] = await db.select().from(unggahans).where(eq(unggahans.id, ttUploadId))
    expect(cartUpload?.cartConfirmed).toBe(true)
    const cartProducts = await db
      .select()
      .from(unggahanCartProducts)
      .where(eq(unggahanCartProducts.unggahanId, ttUploadId))
    expect(cartProducts.map((r) => r.productId)).toEqual(['prod-w3'])
  })

  it('populates templateCaption on getPublicationView and returns unified upcoming + history in getMobileScheduleTimeline', async () => {
    const db = await createTestDb()
    const env = await seedWave3Workspace(db)
    await env.seedContent('c-t1', '504-R')
    await setCaptionTemplate(db, 'Wajib coba {produk} hari ini!')

    const pubView = await getPublicationView(db, 'c-t1')
    expect(pubView?.templateCaption).toBe('Wajib coba Sunscreen SPF50 hari ini!')

    const qIg = await ensureQueueRowForPlatform(db, 'c-t1', 'instagram')
    expect((await dispatchQueueMain(db, qIg!, 1, '2099-11-05T11:00:00+07:00')).ok).toBe(true)

    await db.insert(mobileDeviceExecutionLogs).values({
      id: 'log-1',
      workspaceId: env.workspaceId,
      deviceId: 'dev-w3-online',
      deviceName: 'Samsung A55 Online',
      slotNumber: 1,
      jobKind: 'content_upload',
      targetId: 'stage-x',
      contentId: 'c-t1',
      contentCode: '504-R',
      platform: 'tiktok',
      accountUsername: 'sliceoflivou',
      scheduledAt: '2099-12-05T09:00:00+07:00',
      startedAt: '2099-12-05T09:00:05+07:00',
      finishedAt: '2099-12-05T09:00:47+07:00',
      durationMs: 42_000,
      outcome: 'published',
      resultUrl: 'https://www.tiktok.com/@sliceoflivou/video/74001',
    })

    const timeline = await getMobileScheduleTimeline(db)
    expect(timeline.upcoming).toHaveLength(1)
    expect(timeline.upcoming[0]).toMatchObject({
      contentCode: '504-R',
      platform: 'instagram',
      deviceName: 'Samsung A55 Online',
      slotNumber: 1,
    })
    expect(timeline.history).toHaveLength(1)
    expect(timeline.history[0]?.durationMs).toBe(42_000)
    expect(timeline.devices).toHaveLength(2)
  })
})

describe('Paket F — Overview TikTok/IG issues + HP Farm summary & /uploaded HP badge metadata', () => {
  it('counts TikTok & Instagram publication issues, populates mobileFarm on Overview, and enriches listUnggahans with mobileDeviceName', async () => {
    const db = await createTestDb()
    const env = await seedWave3Workspace(db)
    await env.seedContent('c-f1', '601-R')
    await env.seedContent('c-f2', '602-R')

    // Create a failed TikTok stage and an unknown Instagram stage -> BOTH must count on Overview!
    const qTt = await ensureQueueRowForPlatform(db, 'c-f1', 'tiktok')
    const qIg = await ensureQueueRowForPlatform(db, 'c-f2', 'instagram')
    const qSh = await ensureQueueRowForPlatform(db, 'c-f1', 'shopee')
    expect(qTt && qIg && qSh).toBeTruthy()

    expect((await dispatchQueueMain(db, qTt!, 1, '2099-12-05T09:00:00+07:00')).ok).toBe(true)
    const [claimTt] = await pollDueMobileUploadJobs(
      db,
      env.scope,
      [env.serialA],
      Date.parse('2099-12-05T09:01:00+07:00'),
    )
    await completeMobileUploadJob(
      db,
      env.scope,
      {
        stageId: claimTt!.stageId,
        deviceSerial: env.serialA,
        fence: claimTt!.fence,
        claimToken: claimTt!.claimToken,
        outcome: 'failed',
        failureCode: 'login_required',
      },
      Date.parse('2099-12-05T09:02:00+07:00'),
    )

    expect((await dispatchQueueMain(db, qIg!, 1, '2099-12-05T09:15:00+07:00')).ok).toBe(true)
    const [claimIg] = await pollDueMobileUploadJobs(
      db,
      env.scope,
      [env.serialA],
      Date.parse('2099-12-05T09:16:00+07:00'),
    )
    await completeMobileUploadJob(
      db,
      env.scope,
      {
        stageId: claimIg!.stageId,
        deviceSerial: env.serialA,
        fence: claimIg!.fence,
        claimToken: claimIg!.claimToken,
        outcome: 'uncertain',
      },
      Date.parse('2099-12-05T09:17:00+07:00'),
    )

    // Schedule Shopee upcoming + create an organic TikTok upload uploaded by HP (`mobile-mcp`)
    expect((await dispatchQueueMain(db, qSh!, 1, '2099-11-05T15:00:00+07:00')).ok).toBe(true)
    const hpUploadId = await createUnggahan(db, {
      contentId: 'c-f2',
      platform: 'tiktok',
      socialAccountId: 'acc-w3-tt',
      linkUpload: 'https://www.tiktok.com/@sliceoflivou/video/7400555',
      uploadedAt: '2099-12-05T02:30:00.000Z',
      productIds: ['prod-w3'],
      method: 'auto',
    })
    await db
      .update(unggahans)
      .set({ providerId: 'mobile-mcp', providerAccountId: 'dev-w3-online' })
      .where(eq(unggahans.id, hpUploadId))

    const overview = await getOverviewData(
      db,
      { role: 'admin', allowedPages: null, accountLevel: 'admin' },
      'today',
      new Date('2099-12-05T09:17:15+07:00'),
    )
    expect(overview.uploads?.publicationIssues?.failedCount).toBe(1)
    expect(overview.uploads?.publicationIssues?.unknownCount).toBe(1)
    expect(overview.mobileFarm).toMatchObject({
      onlineDevicesCount: 1,
      totalDevicesCount: 2,
      scheduledUpcomingCount: 1,
      issuesTodayCount: 2,
      readyToCartCount: 1,
    })

    // Verify /uploaded listUnggahans includes HP metadata for mobile-mcp rows.
    const uploadedRows = await listUnggahans(db)
    const hpRow = uploadedRows.find((r) => r.id === hpUploadId)
    expect(hpRow?.providerId).toBe('mobile-mcp')
    expect(hpRow?.mobileDeviceId).toBe('dev-w3-online')
    expect(hpRow?.mobileDeviceName).toBe('Samsung A55 Online')
  })
})
