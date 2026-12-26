import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import {
  accountHistory,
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
  unggahanProducts,
  unggahans,
  workspaceBridges,
  workspaceDevices,
  workspaces,
} from '@/db/schema'
import { createDefaultMobileMcpUploadDriver } from '@/connector/core/mobile-platform-uploader'
import {
  createMobileUploadJobsClient,
  createMultiDeviceUploadScheduler,
} from '@/connector/core/mobile-upload-scheduler'
import { setIdentityCrossPostPrefs } from '@/lib/account-crosspost-prefs'
import { listAccounts, updateAccount } from '@/lib/api-accounts'
import { ensureQueueRowForPlatform } from '@/lib/api-auto-schedule'
import { analyzeMigrationSql } from '@/lib/migration-safety'
import { cancelMobileScheduledStage } from '@/lib/mobile-schedule-control'
import { listActiveUploadFailureAlerts } from '@/lib/mobile-upload-alerts'
import {
  completeMobileUploadJob,
  handleMobileUploadJobsRequest,
  pollDueMobileMetricsSync,
  pollDueMobileUploadJobs,
} from '@/lib/mobile-upload-runner'
import { dispatchQueueMain } from '@/lib/provider-dispatch'
import { getPublicationCalendar } from '@/lib/publication-calendar'
import { scheduleAllPlatformsForContent } from '@/lib/publication-schedule-all'
import {
  buildDeviceAccountBlocks,
  findConflictingDeviceEntry,
  findNextAvailableDeviceSlot,
} from '@/lib/publication-scheduling'
import {
  cancelTikTokCartJob,
  listActiveDeviceScheduleEntries,
  listPendingTikTokCartItems,
  scheduleTikTokCartJob,
} from '@/lib/tiktok-cart-scheduling'
import {
  assignAccountIdentityToDevice,
  assignPlatformAccountToDevice,
} from '@/lib/workspaces/device-account-slots'
import { buildWorkspaceRows, platformChipState } from '@/lib/workspace-rows'
import { createTestDb } from './helpers/test-db'

type TestDb = Awaited<ReturnType<typeof createTestDb>>

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

async function seedWave1Workspace(db: TestDb) {
  const nowIso = '2099-12-05T01:00:00.000Z'
  const workspaceId = 'ws-wave1-1'
  const bridgeId = 'W'.repeat(21)
  const token = `wbridge_${bridgeId}_${'z'.repeat(43)}`
  const serialA = 'HP-WAVE1-A'

  await db.insert(iamOrganizations).values({ id: 'org-w1', name: 'Livou Wave 1' })
  await db.insert(iamApplications).values({ id: 'app-w1', name: 'Livou App' })
  await db.insert(workspaces).values({
    id: workspaceId,
    organizationId: 'org-w1',
    applicationId: 'app-w1',
    name: 'Livou Wave 1 Workspace',
    active: true,
  })
  await db.insert(workspaceBridges).values({
    id: bridgeId,
    workspaceId,
    name: 'Office PC 1',
    hostId: 'host-wave1',
    credentialHash: sha256(token),
    lastSeenAt: nowIso,
  })
  await db.insert(workspaceDevices).values({
    id: 'dev-hp-a',
    workspaceId,
    bridgeId,
    serial: serialA,
    name: 'Samsung A55 Kantor',
    state: 'device',
    lastSeenAt: nowIso,
  })
  await db.insert(products).values({
    id: 'prod-serum',
    workspaceId,
    brand: 'Livou',
    name: 'Serum Glow 30ml',
    photoFilename: 'products/serum.jpg',
    shopeeLink: 'https://shopee.co.id/product/10/20',
    picName: 'Admin',
  })

  await db.insert(accounts).values([
    { id: 'acc-s-tt', platform: 'tiktok', username: 'sliceoflivou' },
    { id: 'acc-s-ig', platform: 'instagram', username: 'sliceoflivou' },
    { id: 'acc-s-fb', platform: 'facebook', username: 'sliceoflivou' },
    { id: 'acc-s-sh', platform: 'shopee', username: 'sliceoflivou' },
    { id: 'acc-x-tt', platform: 'tiktok', username: 'xyz' },
    { id: 'acc-x-ig', platform: 'instagram', username: 'xyz' },
  ])
  await db.insert(productAffiliateLinks).values([
    {
      id: 'pal-s-tt',
      productId: 'prod-serum',
      affiliateAccountId: 'acc-s-tt',
      platform: 'tiktok',
      link: 'https://vt.tiktok.com/aff-serum',
    },
    {
      id: 'pal-s-sh',
      productId: 'prod-serum',
      affiliateAccountId: 'acc-s-sh',
      platform: 'shopee',
      link: 'https://s.shopee.co.id/aff-serum',
    },
  ])

  await assignAccountIdentityToDevice(db, workspaceId, {
    deviceId: 'dev-hp-a',
    identityUsername: 'sliceoflivou',
    slotNumber: 1,
  })
  await assignAccountIdentityToDevice(db, workspaceId, {
    deviceId: 'dev-hp-a',
    identityUsername: 'xyz',
    slotNumber: 2,
  })

  async function seedContent(id: string, code: string, username: string) {
    await db.insert(contents).values({
      id,
      workspaceId,
      contentCode: code,
      jenis: 'reel',
      filename: `contents/${code}/cover.jpg`,
      videoFilename: `contents/${code}/video.mp4`,
      accountUsername: username,
    })
    await db.insert(contentProducts).values({
      id: `cp-${id}`,
      workspaceId,
      contentId: id,
      productId: 'prod-serum',
      position: 1,
      productName: 'Serum Glow 30ml',
      brand: 'Livou',
      shopeeLink: 'https://shopee.co.id/product/10/20',
      affiliateLink: 'https://s.shopee.co.id/aff-serum',
    })
    await db.insert(autoSchedulePublications).values({
      id: `pub-${id}`,
      contentId: id,
      caption: `Promo organik ${code}`,
      commentText: '',
      commentBlocks: [],
      revision: 1,
    })
  }

  return {
    workspaceId,
    bridgeId,
    token,
    serialA,
    scope: { workspaceId, bridgeId, generation: 1 },
    seedContent,
  }
}

