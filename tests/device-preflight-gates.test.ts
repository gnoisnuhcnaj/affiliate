import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import {
  accounts,
  autoSchedulePublications,
  autoScheduleQueue,
  contentProducts,
  contents,
  devicePlatformAccountSlots,
  iamApplications,
  iamOrganizations,
  productAffiliateLinks,
  products,
  unggahanProducts,
  unggahans,
  workspaceBridges,
  workspaceDevices,
  workspaces,
} from '@/db/schema'
import {
  getBrokenDeviceSlotIssue,
  type AccountDeviceSlotSummary,
} from '@/lib/device-slot-types'
import { getMobileWeeklyPlannerData } from '@/lib/mobile-weekly-planner'
import { getOverviewData } from '@/lib/overview-server'
import { availabilityForRow, startMobileMcpMain } from '@/lib/publication-dispatch'
import { scheduleAllPlatformsForContent } from '@/lib/publication-schedule-all'
import {
  listPendingTikTokCartItems,
  scheduleTikTokCartJob,
} from '@/lib/tiktok-cart-scheduling'
import { assignPlatformAccountToDevice } from '@/lib/workspaces/device-account-slots'
import { createTestDb } from './helpers/test-db'

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

async function seedFarmFixture(db: Awaited<ReturnType<typeof createTestDb>>, nowIso: string) {
  const orgId = nanoid()
  const appId = nanoid()
  const workspaceId = nanoid()
  const bridgeId = 'c'.repeat(21)
  const credential = `wbridge_${bridgeId}_${'m'.repeat(43)}`
  const deviceId = nanoid()

  await db.insert(iamOrganizations).values({ id: orgId, name: 'Livou Org' })
  await db.insert(iamApplications).values({ id: appId, name: 'Affiliate App' })
  await db.insert(workspaces).values({
    id: workspaceId,
    organizationId: orgId,
    applicationId: appId,
    name: 'Livou Internal',
    active: true,
  })
  await db.insert(workspaceBridges).values({
    id: bridgeId,
    workspaceId,
    name: 'pc kantor galaxy',
    hostId: 'host-galaxy',
    generation: 1,
    credentialHash: sha256(credential),
    lastSeenAt: nowIso,
  })
  await db.insert(workspaceDevices).values({
    id: deviceId,
    workspaceId,
    bridgeId,
    serial: 'RRCT602T43R',
    name: 'S22 milik Abang',
    state: 'device',
    batteryPercent: 80,
    freeStorageMb: 12_000,
    screenLocked: false,
    lastSeenAt: nowIso,
  })

  return { workspaceId, bridgeId, deviceId }
}