describe('Wave 1 — Migration 0099 safety', () => {
  it('passes analyzeMigrationSql with zero destructive or review warnings', async () => {
    const sqlPath = path.join(process.cwd(), 'drizzle/0099_mobile_cart_and_device_telemetry.sql')
    const sqlText = await readFile(sqlPath, 'utf8')
    expect(analyzeMigrationSql(sqlText)).toEqual([])
  })
})

describe('Paket A — TikTok cart readiness review, organic default, & delayed cart scheduling', () => {
  it('tracks tiktokCartStatus review + history, gates cart scheduling, and executes delayed TikTok cart job end-to-end', async () => {
    const db = await createTestDb()
    const env = await seedWave1Workspace(db)

    // 1. Default account cart status is `unreviewed`; updating to `ready` stamps reviewedAt & account_history.
    const beforeAccounts = await listAccounts(db)
    const sliceTt = beforeAccounts.find((a) => a.id === 'acc-s-tt')
    expect(sliceTt?.tiktokCartStatus).toBe('unreviewed')
    expect(sliceTt?.tiktokCartReviewedAt).toBeNull()

    // 2. Upload initial TikTok post via HP -> organic-only (cartConfirmed = false, 0 carted products).
    await env.seedContent('c-tt-1', '101-R', 'sliceoflivou')
    const qTt = await ensureQueueRowForPlatform(db, 'c-tt-1', 'tiktok')
    expect(qTt).toBeTruthy()
    const dispatched = await dispatchQueueMain(db, qTt!, 1, '2099-12-05T09:00:00+07:00')
    expect(dispatched.ok).toBe(true)

    const uploadNow = Date.parse('2099-12-05T09:02:00+07:00')
    const claimedUpload = await pollDueMobileUploadJobs(db, env.scope, [env.serialA], uploadNow)
    expect(claimedUpload).toHaveLength(1)
    expect(claimedUpload[0]?.jobKind).toBe('content_upload')
    expect(claimedUpload[0]?.productNames).toEqual([])

    const completedUpload = await completeMobileUploadJob(
      db,
      env.scope,
      {
        stageId: claimedUpload[0]!.stageId,
        deviceSerial: env.serialA,
        fence: claimedUpload[0]!.fence,
        claimToken: claimedUpload[0]!.claimToken,
        outcome: 'published',
        publishedUrl: 'https://www.tiktok.com/@sliceoflivou/video/7400123456789012345',
        publishedAt: new Date(uploadNow + 20_000).toISOString(),
      },
      uploadNow + 20_000,
    )
    expect(completedUpload.status).toBe('completed')
    expect(completedUpload.unggahanId).toBeTruthy()

    const [createdUpload] = await db
      .select()
      .from(unggahans)
      .where(eq(unggahans.id, completedUpload.unggahanId!))
    expect(Boolean(createdUpload?.cartConfirmed)).toBe(false)

    // Verify execution audit log recorded the content upload.
    const logsAfterUpload = await db.select().from(mobileDeviceExecutionLogs)
    expect(logsAfterUpload).toHaveLength(1)
    expect(logsAfterUpload[0]).toMatchObject({
      jobKind: 'content_upload',
      outcome: 'published',
      platform: 'tiktok',
      accountUsername: 'sliceoflivou',
    })

    // 3. Pending cart queue surfaces this organic post as `account_unreviewed` and refuses scheduling.
    const pendingBeforeReview = await listPendingTikTokCartItems(db, Date.parse('2099-12-07T10:00:00+07:00'))
    expect(pendingBeforeReview).toHaveLength(1)
    expect(pendingBeforeReview[0]?.eligibility).toBe('account_unreviewed')
    expect(pendingBeforeReview[0]?.daysSinceUpload).toBe(2)

    const refusedCart = await scheduleTikTokCartJob(
      db,
      { unggahanId: completedUpload.unggahanId!, scheduledAt: '2099-12-07T14:00:00+07:00' },
      Date.parse('2099-12-07T09:00:00+07:00'),
    )
    expect(refusedCart.ok).toBe(false)
    if (!refusedCart.ok) {
      expect(refusedCart.error).toMatch(/Siap Keranjang/i)
    }

    // 4. Reviewer marks account `ready` in /accounts -> reviewedAt & account_history written.
    const updateRes = await updateAccount(db, 'acc-s-tt', { tiktokCartStatus: 'ready' })
    expect(updateRes).toBe('ok')
    const afterReview = (await listAccounts(db)).find((a) => a.id === 'acc-s-tt')
    expect(afterReview?.tiktokCartStatus).toBe('ready')
    expect(afterReview?.tiktokCartReviewedAt).toBeTruthy()
    const historyRows = await db
      .select()
      .from(accountHistory)
      .where(eq(accountHistory.accountId, 'acc-s-tt'))
    expect(historyRows.some((h) => h.field === 'tiktokCartStatus' && h.newValue === 'ready')).toBe(true)

    const pendingAfterReview = await listPendingTikTokCartItems(db, Date.parse('2099-12-07T09:00:00+07:00'))
    expect(pendingAfterReview[0]?.eligibility).toBe('ready_to_schedule')

    // 5. Schedule delayed TikTok cart job at 14:00 WIB -> blocks @xyz during 14:00-15:00 in calendar & dispatch!
    const scheduledCart = await scheduleTikTokCartJob(
      db,
      { unggahanId: completedUpload.unggahanId!, scheduledAt: '2099-12-07T14:00:00+07:00' },
      Date.parse('2099-12-07T09:00:00+07:00'),
    )
    expect(scheduledCart.ok).toBe(true)
    if (!scheduledCart.ok) throw new Error(scheduledCart.error)

    await env.seedContent('c-xyz-1', '102-R', 'xyz')
    const qXyzIg = await ensureQueueRowForPlatform(db, 'c-xyz-1', 'instagram')
    expect(qXyzIg).toBeTruthy()
    const xyzBlockedByCart = await dispatchQueueMain(db, qXyzIg!, 1, '2099-12-07T14:30:00+07:00')
    expect(xyzBlockedByCart.ok).toBe(false)
    expect(xyzBlockedByCart.error).toMatch(/bentrok.*Samsung A55 Kantor.*@sliceoflivou/i)

    const calXyz = await getPublicationCalendar(db, qXyzIg!, '2099-12')
    expect(calXyz?.deviceBusyEntries?.some((entry) => entry.jobKind === 'tiktok_cart')).toBe(true)

    // 6. Execute the delayed TikTok cart job end-to-end via scheduler + default driver (skips media staging!).
    let cartClock = Date.parse('2099-12-07T14:01:00+07:00')
    const routedFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      return handleMobileUploadJobsRequest(new Request(url, init), { db, now: () => cartClock })
    }
    const stageSpy = vi.fn(async () => {
      throw new Error('mediaStager must NOT be invoked for tiktok_cart jobs')
    })

    let screenStep = 0
    const openedUrls: string[] = []
    const driver = createDefaultMobileMcpUploadDriver(
      async (_serial, tool, args) => {
        if (tool === 'mobile_list_apps') {
          return { content: [{ type: 'text', text: JSON.stringify(['com.ss.android.ugc.trill']) }] }
        }
        if (tool === 'mobile_open_url') {
          openedUrls.push(String(args.url ?? ''))
          return { content: [{ type: 'text', text: 'opened' }] }
        }
        if (tool === 'mobile_list_elements_on_screen') {
          screenStep += 1
          const screens = [
            [{ ref: 'btn-more', text: 'More', coordinates: { x: 950, y: 1500, width: 80, height: 80 } }],
            [{ ref: 'btn-edit', text: 'Edit video', coordinates: { x: 300, y: 1600, width: 200, height: 80 } }],
            [{ ref: 'btn-add-link', text: 'Tambah tautan produk', coordinates: { x: 300, y: 1200, width: 400, height: 80 } }],
            [{ ref: 'prod-item', text: 'Serum Glow 30ml', coordinates: { x: 300, y: 700, width: 500, height: 100 } }],
            [{ ref: 'btn-save', text: 'Simpan', coordinates: { x: 800, y: 1800, width: 180, height: 80 } }],
            [{ ref: 'banner-ok', text: 'Berhasil disimpan', coordinates: { x: 100, y: 100, width: 600, height: 60 } }],
          ]
          return {
            content: [{ type: 'text', text: JSON.stringify(screens[Math.min(screenStep - 1, screens.length - 1)]) }],
          }
        }
        return { content: [{ type: 'text', text: 'ok' }] }
      },
      { stepDelayMs: 0 },
    )

    const scheduler = createMultiDeviceUploadScheduler({
      jobsClient: createMobileUploadJobsClient({
        origin: 'https://affiliate.livougroup.com',
        credential: env.token,
        fetch: routedFetch,
      }),
      mediaStager: {
        stageJobMediaToDevice: stageSpy,
        cleanupJobMedia: vi.fn(async () => {}),
      },
      renewIntervalMs: 0,
      listDevices: async () => [{ id: env.serialA, name: 'Samsung A55 Kantor', state: 'online' }],
      uploadDriver: driver,
    })

    const tick = await scheduler.runTick()
    expect(tick.claimedCount).toBe(1)
    await scheduler.waitForIdle()

    expect(stageSpy).not.toHaveBeenCalled()
    expect(openedUrls).toEqual(['https://www.tiktok.com/@sliceoflivou/video/7400123456789012345'])

    // Verify cart job completed, unggahan_cart_products + cartConfirmed updated, pending queue cleared, and audit logged.
    const [jobRow] = await db
      .select()
      .from(tiktokCartJobs)
      .where(eq(tiktokCartJobs.id, scheduledCart.jobId))
    expect(jobRow?.status).toBe('completed')

    const [updatedUpload] = await db
      .select()
      .from(unggahans)
      .where(eq(unggahans.id, completedUpload.unggahanId!))
    expect(updatedUpload?.cartConfirmed).toBe(true)

    const cartLinks = await db
      .select()
      .from(unggahanCartProducts)
      .where(eq(unggahanCartProducts.unggahanId, completedUpload.unggahanId!))
    expect(cartLinks.map((r) => r.productId)).toEqual(['prod-serum'])

    expect(await listPendingTikTokCartItems(db, cartClock)).toEqual([])

    const allLogs = await db.select().from(mobileDeviceExecutionLogs)
    expect(allLogs.some((l) => l.jobKind === 'tiktok_cart' && l.outcome === 'cart_attached')).toBe(true)
    cartClock += 1000
    expect((await listActiveUploadFailureAlerts(db)).totalCount).toBe(0)
  })

  it('excludes TikTok not_ready (Upload Saja) accounts from listPendingTikTokCartItems, metrics sync, and fail-closes scheduleTikTokCartJob', async () => {
    const db = await createTestDb()
    const env = await seedWave1Workspace(db)

    // Add a third TikTok account marked `ready`, keep `acc-s-tt` as `not_ready`, and `acc-x-tt` as `unreviewed`.
    await db.insert(accounts).values({
      id: 'acc-ready-tt',
      workspaceId: env.workspaceId,
      platform: 'tiktok',
      username: 'readyacct',
      tiktokCartStatus: 'ready',
    })
    expect(await updateAccount(db, 'acc-s-tt', { tiktokCartStatus: 'not_ready' })).toBe('ok')

    await env.seedContent('c-not-ready', '110-R', 'sliceoflivou')
    await env.seedContent('c-unreviewed', '111-R', 'xyz')
    await env.seedContent('c-ready', '112-R', 'readyacct')

    const uploadedAt = '2099-12-03T03:00:00.000Z'
    const nowMs = Date.parse('2099-12-06T03:00:00.000Z')
    await db.insert(unggahans).values([
      {
        id: 'u-not-ready',
        contentId: 'c-not-ready',
        platform: 'tiktok',
        socialAccountId: 'acc-s-tt',
        linkUpload: 'https://www.tiktok.com/@sliceoflivou/video/74011110001',
        uploadedAt,
        cartConfirmed: false,
      },
      {
        id: 'u-unreviewed',
        contentId: 'c-unreviewed',
        platform: 'tiktok',
        socialAccountId: 'acc-x-tt',
        linkUpload: 'https://www.tiktok.com/@xyz/video/74011110002',
        uploadedAt,
        cartConfirmed: false,
      },
      {
        id: 'u-ready',
        contentId: 'c-ready',
        platform: 'tiktok',
        socialAccountId: 'acc-ready-tt',
        linkUpload: 'https://www.tiktok.com/@readyacct/video/74011110003',
        uploadedAt,
        cartConfirmed: false,
      },
    ])
    await db.insert(unggahanProducts).values([
      { id: 'up-nr', unggahanId: 'u-not-ready', productId: 'prod-serum', position: 1 },
      { id: 'up-unrev', unggahanId: 'u-unreviewed', productId: 'prod-serum', position: 1 },
      { id: 'up-rdy', unggahanId: 'u-ready', productId: 'prod-serum', position: 1 },
    ])

    // 1. listPendingTikTokCartItems excludes `not_ready` while keeping `ready` and `unreviewed`.
    const pending = await listPendingTikTokCartItems(db, nowMs)
    expect(pending.map((item) => item.unggahanId).sort()).toEqual(['u-ready', 'u-unreviewed'])
    expect(pending.some((item) => item.tiktokCartStatus === 'not_ready')).toBe(false)

    // 2. scheduleTikTokCartJob fail-closes on `not_ready` with clear Upload Saja guidance.
    const refusedNotReady = await scheduleTikTokCartJob(
      db,
      { unggahanId: 'u-not-ready', scheduledAt: '2099-12-07T14:00:00+07:00' },
      nowMs,
    )
    expect(refusedNotReady.ok).toBe(false)
    if (!refusedNotReady.ok) {
      expect(refusedNotReady.statusCode).toBe(400)
      expect(refusedNotReady.error).toMatch(/Upload Saja.*Bisa Keranjang/i)
    }

    // 3. A legacy non-canceled cart job on a `not_ready` account still surfaces until canceled.
    await db.insert(tiktokCartJobs).values({
      id: 'job-orphan-nr',
      workspaceId: env.workspaceId,
      unggahanId: 'u-not-ready',
      contentId: 'c-not-ready',
      accountId: 'acc-s-tt',
      deviceId: 'dev-hp-a',
      scheduledAt: '2099-12-08T04:00:00.000Z',
      status: 'scheduled',
    })
    const withOrphan = await listPendingTikTokCartItems(db, nowMs)
    expect(withOrphan.map((item) => item.unggahanId).sort()).toEqual([
      'u-not-ready',
      'u-ready',
      'u-unreviewed',
    ])
    expect(await cancelTikTokCartJob(db, 'job-orphan-nr')).toEqual({ ok: true })
    const afterCancel = await listPendingTikTokCartItems(db, nowMs)
    expect(afterCancel.map((item) => item.unggahanId).sort()).toEqual(['u-ready', 'u-unreviewed'])

    // 4. pollDueMobileMetricsSync skips TikTok videos on `not_ready` accounts (slot 1 @sliceoflivou)
    //    while still syncing `unreviewed` (slot 2 @xyz).
    const polled = await pollDueMobileMetricsSync(db, env.scope, [env.serialA], nowMs)
    expect(polled.map((item) => item.unggahanId)).toEqual(['u-unreviewed'])
  })

  it('marks untouched Facebook & Threads left-rail chips as auto-ig when Instagram cross-post is enabled', () => {
    const rows = buildWorkspaceRows(
      [
        {
          id: 'c-cp',
          contentCode: '120-R',
          filename: 'cover.jpg',
          videoFilename: null,
          accountUsername: '@SliceOfLivou',
          publishedUploads: [],
        },
      ],
      [
        {
          id: 'q-fb-pending',
          contentId: 'c-cp',
          platform: 'facebook',
          accountId: 'acc-fb',
          caption: 'Hi',
          productIds: [],
          scheduledFor: '2099-12-06',
          status: 'pending',
          externalPostId: null,
          publishedUrl: null,
          failureReason: null,
          unggahanId: null,
        },
      ],
      { c_other: {}, 'c-cp': { tiktok: true, instagram: true, facebook: true, threads: true, shopee: true } },
      {},
      {
        crossPostPrefs: {
          sliceoflivou: { instagramToFacebook: true, instagramToThreads: true },
        },
      },
    )

    expect(platformChipState(rows[0]!, 'facebook')).toBe('auto-ig')
    expect(platformChipState(rows[0]!, 'threads')).toBe('auto-ig')
    expect(platformChipState(rows[0]!, 'instagram')).toBe('waiting')
    expect(platformChipState(rows[0]!, 'tiktok')).toBe('waiting')
  })
})