describe('Pre-Flight Gate kesehatan sesi HP (/content, Weekly Planner, Keranjang TikTok, Overview)', () => {
  it('blocks only confirmed broken sessions (logged_out, app_missing, mismatch) in getBrokenDeviceSlotIssue & availabilityForRow', () => {
    const now = Date.parse('2099-12-06T05:00:00.000Z')
    const liveIso = new Date(now - 5_000).toISOString()
    const offlineIso = new Date(now - 180_000).toISOString()

    const baseSlot: AccountDeviceSlotSummary = {
      deviceId: 'dev-1',
      deviceName: 'S22 milik Abang',
      deviceState: 'device',
      deviceLastSeenAt: liveIso,
      bridgeId: 'b1',
      bridgeName: 'pc kantor galaxy',
      slotNumber: 1,
    }

    // Confirmed broken states block scheduling.
    const loggedOut = availabilityForRow(
      {
        platform: 'tiktok',
        accountId: 'acc-1',
        status: 'pending',
        deviceSlot: { ...baseSlot, sessionStatus: 'logged_out' },
        now,
      },
      true,
    )
    expect(loggedOut.ready).toBe(false)
    expect(loggedOut.reasonCode).toBe('device_logged_out')
    expect(loggedOut.reason).toContain('logout')

    const appMissing = availabilityForRow(
      {
        platform: 'shopee',
        accountId: 'acc-2',
        status: 'pending',
        deviceSlot: { ...baseSlot, sessionStatus: 'app_missing' },
        now,
      },
      true,
    )
    expect(appMissing.ready).toBe(false)
    expect(appMissing.reasonCode).toBe('device_app_missing')

    const mismatch = availabilityForRow(
      {
        platform: 'facebook',
        accountId: 'acc-3',
        status: 'pending',
        deviceSlot: { ...baseSlot, sessionStatus: 'mismatch', detectedHandle: '@akunlain' },
        now,
      },
      true,
    )
    expect(mismatch.ready).toBe(false)
    expect(mismatch.reasonCode).toBe('device_account_mismatch')
    expect(mismatch.reason).toContain('@akunlain')

    // Verified, unchecked, transient error, and offline-but-verified remain schedulable.
    expect(getBrokenDeviceSlotIssue({ ...baseSlot, sessionStatus: 'verified' }, 'tiktok')).toBeNull()
    expect(getBrokenDeviceSlotIssue({ ...baseSlot, sessionStatus: 'unchecked' }, 'tiktok')).toBeNull()
    expect(getBrokenDeviceSlotIssue({ ...baseSlot, sessionStatus: 'error' }, 'tiktok')).toBeNull()
    expect(
      availabilityForRow(
        {
          platform: 'tiktok',
          accountId: 'acc-1',
          status: 'pending',
          deviceSlot: { ...baseSlot, deviceLastSeenAt: offlineIso, sessionStatus: 'verified' },
          now,
        },
        true,
      ),
    ).toMatchObject({ ready: true, reasonCode: 'device_offline' })
  })

  it('rejects startMobileMcpMain, skips broken platforms in scheduleAllPlatformsForContent, and gates Weekly Planner + TikTok Cart + Overview', async () => {
    const db = await createTestDb()
    const nowMs = Date.parse('2099-12-06T03:00:00.000Z')
    const nowIso = new Date(nowMs).toISOString()
    const futureIso = new Date(nowMs + 2 * 60 * 60_000).toISOString()
    const { workspaceId, deviceId } = await seedFarmFixture(db, nowIso)

    const ttAccId = nanoid()
    const shAccId = nanoid()
    const fbAccId = nanoid()
    await db.insert(accounts).values([
      {
        id: ttAccId,
        workspaceId,
        platform: 'tiktok',
        username: '@sliceoflivou',
        status: 'active',
        tiktokCartStatus: 'ready',
      },
      {
        id: shAccId,
        workspaceId,
        platform: 'shopee',
        username: '@sliceoflivou',
        status: 'active',
      },
      {
        id: fbAccId,
        workspaceId,
        platform: 'facebook',
        username: '@otherbrand',
        status: 'active',
      },
    ])

    await assignPlatformAccountToDevice(db, workspaceId, { deviceId, accountId: ttAccId, slotNumber: 1 })
    await assignPlatformAccountToDevice(db, workspaceId, { deviceId, accountId: shAccId, slotNumber: 1 })
    await assignPlatformAccountToDevice(db, workspaceId, { deviceId, accountId: fbAccId, slotNumber: 2 })

    // Mark TikTok verified, Shopee app_missing, and Facebook (@otherbrand) logged_out!
    await db
      .update(devicePlatformAccountSlots)
      .set({ sessionStatus: 'verified', verifiedAt: nowIso })
      .where(eq(devicePlatformAccountSlots.accountId, ttAccId))
    await db
      .update(devicePlatformAccountSlots)
      .set({ sessionStatus: 'app_missing' })
      .where(eq(devicePlatformAccountSlots.accountId, shAccId))
    await db
      .update(devicePlatformAccountSlots)
      .set({ sessionStatus: 'logged_out' })
      .where(eq(devicePlatformAccountSlots.accountId, fbAccId))

    const productId = nanoid()
    const contentHealthyMixId = nanoid()
    const contentAllBrokenId = nanoid()
    const fbQueueId = nanoid()

    await db.insert(products).values({
      id: productId,
      brand: 'BrandTest',
      name: 'Produk Test',
      photoFilename: 'products/p1/cover.jpg',
      shopeeLink: 'https://shopee.co.id/product/1/2',
      picName: 'Admin Livou',
      createdAt: nowIso,
    })
    await db.insert(productAffiliateLinks).values({
      id: nanoid(),
      productId,
      platform: 'shopee',
      affiliateAccountId: shAccId,
      link: 'https://s.shopee.co.id/testlink',
    })
    await db.insert(contents).values([
      {
        id: contentHealthyMixId,
        workspaceId,
        filename: 'mix.mp4',
        videoFilename: 'mix.mp4',
        jenis: 'reel',
        contentCode: '010-R',
        accountUsername: 'sliceoflivou',
        uploadedAt: nowIso,
      },
      {
        id: contentAllBrokenId,
        workspaceId,
        filename: 'broken.mp4',
        videoFilename: 'broken.mp4',
        jenis: 'reel',
        contentCode: '011-R',
        accountUsername: 'otherbrand',
        uploadedAt: nowIso,
      },
    ])
    await db.insert(contentProducts).values([
      {
        id: nanoid(),
        contentId: contentHealthyMixId,
        productId,
        brand: 'BrandTest',
        productName: 'Produk Test',
        shopeeLink: 'https://s.shopee.co.id/testlink',
        affiliateLink: 'https://s.shopee.co.id/testlink',
        position: 1,
      },
      {
        id: nanoid(),
        contentId: contentAllBrokenId,
        productId,
        brand: 'BrandTest',
        productName: 'Produk Test',
        shopeeLink: 'https://s.shopee.co.id/testlink',
        affiliateLink: 'https://s.shopee.co.id/testlink',
        position: 1,
      },
    ])
    await db.insert(autoSchedulePublications).values([
      {
        id: nanoid(),
        contentId: contentHealthyMixId,
        caption: 'Caption mix sehat',
        commentText: 'Cek link',
        revision: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: nanoid(),
        contentId: contentAllBrokenId,
        caption: 'Caption semua rusak',
        commentText: 'Cek link',
        revision: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ])
    await db.insert(autoScheduleQueue).values({
      id: fbQueueId,
      contentId: contentAllBrokenId,
      platform: 'facebook',
      accountId: fbAccId,
      caption: 'Caption semua rusak',
      scheduledFor: futureIso,
      status: 'pending',
      createdAt: nowIso,
      updatedAt: nowIso,
    })

    // 1. Direct startMobileMcpMain blocks logged_out Facebook slot upfront.
    const directBlocked = await startMobileMcpMain(db, fbQueueId, {
      deviceSlot: {
        deviceId,
        deviceName: 'S22 milik Abang',
        deviceState: 'device',
        deviceLastSeenAt: nowIso,
        bridgeId: 'c'.repeat(21),
        bridgeName: 'pc kantor galaxy',
        slotNumber: 2,
        sessionStatus: 'logged_out',
      },
      scheduledAt: futureIso,
      now: nowMs,
    })
    expect(directBlocked.ok).toBe(false)
    expect(directBlocked.error).toContain('logout')

    // 1b. Injected `now` clock passthrough works deterministically even for historical timestamps.
    const historicalNowMs = Date.parse('2026-06-01T03:00:00.000Z')
    const historicalFutureIso = new Date(historicalNowMs + 2 * 60 * 60_000).toISOString()
    const directBlockedHistorical = await startMobileMcpMain(db, fbQueueId, {
      deviceSlot: {
        deviceId,
        deviceName: 'S22 milik Abang',
        deviceState: 'device',
        deviceLastSeenAt: nowIso,
        bridgeId: 'c'.repeat(21),
        bridgeName: 'pc kantor galaxy',
        slotNumber: 2,
        sessionStatus: 'logged_out',
      },
      scheduledAt: historicalFutureIso,
      now: historicalNowMs,
    })
    expect(directBlockedHistorical.ok).toBe(false)
    expect(directBlockedHistorical.error).toContain('logout')

    // 2. Weekly Planner reports sessionIssuesCount=2 on device, marks all-broken candidate not ready,
    //    and keeps mixed-health candidate ready for healthy TikTok while recording skipped Shopee!
    const planner = await getMobileWeeklyPlannerData(db, { now: nowMs })
    const plannerDevice = planner.devices.find((d) => d.id === deviceId)
    expect(plannerDevice?.sessionIssuesCount).toBe(2)

    const mixCandidate = planner.candidates.find((c) => c.contentId === contentHealthyMixId)
    expect(mixCandidate?.ready).toBe(true)
    expect(mixCandidate?.pendingPlatforms).toEqual(['tiktok'])
    expect(mixCandidate?.skippedBrokenPlatforms).toHaveLength(1)
    expect(mixCandidate?.skippedBrokenPlatforms?.[0]?.platform).toBe('shopee')

    const brokenCandidate = planner.candidates.find((c) => c.contentId === contentAllBrokenId)
    expect(brokenCandidate?.ready).toBe(false)
    expect(brokenCandidate?.notReadyReason).toContain('logout')

    // 3. scheduleAllPlatformsForContent skips broken Shopee and schedules healthy TikTok; rejects all-broken content with 400.
    const mixScheduled = await scheduleAllPlatformsForContent(
      db,
      { contentId: contentHealthyMixId, startScheduledAt: futureIso },
      nowMs,
    )
    expect(mixScheduled.ok).toBe(true)
    if (mixScheduled.ok) {
      expect(mixScheduled.scheduled.map((s) => s.platform)).toEqual(['tiktok'])
      expect(mixScheduled.skippedPlatforms?.map((s) => s.platform)).toEqual(['shopee'])
    }

    const brokenScheduled = await scheduleAllPlatformsForContent(
      db,
      { contentId: contentAllBrokenId, startScheduledAt: futureIso },
      nowMs,
    )
    expect(brokenScheduled.ok).toBe(false)
    if (!brokenScheduled.ok) {
      expect(brokenScheduled.statusCode).toBe(400)
      expect(brokenScheduled.error).toContain('logout')
    }

    // 4. TikTok Cart pre-flight gate: when TikTok becomes logged_out, eligibility becomes 'device_session_issue' & scheduleTikTokCartJob rejects.
    const unggahanId = nanoid()
    await db.insert(unggahans).values({
      id: unggahanId,
      contentId: contentHealthyMixId,
      platform: 'tiktok',
      socialAccountId: ttAccId,
      linkUpload: 'https://www.tiktok.com/@sliceoflivou/video/7445111111111111111',
      uploadedAt: nowIso,
      cartConfirmed: false,
      createdAt: nowIso,
    })
    await db.insert(unggahanProducts).values({
      id: nanoid(),
      unggahanId,
      productId,
      position: 1,
    })
    await db
      .update(devicePlatformAccountSlots)
      .set({ sessionStatus: 'logged_out' })
      .where(eq(devicePlatformAccountSlots.accountId, ttAccId))

    const pendingCarts = await listPendingTikTokCartItems(db, nowMs)
    expect(pendingCarts.find((item) => item.unggahanId === unggahanId)?.eligibility).toBe(
      'device_session_issue',
    )

    const cartSchedule = await scheduleTikTokCartJob(
      db,
      { unggahanId, scheduledAt: futureIso },
      nowMs,
    )
    expect(cartSchedule.ok).toBe(false)
    if (!cartSchedule.ok) {
      expect(cartSchedule.statusCode).toBe(400)
      expect(cartSchedule.error).toContain('logout')
    }

    // 5. Overview reports brokenAccountSlotsCount (3: TikTok logged_out, Shopee app_missing, FB logged_out) & devicesNeedingAttentionCount (1).
    const overview = await getOverviewData(
      db,
      { role: 'admin', allowedPages: null, accountLevel: 'admin' },
      'today',
      new Date(nowMs),
    )
    expect(overview.mobileFarm?.brokenAccountSlotsCount).toBe(3)
    expect(overview.mobileFarm?.devicesNeedingAttentionCount).toBe(1)
  })
})