describe('Paket B — 1-Hour Account Session Blocks, Schedule All, Missed-Window Guard, & Smart Reschedule', () => {
  it('schedules all 4 platforms at +00/+15/+30/+45 inside one 1-hour block and enforces cross-account lock', async () => {
    const db = await createTestDb()
    const env = await seedWave1Workspace(db)

    await env.seedContent('c-all-1', '201-R', 'sliceoflivou')
    const now = Date.parse('2099-11-03T07:00:00+07:00')
    const result = await scheduleAllPlatformsForContent(
      db,
      {
        contentId: 'c-all-1',
        startScheduledAt: '2099-11-03T09:00:00+07:00',
        expectedRevision: 1,
      },
      now,
    )
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.error)

    expect(result.scheduled.map((s) => s.platform)).toEqual(['tiktok', 'instagram', 'facebook', 'shopee'])
    expect(result.scheduled.map((s) => s.scheduledAt)).toEqual([
      new Date('2099-11-03T09:00:00+07:00').toISOString(),
      new Date('2099-11-03T09:15:00+07:00').toISOString(),
      new Date('2099-11-03T09:30:00+07:00').toISOString(),
      new Date('2099-11-03T09:45:00+07:00').toISOString(),
    ])

    const entries = await listActiveDeviceScheduleEntries(db, 'dev-hp-a')
    const blocks = buildDeviceAccountBlocks(entries)
    expect(blocks).toHaveLength(1)
    expect(blocks[0]?.identityUsername).toBe('sliceoflivou')
    expect(blocks[0]?.entries).toHaveLength(4)

    // @xyz cannot enter anywhere in [08:01..09:59], and CAN book right at 10:00 WIB.
    expect(
      findConflictingDeviceEntry('2099-11-03T09:30:00+07:00', entries, undefined, {
        currentUsername: 'xyz',
      }),
    ).not.toBeNull()
    expect(
      findConflictingDeviceEntry('2099-11-03T10:00:00+07:00', entries, undefined, {
        currentUsername: 'xyz',
      }),
    ).toBeNull()

    const nextForXyz = findNextAvailableDeviceSlot(entries, 'xyz', {
      afterMs: Date.parse('2099-11-03T08:40:00+07:00'),
    })
    expect(nextForXyz).toBe(new Date('2099-11-03T10:00:00+07:00').toISOString())
  })

  it('enforces Missed-Window Guard (anti-serobot) and supports Smart Reschedule to next open block', async () => {
    const db = await createTestDb()
    const env = await seedWave1Workspace(db)

    await env.seedContent('c-late-slice', '301-R', 'sliceoflivou')
    await env.seedContent('c-ontime-xyz', '302-R', 'xyz')

    const qSlice = await ensureQueueRowForPlatform(db, 'c-late-slice', 'instagram')
    const qXyz = await ensureQueueRowForPlatform(db, 'c-ontime-xyz', 'instagram')
    expect(qSlice && qXyz).toBeTruthy()

    expect((await dispatchQueueMain(db, qSlice!, 1, '2099-12-05T09:00:00+07:00')).ok).toBe(true)
    expect((await dispatchQueueMain(db, qXyz!, 1, '2099-12-05T10:00:00+07:00')).ok).toBe(true)

    // Phone was offline during 09:00 and comes online at 10:02 WIB ->
    // @sliceoflivou (09:00) is missed_schedule_window and must NOT steal @xyz's 10:00 block!
    const pollTime = Date.parse('2099-12-05T10:02:00+07:00')
    const claimed = await pollDueMobileUploadJobs(db, env.scope, [env.serialA], pollTime)
    expect(claimed).toHaveLength(1)
    expect(claimed[0]?.expectedUsername).toBe('xyz')
    expect(claimed[0]?.queueId).toBe(qXyz)

    const [missedStage] = await db
      .select()
      .from(autoScheduleStages)
      .where(eq(autoScheduleStages.queueId, qSlice!))
    expect(missedStage?.status).toBe('failed')
    expect(missedStage?.failureCode).toBe('missed_schedule_window')

    const logs = await db.select().from(mobileDeviceExecutionLogs)
    expect(logs.some((l) => l.outcome === 'missed' && l.failureCode === 'missed_schedule_window')).toBe(true)

    // Smart reschedule picks the next clean slot outside @xyz's [10:00, 11:00) block -> 11:00 WIB.
    const activeAfterMiss = await listActiveDeviceScheduleEntries(db, 'dev-hp-a')
    const nextSlot = findNextAvailableDeviceSlot(activeAfterMiss, 'sliceoflivou', {
      afterMs: pollTime,
      currentQueueId: qSlice!,
    })
    expect(nextSlot).toBe(new Date('2099-12-05T11:00:00+07:00').toISOString())

    const rescheduled = await dispatchQueueMain(db, qSlice!, 1, nextSlot)
    expect(rescheduled.ok).toBe(true)
  })

  it('skips scheduling Facebook separately when Instagram auto cross-post to Facebook is enabled for the identity', async () => {
    const db = await createTestDb()
    const env = await seedWave1Workspace(db)
    await env.seedContent('c-crosspost-1', '401-R', 'sliceoflivou')

    await setIdentityCrossPostPrefs(db, {
      identity: 'sliceoflivou',
      instagramToFacebook: true,
      instagramToThreads: true,
    })

    const result = await scheduleAllPlatformsForContent(
      db,
      {
        contentId: 'c-crosspost-1',
        startScheduledAt: '2099-12-06T09:00:00+07:00',
      },
      Date.parse('2099-12-06T08:00:00+07:00'),
    )
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.scheduled.map((item) => item.platform)).toEqual(['tiktok', 'instagram', 'shopee'])
      expect(result.skippedPlatforms).toEqual([
        expect.objectContaining({
          platform: 'facebook',
          reason: expect.stringMatching(/Cross-post otomatis aktif dari Instagram/i),
        }),
      ])
    }
  })

  it('allows adjacent WIB hour sub-slots (09:15..09:45) when another account holds 10:00 and rejects single-platform hour overflow', async () => {
    const db = await createTestDb()
    const env = await seedWave1Workspace(db)

    // @xyz books 10:00-11:00 WIB on HP A first.
    await env.seedContent('c-adj-xyz', '402-R', 'xyz')
    const qXyzTt = await ensureQueueRowForPlatform(db, 'c-adj-xyz', 'tiktok')
    expect(qXyzTt).toBeTruthy()
    expect((await dispatchQueueMain(db, qXyzTt!, 1, '2099-11-04T10:00:00+07:00')).ok).toBe(true)

    const entries = await listActiveDeviceScheduleEntries(db, 'dev-hp-a')
    // Adjacent preceding hour sub-slots (09:00, 09:15, 09:30, 09:45) must NOT falsely collide with @xyz's 10:00 block.
    for (const subSlot of [
      '2099-11-04T09:00:00+07:00',
      '2099-11-04T09:15:00+07:00',
      '2099-11-04T09:30:00+07:00',
      '2099-11-04T09:45:00+07:00',
    ]) {
      expect(
        findConflictingDeviceEntry(subSlot, entries, undefined, { currentUsername: 'sliceoflivou' }),
      ).toBeNull()
    }
    // Execution crossing into 10:00 (09:50) or inside 10:00..10:59 MUST still conflict.
    expect(
      findConflictingDeviceEntry('2099-11-04T09:50:00+07:00', entries, undefined, {
        currentUsername: 'sliceoflivou',
      }),
    ).not.toBeNull()
    expect(
      findConflictingDeviceEntry('2099-11-04T10:30:00+07:00', entries, undefined, {
        currentUsername: 'sliceoflivou',
      }),
    ).not.toBeNull()

    // Full 4-platform block for @sliceoflivou at 09:00..09:45 WIB succeeds right before @xyz's 10:00 block!
    await env.seedContent('c-adj-slice', '403-R', 'sliceoflivou')
    const adjBlock = await scheduleAllPlatformsForContent(
      db,
      { contentId: 'c-adj-slice', startScheduledAt: '2099-11-04T09:00:00+07:00' },
      Date.parse('2099-11-04T07:00:00+07:00'),
    )
    expect(adjBlock.ok).toBe(true)
    if (adjBlock.ok) {
      expect(adjBlock.scheduled).toHaveLength(4)
    }

    // Single-platform explicit start time crossing the hour boundary (09:50 or 09:45:01) is rejected with 400.
    await db.insert(workspaceDevices).values({
      id: 'dev-hp-solo',
      workspaceId: env.workspaceId,
      bridgeId: env.bridgeId,
      serial: 'HP-WAVE1-SOLO',
      name: 'HP Solo Kantor',
      state: 'device',
      lastSeenAt: '2099-12-05T01:00:00.000Z',
    })
    await db.insert(accounts).values({
      id: 'acc-solo-tt',
      workspaceId: env.workspaceId,
      platform: 'tiktok',
      username: 'soloacct',
    })
    await assignPlatformAccountToDevice(db, env.workspaceId, {
      deviceId: 'dev-hp-solo',
      accountId: 'acc-solo-tt',
      slotNumber: 1,
    })
    await env.seedContent('c-solo-1', '404-R', 'soloacct')
    const nowSolo = Date.parse('2099-11-05T07:00:00+07:00')

    const overflowMin = await scheduleAllPlatformsForContent(
      db,
      { contentId: 'c-solo-1', startScheduledAt: '2099-11-05T09:50:00+07:00' },
      nowSolo,
    )
    expect(overflowMin.ok).toBe(false)
    if (!overflowMin.ok) {
      expect(overflowMin.statusCode).toBe(400)
      expect(overflowMin.error).toMatch(/blok jam yang sama/i)
    }

    const overflowSec = await scheduleAllPlatformsForContent(
      db,
      { contentId: 'c-solo-1', startScheduledAt: '2099-11-05T09:45:01+07:00' },
      nowSolo,
    )
    expect(overflowSec.ok).toBe(false)
    if (!overflowSec.ok) {
      expect(overflowSec.statusCode).toBe(400)
    }

    // Exact boundary 09:45:00 (+15m = 10:00:00) fits cleanly inside the 09:00 clock hour.
    const exactFit = await scheduleAllPlatformsForContent(
      db,
      { contentId: 'c-solo-1', startScheduledAt: '2099-11-05T09:45:00+07:00' },
      nowSolo,
    )
    expect(exactFit.ok).toBe(true)
  })

  it('handles multi-device collision rollback and skips unbound platforms cleanly in scheduleAllPlatformsForContent', async () => {
    const db = await createTestDb()
    const env = await seedWave1Workspace(db)
    const nowIso = '2099-12-05T01:00:00.000Z'

    await db.insert(workspaceDevices).values([
      {
        id: 'dev-hp-c',
        workspaceId: env.workspaceId,
        bridgeId: env.bridgeId,
        serial: 'HP-WAVE1-C',
        name: 'Samsung A56 Kantor',
        state: 'device',
        lastSeenAt: nowIso,
      },
      {
        id: 'dev-hp-b',
        workspaceId: env.workspaceId,
        bridgeId: env.bridgeId,
        serial: 'HP-WAVE1-B',
        name: 'Samsung S24 Kantor',
        state: 'device',
        lastSeenAt: nowIso,
      },
    ])

    await db.insert(accounts).values([
      { id: 'acc-m-tt', workspaceId: env.workspaceId, platform: 'tiktok', username: 'multidev' },
      { id: 'acc-m-sh', workspaceId: env.workspaceId, platform: 'shopee', username: 'multidev' },
      { id: 'acc-m-ig', workspaceId: env.workspaceId, platform: 'instagram', username: 'multidev' },
      { id: 'acc-b-tt', workspaceId: env.workspaceId, platform: 'tiktok', username: 'blocker_b' },
    ])
    // Bind tiktok -> HP C, shopee -> HP B, leave instagram UNBOUND (no legacy slot!).
    await assignPlatformAccountToDevice(db, env.workspaceId, {
      deviceId: 'dev-hp-c',
      accountId: 'acc-m-tt',
      slotNumber: 1,
    })
    await assignPlatformAccountToDevice(db, env.workspaceId, {
      deviceId: 'dev-hp-b',
      accountId: 'acc-m-sh',
      slotNumber: 1,
    })
    await assignPlatformAccountToDevice(db, env.workspaceId, {
      deviceId: 'dev-hp-b',
      accountId: 'acc-b-tt',
      slotNumber: 2,
    })

    // Occupy 09:00 WIB on HP B with @blocker_b while HP C is free at 09:00 WIB.
    await env.seedContent('c-blk-b', '405-R', 'blocker_b')
    const qBlk = await ensureQueueRowForPlatform(db, 'c-blk-b', 'tiktok')
    expect(qBlk).toBeTruthy()
    expect((await dispatchQueueMain(db, qBlk!, 1, '2099-11-06T09:00:00+07:00')).ok).toBe(true)

    await env.seedContent('c-multi-1', '406-R', 'multidev')
    const nowMulti = Date.parse('2099-11-06T08:30:00+07:00')

    // Explicit 09:00 WIB must detect HP B conflict and commit NOTHING on HP C.
    const blockedMulti = await scheduleAllPlatformsForContent(
      db,
      { contentId: 'c-multi-1', startScheduledAt: '2099-11-06T09:00:00+07:00' },
      nowMulti,
    )
    expect(blockedMulti.ok).toBe(false)
    if (!blockedMulti.ok) {
      expect(blockedMulti.statusCode).toBe(409)
      expect(blockedMulti.error).toMatch(/Samsung S24 Kantor/i)
    }
    expect(await listActiveDeviceScheduleEntries(db, 'dev-hp-c')).toHaveLength(0)

    // Auto-slotting skips 09:00 (busy on HP B), picks 10:00 across both phones, and skips unbound instagram!
    const autoMulti = await scheduleAllPlatformsForContent(
      db,
      { contentId: 'c-multi-1' },
      nowMulti,
    )
    expect(autoMulti.ok).toBe(true)
    if (autoMulti.ok) {
      expect(autoMulti.blockStartAt).toBe(new Date('2099-11-06T10:00:00+07:00').toISOString())
      expect(autoMulti.scheduled.map((s) => s.platform)).toEqual(['tiktok', 'shopee'])
      expect(autoMulti.skippedPlatforms).toEqual([
        expect.objectContaining({
          platform: 'instagram',
          reason: expect.stringMatching(/belum terpasang ke slot HP/i),
        }),
      ])
    }
  })

  it('keeps TikTok content_upload organic even on a cart-ready account, and still records an in-upload cart reported by an older connector (B.4)', async () => {
    const db = await createTestDb()
    const env = await seedWave1Workspace(db)

    // 1. Account marked `not_ready` still gets organic-first empty productNames.
    expect(await updateAccount(db, 'acc-s-tt', { tiktokCartStatus: 'not_ready' })).toBe('ok')
    await env.seedContent('c-b4-org', '410-R', 'sliceoflivou')
    const qOrg = await ensureQueueRowForPlatform(db, 'c-b4-org', 'tiktok')
    expect((await dispatchQueueMain(db, qOrg!, 1, '2099-12-08T09:00:00+07:00')).ok).toBe(true)

    const orgNow = Date.parse('2099-12-08T09:01:00+07:00')
    const [orgJob] = await pollDueMobileUploadJobs(db, env.scope, [env.serialA], orgNow)
    expect(orgJob?.productNames).toEqual([])
    await completeMobileUploadJob(
      db,
      env.scope,
      {
        stageId: orgJob!.stageId,
        deviceSerial: env.serialA,
        fence: orgJob!.fence,
        claimToken: orgJob!.claimToken,
        outcome: 'published',
        publishedUrl: 'https://www.tiktok.com/@sliceoflivou/video/7400999000001',
      },
      orgNow + 10_000,
    )

    // 2. A `ready` account is organic first too (ADR-0094). A job claimed before that change may still report
    //    cartAttached=true, and that must keep confirming cartConfirmed + unggahan_cart_products.
    expect(await updateAccount(db, 'acc-s-tt', { tiktokCartStatus: 'ready' })).toBe('ok')
    await env.seedContent('c-b4-ready', '411-R', 'sliceoflivou')
    const qReady = await ensureQueueRowForPlatform(db, 'c-b4-ready', 'tiktok')
    expect((await dispatchQueueMain(db, qReady!, 1, '2099-12-08T10:00:00+07:00')).ok).toBe(true)

    const readyNow = Date.parse('2099-12-08T10:01:00+07:00')
    const [readyJob] = await pollDueMobileUploadJobs(db, env.scope, [env.serialA], readyNow)
    expect(readyJob?.productNames).toEqual([])

    const completed = await completeMobileUploadJob(
      db,
      env.scope,
      {
        stageId: readyJob!.stageId,
        deviceSerial: env.serialA,
        fence: readyJob!.fence,
        claimToken: readyJob!.claimToken,
        outcome: 'published',
        publishedUrl: 'https://www.tiktok.com/@sliceoflivou/video/7400999000002',
        cartAttached: true,
      },
      readyNow + 10_000,
    )
    expect(completed.status).toBe('completed')
    expect(completed.unggahanId).toBeTruthy()

    const [readyUpload] = await db
      .select()
      .from(unggahans)
      .where(eq(unggahans.id, completed.unggahanId!))
    expect(readyUpload?.cartConfirmed).toBe(true)

    const [readyStage] = await db
      .select()
      .from(autoScheduleStages)
      .where(eq(autoScheduleStages.id, readyJob!.stageId))
    expect(readyStage?.cartConfirmed).toBe(true)

    const readyCartRows = await db
      .select()
      .from(unggahanCartProducts)
      .where(eq(unggahanCartProducts.unggahanId, completed.unggahanId!))
    expect(readyCartRows.map((row) => row.productId)).toEqual(['prod-serum'])

    // Organic post remains pending in Keranjang TikTok, while in-upload carted post does not.
    const pending = await listPendingTikTokCartItems(db, readyNow + 60_000)
    expect(pending.map((item) => item.contentId)).toEqual(['c-b4-org'])
  })

  it('rejects non-HTTP or wrong-platform publishedUrl on tiktok_cart completion (B.3)', async () => {
    const db = await createTestDb()
    const env = await seedWave1Workspace(db)
    expect(await updateAccount(db, 'acc-s-tt', { tiktokCartStatus: 'ready' })).toBe('ok')

    await env.seedContent('c-b3-cart', '412-R', 'sliceoflivou')
    const qTt = await ensureQueueRowForPlatform(db, 'c-b3-cart', 'tiktok')
    expect((await dispatchQueueMain(db, qTt!, 1, '2099-12-08T11:00:00+07:00')).ok).toBe(true)

    const uploadNow = Date.parse('2099-12-08T11:01:00+07:00')
    const [uploadJob] = await pollDueMobileUploadJobs(db, env.scope, [env.serialA], uploadNow)
    const uploaded = await completeMobileUploadJob(
      db,
      env.scope,
      {
        stageId: uploadJob!.stageId,
        deviceSerial: env.serialA,
        fence: uploadJob!.fence,
        claimToken: uploadJob!.claimToken,
        outcome: 'published',
        publishedUrl: 'https://www.tiktok.com/@sliceoflivou/video/7400999000010',
      },
      uploadNow + 10_000,
    )

    const scheduledCart = await scheduleTikTokCartJob(
      db,
      { unggahanId: uploaded.unggahanId!, scheduledAt: '2099-12-08T12:00:00+07:00' },
      uploadNow + 20_000,
    )
    expect(scheduledCart.ok).toBe(true)

    const cartNow = Date.parse('2099-12-08T12:01:00+07:00')
    const [cartJob] = await pollDueMobileUploadJobs(db, env.scope, [env.serialA], cartNow)
    expect(cartJob?.jobKind).toBe('tiktok_cart')

    for (const badUrl of [
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'https://www.instagram.com/reel/wrongplatform/',
    ]) {
      const res = await handleMobileUploadJobsRequest(
        new Request('https://affiliate.livougroup.com/api/internal-mobile-upload/jobs', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${env.token}`,
          },
          body: JSON.stringify({
            action: 'complete_job',
            stageId: cartJob!.stageId,
            deviceSerial: env.serialA,
            fence: cartJob!.fence,
            claimToken: cartJob!.claimToken,
            outcome: 'published',
            publishedUrl: badUrl,
          }),
        }),
        { db, now: () => cartNow + 5_000 },
      )
      expect(res.status).toBe(400)
    }

    // Valid TikTok URL still succeeds and logs the normalized URL.
    const okRes = await handleMobileUploadJobsRequest(
      new Request('https://affiliate.livougroup.com/api/internal-mobile-upload/jobs', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${env.token}`,
        },
        body: JSON.stringify({
          action: 'complete_job',
          stageId: cartJob!.stageId,
          deviceSerial: env.serialA,
          fence: cartJob!.fence,
          claimToken: cartJob!.claimToken,
          outcome: 'published',
          publishedUrl: 'www.tiktok.com/@sliceoflivou/video/7400999000010',
        }),
      }),
      { db, now: () => cartNow + 6_000 },
    )
    expect(okRes.status).toBe(200)
    const cartLogs = await db
      .select()
      .from(mobileDeviceExecutionLogs)
      .where(eq(mobileDeviceExecutionLogs.targetId, cartJob!.stageId))
    expect(cartLogs[0]?.resultUrl).toBe('https://www.tiktok.com/@sliceoflivou/video/7400999000010')
  })

  it('prevents cancel-vs-claim races in cancelTikTokCartJob and cancelMobileScheduledStage with atomic SQL guards (B.6)', async () => {
    const db = await createTestDb()
    const env = await seedWave1Workspace(db)
    expect(await updateAccount(db, 'acc-s-tt', { tiktokCartStatus: 'ready' })).toBe('ok')

    // 1. Mobile stage cancel: unclaimed succeeds (including explicit JSONB execution=null); claimed returns 409.
    await env.seedContent('c-b6-stage', '413-R', 'sliceoflivou')
    const qIg = await ensureQueueRowForPlatform(db, 'c-b6-stage', 'instagram')
    expect((await dispatchQueueMain(db, qIg!, 1, '2099-12-09T09:00:00+07:00')).ok).toBe(true)

    const [stageBefore] = await db
      .select()
      .from(autoScheduleStages)
      .where(eq(autoScheduleStages.queueId, qIg!))
    // Simulate a retried stage carrying explicit JSONB {"execution": null}
    await db
      .update(autoScheduleStages)
      .set({ submissionSnapshot: { ...stageBefore!.submissionSnapshot!, execution: null } })
      .where(eq(autoScheduleStages.id, stageBefore!.id))

    const canceledUnclaimed = await cancelMobileScheduledStage(db, { queueId: qIg! })
    expect(canceledUnclaimed).toEqual({ ok: true })

    // Re-schedule and claim via pollDueMobileUploadJobs -> cancel MUST return 409 and keep device lease intact.
    expect((await dispatchQueueMain(db, qIg!, 1, '2099-12-09T10:00:00+07:00')).ok).toBe(true)
    const pollNow = Date.parse('2099-12-09T10:01:00+07:00')
    const [claimedStage] = await pollDueMobileUploadJobs(db, env.scope, [env.serialA], pollNow)
    expect(claimedStage?.queueId).toBe(qIg)

    const cancelWhileRunning = await cancelMobileScheduledStage(db, { queueId: qIg! })
    expect(cancelWhileRunning.ok).toBe(false)
    if (!cancelWhileRunning.ok) {
      expect(cancelWhileRunning.statusCode).toBe(409)
    }

    const [deviceDuringClaim] = await db
      .select()
      .from(workspaceDevices)
      .where(eq(workspaceDevices.id, 'dev-hp-a'))
    expect(deviceDuringClaim?.activeJobId).toBe(`mobile_upload:${claimedStage!.stageId}`)

    // Complete stage to free HP A for TikTok cart race test.
    await completeMobileUploadJob(
      db,
      env.scope,
      {
        stageId: claimedStage!.stageId,
        deviceSerial: env.serialA,
        fence: claimedStage!.fence,
        claimToken: claimedStage!.claimToken,
        outcome: 'published',
        publishedUrl: 'https://www.instagram.com/reel/b6-ok/',
      },
      pollNow + 5_000,
    )

    // 2. TikTok cart cancel: unknown returns 404, unclaimed scheduled succeeds, claimed/executionState!=null returns 409.
    expect(await cancelTikTokCartJob(db, 'missing-cart-id')).toMatchObject({ ok: false, statusCode: 404 })

    await env.seedContent('c-b6-cart', '414-R', 'sliceoflivou')
    const qTt = await ensureQueueRowForPlatform(db, 'c-b6-cart', 'tiktok')
    expect((await dispatchQueueMain(db, qTt!, 1, '2099-12-09T11:00:00+07:00')).ok).toBe(true)
    const ttNow = Date.parse('2099-12-09T11:01:00+07:00')
    const [ttJob] = await pollDueMobileUploadJobs(db, env.scope, [env.serialA], ttNow)
    const ttDone = await completeMobileUploadJob(
      db,
      env.scope,
      {
        stageId: ttJob!.stageId,
        deviceSerial: env.serialA,
        fence: ttJob!.fence,
        claimToken: ttJob!.claimToken,
        outcome: 'published',
        publishedUrl: 'https://www.tiktok.com/@sliceoflivou/video/7400999000099',
      },
      ttNow + 5_000,
    )

    const cart1 = await scheduleTikTokCartJob(
      db,
      { unggahanId: ttDone.unggahanId!, scheduledAt: '2099-12-09T12:00:00+07:00' },
      ttNow + 10_000,
    )
    expect(cart1.ok).toBe(true)
    if (!cart1.ok) throw new Error(cart1.error)

    // Unclaimed scheduled cart job cancels cleanly.
    expect(await cancelTikTokCartJob(db, cart1.jobId)).toEqual({ ok: true })

    // Re-schedule, claim, and verify cancel returns 409 while leaving running job untouched.
    const cart2 = await scheduleTikTokCartJob(
      db,
      { unggahanId: ttDone.unggahanId!, scheduledAt: '2099-12-09T13:00:00+07:00' },
      ttNow + 20_000,
    )
    expect(cart2.ok).toBe(true)
    if (!cart2.ok) throw new Error(cart2.error)

    const cartClaimNow = Date.parse('2099-12-09T13:01:00+07:00')
    const [claimedCart] = await pollDueMobileUploadJobs(db, env.scope, [env.serialA], cartClaimNow)
    expect(claimedCart?.stageId).toBe(cart2.jobId)

    const cancelClaimedCart = await cancelTikTokCartJob(db, cart2.jobId)
    expect(cancelClaimedCart).toMatchObject({ ok: false, statusCode: 409 })

    const [cartRowAfter] = await db
      .select()
      .from(tiktokCartJobs)
      .where(eq(tiktokCartJobs.id, cart2.jobId))
    expect(cartRowAfter?.status).toBe('running')
    expect(cartRowAfter?.executionState).toBe('claimed')
  })
})
