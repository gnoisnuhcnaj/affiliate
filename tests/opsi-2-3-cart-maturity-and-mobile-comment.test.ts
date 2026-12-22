import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { and, eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import {
  accounts,
  autoSchedulePublications,
  autoScheduleQueue,
  autoScheduleStages,
  contentProducts,
  contents,
  iamApplications,
  iamOrganizations,
  mobileDeviceExecutionLogs,
  productAffiliateLinks,
  products,
  publicationAttempts,
  tiktokCartJobs,
  unggahanProducts,
  unggahans,
  workspaceBridges,
  workspaceDevices,
  workspaces,
} from '@/db/schema'
import {
  createDefaultMobileMcpUploadDriver,
  diagnosePlatformScreenElements,
  type MobileToolInvoker,
} from '@/connector/core/mobile-platform-uploader'
import type { ClaimedMobileUploadJob } from '@/connector/protocol/mobile-upload-jobs'
import { ensureQueueRowForPlatform } from '@/lib/api-auto-schedule'
import { listUnggahans } from '@/lib/api-unggahan'
import {
  cancelMobileScheduledStage,
  getMobileScheduleTimeline,
  resolveUnknownMobileJob,
} from '@/lib/mobile-schedule-control'
import {
  checkpointMobileUploadJob,
  completeMobileUploadJob,
  pollDueMobileUploadJobs,
} from '@/lib/mobile-upload-runner'
import { dispatchQueueComment, dispatchQueueMain } from '@/lib/provider-dispatch'
import {
  batchScheduleTikTokCartJobs,
  listPendingTikTokCartItems,
} from '@/lib/tiktok-cart-scheduling'
import {
  evaluateTikTokOrganicMaturity,
  extractLatestViews,
  sortPendingTikTokCartForBatch,
} from '@/lib/tiktok-cart-scheduling-shared'
import { assignAccountIdentityToDevice } from '@/lib/workspaces/device-account-slots'
import { createTestDb } from './helpers/test-db'

type TestDb = Awaited<ReturnType<typeof createTestDb>>

const SAMPLE_PNG_BASE64 = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
).toString('base64')

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

async function seedOpsi23Fixture(db: TestDb) {
  const nowIso = '2099-12-05T02:00:00.000Z' // 09:00 WIB
  const nowMs = Date.parse(nowIso)
  const orgId = `org-${nanoid(6)}`
  const appId = `app-${nanoid(6)}`
  const workspaceId = `ws-${nanoid(6)}`
  const bridgeId = `bridge-${nanoid(6)}`
  const deviceAId = `dev-a-${nanoid(6)}`
  const deviceBId = `dev-b-${nanoid(6)}`
  const serialA = 'SER-OPSI23-A'
  const serialB = 'SER-OPSI23-B'

  await db.insert(iamOrganizations).values({ id: orgId, name: 'Livou Org' })
  await db.insert(iamApplications).values({ id: appId, name: 'Livou Affiliate' })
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
    hostId: 'host-opsi23',
    name: 'PC Kantor Galaxy',
    credentialHash: sha256('secret'),
    lastSeenAt: nowIso,
  })
  await db.insert(workspaceDevices).values([
    {
      id: deviceAId,
      workspaceId,
      bridgeId,
      serial: serialA,
      name: 'HP Kantor A',
      state: 'device',
      lastSeenAt: nowIso,
    },
    {
      id: deviceBId,
      workspaceId,
      bridgeId,
      serial: serialB,
      name: 'HP Kantor B',
      state: 'device',
      lastSeenAt: nowIso,
    },
  ])

  await db.insert(products).values({
    id: 'prod-glow',
    workspaceId,
    brand: 'Livou',
    name: 'Serum Glow 30ml',
    photoFilename: 'serum-glow.jpg',
    shopeeLink: 'https://shopee.co.id/product/1/2',
    picName: 'Admin',
  })

  await db.insert(accounts).values([
    {
      id: 'acc-s1-tt',
      platform: 'tiktok',
      username: 'slotone',
      tiktokCartStatus: 'ready',
    },
    {
      id: 'acc-s1-fb',
      platform: 'facebook',
      username: 'slotone',
    },
    {
      id: 'acc-s1-ig',
      platform: 'instagram',
      username: 'slotone',
    },
    {
      id: 'acc-s2-tt',
      platform: 'tiktok',
      username: 'slottwo',
      tiktokCartStatus: 'ready',
    },
    {
      id: 'acc-b1-tt',
      platform: 'tiktok',
      username: 'phoneb',
      tiktokCartStatus: 'ready',
    },
    {
      id: 'acc-unrev-tt',
      platform: 'tiktok',
      username: 'unreviewedacc',
      tiktokCartStatus: 'unreviewed',
    },
    {
      id: 'acc-aff-shopee',
      platform: 'shopee',
      username: 'affowner',
    },
  ])

  await db.insert(productAffiliateLinks).values({
    id: 'pal-glow-shopee',
    productId: 'prod-glow',
    affiliateAccountId: 'acc-aff-shopee',
    platform: 'shopee',
    link: 'https://s.shopee.co.id/aff-serum-glow',
  })

  await assignAccountIdentityToDevice(db, workspaceId, {
    deviceId: deviceAId,
    identityUsername: 'slotone',
    slotNumber: 1,
  })
  await assignAccountIdentityToDevice(db, workspaceId, {
    deviceId: deviceAId,
    identityUsername: 'slottwo',
    slotNumber: 2,
  })
  await assignAccountIdentityToDevice(db, workspaceId, {
    deviceId: deviceBId,
    identityUsername: 'phoneb',
    slotNumber: 1,
  })

  return {
    nowMs,
    nowIso,
    workspaceId,
    bridgeId,
    deviceAId,
    deviceBId,
    serialA,
    serialB,
    scope: { workspaceId, bridgeId, generation: 1 },
  }
}

describe('Opsi 2 — TikTok Organic Maturity Indicator & Batch Cart Scheduler', () => {
  it('classifies organic maturity across age, views, and warm-up countdown accurately', () => {
    expect(extractLatestViews({ views: 1450.9, likes: 120 })).toBe(1450)
    expect(extractLatestViews({ views: -5 })).toBeNull()
    expect(extractLatestViews(null)).toBeNull()

    expect(evaluateTikTokOrganicMaturity({ daysSinceUpload: 1, views: 200 })).toEqual({
      status: 'warming',
      reason: 'warming',
      ageReached: false,
      viewsReached: false,
      daysUntilMature: 2,
    })
    expect(evaluateTikTokOrganicMaturity({ daysSinceUpload: 3, views: null })).toEqual({
      status: 'mature',
      reason: 'age_reached',
      ageReached: true,
      viewsReached: false,
      daysUntilMature: 0,
    })
    expect(evaluateTikTokOrganicMaturity({ daysSinceUpload: 1, views: 1_500 })).toEqual({
      status: 'mature',
      reason: 'views_reached',
      ageReached: false,
      viewsReached: true,
      daysUntilMature: 0,
    })
    expect(evaluateTikTokOrganicMaturity({ daysSinceUpload: 5, views: 4_200 })).toEqual({
      status: 'mature',
      reason: 'age_and_views',
      ageReached: true,
      viewsReached: true,
      daysUntilMature: 0,
    })
  })

  it('populates views/maturity in listPendingTikTokCartItems and batch-schedules across HP slots without block collisions', async () => {
    const db = await createTestDb()
    const env = await seedOpsi23Fixture(db)

    const seedTikTokUpload = async (input: {
      id: string
      code: string
      accountId: string
      accountUsername: string
      uploadedAt: string
      views?: number
      linkUpload?: string
    }) => {
      await db.insert(contents).values({
        id: `c-${input.id}`,
        workspaceId: env.workspaceId,
        contentCode: input.code,
        filename: `${input.id}.jpg`,
        accountUsername: input.accountUsername,
      })
      await db.insert(unggahans).values({
        id: input.id,
        contentId: `c-${input.id}`,
        platform: 'tiktok',
        socialAccountId: input.accountId,
        linkUpload: input.linkUpload ?? `https://www.tiktok.com/@${input.accountUsername}/video/${input.id}`,
        uploadedAt: input.uploadedAt,
        latestMetrics: input.views !== undefined ? { views: input.views, likes: 50 } : null,
      })
      await db.insert(unggahanProducts).values({
        id: `up-${input.id}`,
        unggahanId: input.id,
        productId: 'prod-glow',
        position: 1,
      })
    }

    // Slot 1 on HP A: 1 old mature (H+5), 1 fast-rising views mature (H+1, 2500 views), 1 warming (H+1, 200 views)
    await seedTikTokUpload({
      id: 'u-s1-old',
      code: '201-R',
      accountId: 'acc-s1-tt',
      accountUsername: 'slotone',
      uploadedAt: '2099-11-30T02:00:00.000Z', // H+5
      views: 600,
    })
    await seedTikTokUpload({
      id: 'u-s1-viral',
      code: '202-R',
      accountId: 'acc-s1-tt',
      accountUsername: 'slotone',
      uploadedAt: '2099-12-04T02:00:00.000Z', // H+1
      views: 2500,
    })
    await seedTikTokUpload({
      id: 'u-s1-warm',
      code: '203-R',
      accountId: 'acc-s1-tt',
      accountUsername: 'slotone',
      uploadedAt: '2099-12-04T02:00:00.000Z', // H+1
      views: 200,
    })
    // Slot 2 on HP A: mature (H+4)
    await seedTikTokUpload({
      id: 'u-s2-old',
      code: '204-R',
      accountId: 'acc-s2-tt',
      accountUsername: 'slottwo',
      uploadedAt: '2099-12-01T02:00:00.000Z', // H+4
    })
    // Slot 1 on HP B: mature (H+4) -> can run in parallel with HP A!
    await seedTikTokUpload({
      id: 'u-b1-old',
      code: '205-R',
      accountId: 'acc-b1-tt',
      accountUsername: 'phoneb',
      uploadedAt: '2099-12-01T02:00:00.000Z', // H+4
    })
    // Unreviewed account -> must be skipped by batch scheduler
    await seedTikTokUpload({
      id: 'u-unrev',
      code: '206-R',
      accountId: 'acc-unrev-tt',
      accountUsername: 'unreviewedacc',
      uploadedAt: '2099-11-28T02:00:00.000Z',
    })

    const listed = await listPendingTikTokCartItems(db, env.nowMs)
    const byId = new Map(listed.map((item) => [item.unggahanId, item]))
    expect(byId.get('u-s1-old')).toMatchObject({
      daysSinceUpload: 5,
      views: 600,
      organicMaturity: 'mature',
      organicMaturityReason: 'age_reached',
      daysUntilMature: 0,
    })
    expect(byId.get('u-s1-viral')).toMatchObject({
      daysSinceUpload: 1,
      views: 2500,
      organicMaturity: 'mature',
      organicMaturityReason: 'views_reached',
      daysUntilMature: 0,
    })
    expect(byId.get('u-s1-warm')).toMatchObject({
      daysSinceUpload: 1,
      views: 200,
      organicMaturity: 'warming',
      organicMaturityReason: 'warming',
      daysUntilMature: 2,
    })

    const sorted = sortPendingTikTokCartForBatch(listed.filter((i) => i.tiktokCartStatus === 'ready'))
    expect(sorted[0]?.unggahanId).toBe('u-s1-old')
    expect(sorted[sorted.length - 1]?.unggahanId).toBe('u-s1-warm')

    // Batch schedule the 4 mature items + 1 unreviewed item (mixed order input)
    const batch = await batchScheduleTikTokCartJobs(
      db,
      { unggahanIds: ['u-s1-viral', 'u-s2-old', 'u-b1-old', 'u-s1-old', 'u-unrev'] },
      env.nowMs,
    )
    expect(batch.ok).toBe(true)
    expect(batch.scheduled).toHaveLength(4)
    expect(batch.skipped).toHaveLength(1)
    expect(batch.skipped[0]?.unggahanId).toBe('u-unrev')

    const schedById = new Map(batch.scheduled.map((s) => [s.unggahanId, s]))
    const tS1Old = Date.parse(schedById.get('u-s1-old')!.scheduledAt)
    const tS1Viral = Date.parse(schedById.get('u-s1-viral')!.scheduledAt)
    const tS2Old = Date.parse(schedById.get('u-s2-old')!.scheduledAt)
    const tB1Old = Date.parse(schedById.get('u-b1-old')!.scheduledAt)

    // Older video on Slot 1 claims earliest slot; second video on same account packs +15 min later.
    expect(tS1Viral - tS1Old).toBe(15 * 60_000)
    // Slot 2 on same HP A is pushed into the next WIB clock-hour block (outside Slot 1's 09:00–10:00 block)
    // while keeping at least the 15-minute execution buffer after Slot 1's last job.
    const wibHour = (ms: number) => Math.floor((ms + 7 * 60 * 60_000) / (60 * 60_000))
    expect(wibHour(tS2Old)).toBeGreaterThan(wibHour(tS1Old))
    expect(tS2Old - tS1Viral).toBeGreaterThanOrEqual(15 * 60_000)
    // HP B runs in parallel at the exact same earliest slot as HP A!
    expect(tB1Old).toBe(tS1Old)

    const storedJobs = await db.select().from(tiktokCartJobs)
    expect(storedJobs).toHaveLength(4)
  })
})

describe('Opsi 3 — Automated Self-Comment on Facebook & Instagram via Mobile MCP', () => {
  it('detects comment UI selector roles via diagnosePlatformScreenElements', () => {
    const dump = [
      'One element per line: @ref Type',
      '@e1 Button text="Komentar" id="com.instagram.android:id/row_feed_button_comment" at=100,1500 size=120x80',
      '@e2 EditText text="Tulis komentar..." id="com.instagram.android:id/layout_comment_thread_edittext" at=40,2000 size=760x100',
      '@e3 Button text="Kirim" id="com.instagram.android:id/row_thread_composer_button_send" at=840,2000 size=140x100',
    ].join('\n')

    const diag = diagnosePlatformScreenElements(dump, 'instagram')
    expect(diag.matchedRoles.commentButton).toBe(true)
    expect(diag.matchedRoles.commentInput).toBe(true)
    expect(diag.matchedRoles.commentSend).toBe(true)
  })

  it('posts main video + affiliate self-comment in one Facebook HP session and completes both stages + Unggahan.commentText', async () => {
    const db = await createTestDb()
    const env = await seedOpsi23Fixture(db)

    await db.insert(contents).values({
      id: 'c-fb-1',
      workspaceId: env.workspaceId,
      contentCode: '301-R',
      jenis: 'reel',
      filename: 'contents/301-R/cover.jpg',
      videoFilename: 'contents/301-R/video.mp4',
      accountUsername: 'slotone',
    })
    await db.insert(contentProducts).values({
      id: 'cp-fb-1',
      workspaceId: env.workspaceId,
      contentId: 'c-fb-1',
      productId: 'prod-glow',
      position: 1,
      productName: 'Serum Glow 30ml',
      brand: 'Livou',
      shopeeLink: 'https://shopee.co.id/product/1/2',
      affiliateLink: 'https://s.shopee.co.id/aff-serum-glow',
    })
    await db.insert(autoSchedulePublications).values({
      id: 'pub-fb-1',
      contentId: 'c-fb-1',
      caption: 'Review jujur Serum Glow!',
      commentText: 'Beli produk aslinya di sini:',
      commentBlocks: [{ kind: 'text', value: 'Beli produk aslinya di sini:' }, { kind: 'links' }],
      revision: 1,
    })

    const queueId = await ensureQueueRowForPlatform(db, 'c-fb-1', 'facebook')
    expect(queueId).toBeTruthy()
    const scheduled = await dispatchQueueMain(db, queueId!, 1, '2099-12-05T10:00:00+07:00')
    expect(scheduled.ok).toBe(true)

    const dueTime = Date.parse('2099-12-05T10:02:00+07:00')
    const claimed = await pollDueMobileUploadJobs(db, env.scope, [env.serialA], dueTime)
    expect(claimed).toHaveLength(1)
    const job = claimed[0]!
    expect(job.jobKind).toBe('content_upload')
    expect(job.commentText).toContain('Beli produk aslinya di sini:')
    expect(job.commentText).toContain('https://s.shopee.co.id/aff-serum-glow')

    await checkpointMobileUploadJob(
      db,
      env.scope,
      {
        stageId: job.stageId,
        deviceSerial: env.serialA,
        fence: job.fence,
        claimToken: job.claimToken,
        phase: 'publishing',
      },
      dueTime + 2_000,
    )

    // Drive the Android UI through upload -> Share/Copy Link -> open permalink -> Comment -> type -> Send
    let screenIdx = 0
    const typedTexts: string[] = []
    const openedUrls: string[] = []
    const screens = [
      [{ ref: 'fb-create', text: 'Create post' }],
      [{ ref: 'fb-media', text: '01_video.mp4' }],
      [{ ref: 'fb-next', text: 'Berikutnya' }],
      [
        { ref: 'fb-cap', type: 'EditText', text: 'Apa yang Anda pikirkan' },
        { ref: 'fb-pub', type: 'Button', text: 'Posting' },
      ],
      [{ ref: 'fb-pub', type: 'Button', text: 'Posting' }],
      [
        { ref: 'fb-ok', text: 'Berhasil dibagikan' },
        { ref: 'fb-share', type: 'Button', text: 'Bagikan' },
      ],
      [{ ref: 'fb-copy', type: 'Button', text: 'Salin tautan' }],
      // After mobile_open_url(permalink): post screen with Comment button
      [{ ref: 'fb-comment-btn', type: 'Button', text: 'Komentar' }],
      // Comment sheet with input
      [{ ref: 'fb-comment-input', type: 'EditText', text: 'Tulis komentar...' }],
      // After typing comment -> Send button
      [{ ref: 'fb-comment-send', type: 'Button', text: 'Kirim' }],
    ]

    const invokeTool: MobileToolInvoker = vi.fn(async (_serial, toolName, args) => {
      if (toolName === 'mobile_list_apps') {
        return { content: [{ type: 'text' as const, text: JSON.stringify(['com.facebook.katana']) }] }
      }
      if (toolName === 'mobile_open_url') {
        openedUrls.push(String(args.url))
        return { content: [{ type: 'text' as const, text: 'opened' }] }
      }
      if (toolName === 'mobile_type_keys') {
        typedTexts.push(String(args.text))
        return { content: [{ type: 'text' as const, text: 'typed' }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        const payload = screens[Math.min(screenIdx, screens.length - 1)]!
        screenIdx += 1
        return { content: [{ type: 'text' as const, text: JSON.stringify(payload) }] }
      }
      return { content: [{ type: 'text' as const, text: 'ok' }] }
    })

    const driver = createDefaultMobileMcpUploadDriver(invokeTool, {
      stepDelayMs: 0,
      readDeviceClipboard: async () => 'https://www.facebook.com/reel/9988776655',
    })

    const driverResult = await driver(job, {
      jobId: job.stageId,
      queueId: job.queueId,
      deviceSerial: env.serialA,
      localDir: '/tmp/fb',
      remoteDir: '/sdcard/DCIM/LivouUpload/fb',
      items: [
        {
          index: 0,
          objectKey: 'contents/301-R/video.mp4',
          kind: 'video',
          fileName: '01_video.mp4',
          localPath: '/tmp/fb/01_video.mp4',
          remotePath: '/sdcard/DCIM/LivouUpload/fb/01_video.mp4',
          bytes: 1024,
          sha256: 'a'.repeat(64),
        },
      ],
      cleanup: async () => {},
    })

    expect(driverResult.outcome).toBe('published')
    if (driverResult.outcome === 'published') {
      expect(driverResult.publishedUrl).toBe('https://www.facebook.com/reel/9988776655')
      expect(driverResult.commentOutcome?.status).toBe('posted')
      expect(openedUrls).toContain('https://www.facebook.com/reel/9988776655')
      expect(typedTexts.some((t) => t.includes('https://s.shopee.co.id/aff-serum-glow'))).toBe(true)

      const completed = await completeMobileUploadJob(
        db,
        env.scope,
        {
          stageId: job.stageId,
          deviceSerial: env.serialA,
          fence: job.fence,
          claimToken: job.claimToken,
          outcome: 'published',
          publishedUrl: driverResult.publishedUrl,
          publishedAt: driverResult.publishedAt,
          commentOutcome: {
            status: 'posted',
            commentUrl: driverResult.commentOutcome?.commentUrl,
            commentedAt: driverResult.commentOutcome?.commentedAt,
          },
        },
        dueTime + 20_000,
      )
      expect(completed.status).toBe('completed')
      expect(completed.unggahanId).toBeTruthy()
    }

    const stages = await db
      .select()
      .from(autoScheduleStages)
      .where(eq(autoScheduleStages.queueId, queueId!))
    expect(stages.find((s) => s.kind === 'main')?.status).toBe('completed')
    expect(stages.find((s) => s.kind === 'comment')).toMatchObject({
      status: 'completed',
      method: 'auto',
      resultUrl: 'https://www.facebook.com/reel/9988776655',
    })

    const [queueRow] = await db
      .select()
      .from(autoScheduleQueue)
      .where(eq(autoScheduleQueue.id, queueId!))
    expect(queueRow?.status).toBe('completed')

    const uploadedList = await listUnggahans(db)
    expect(uploadedList[0]?.commentText).toContain('https://s.shopee.co.id/aff-serum-glow')
    expect(uploadedList[0]?.linkComment).toMatchObject({
      url: 'https://www.facebook.com/reel/9988776655',
      method: 'auto',
    })
  })

  it('preserves completed main post & Unggahan when bundled self-comment fails, then retries ONLY comment via standalone mobile_comment job', async () => {
    const db = await createTestDb()
    const env = await seedOpsi23Fixture(db)

    await db.insert(contents).values({
      id: 'c-fb-partial',
      workspaceId: env.workspaceId,
      contentCode: '302-R',
      jenis: 'reel',
      filename: 'contents/302-R/cover.jpg',
      videoFilename: 'contents/302-R/video.mp4',
      accountUsername: 'slotone',
    })
    await db.insert(contentProducts).values({
      id: 'cp-fb-partial',
      workspaceId: env.workspaceId,
      contentId: 'c-fb-partial',
      productId: 'prod-glow',
      position: 1,
      productName: 'Serum Glow 30ml',
      brand: 'Livou',
      shopeeLink: 'https://shopee.co.id/product/1/2',
      affiliateLink: 'https://s.shopee.co.id/aff-serum-glow',
    })
    await db.insert(autoSchedulePublications).values({
      id: 'pub-fb-partial',
      contentId: 'c-fb-partial',
      caption: 'Caption FB partial',
      commentText: 'Link beli:',
      commentBlocks: [{ kind: 'text', value: 'Link beli:' }, { kind: 'links' }],
      revision: 1,
    })

    const queueId = await ensureQueueRowForPlatform(db, 'c-fb-partial', 'facebook')
    expect((await dispatchQueueMain(db, queueId!, 1, '2099-12-05T10:00:00+07:00')).ok).toBe(true)

    const t1 = Date.parse('2099-12-05T10:01:00+07:00')
    const [mainJob] = await pollDueMobileUploadJobs(db, env.scope, [env.serialA], t1)
    expect(mainJob).toBeTruthy()

    const storedScreenshots: string[] = []
    await completeMobileUploadJob(
      db,
      env.scope,
      {
        stageId: mainJob!.stageId,
        deviceSerial: env.serialA,
        fence: mainJob!.fence,
        claimToken: mainJob!.claimToken,
        outcome: 'published',
        publishedUrl: 'https://www.facebook.com/reel/55443322',
        publishedAt: new Date(t1 + 10_000).toISOString(),
        commentOutcome: {
          status: 'failed',
          failureCode: 'comment_input_not_found',
          failureMessage: 'Kolom input komentar tidak ditemukan di HP',
          failureScreenshotBase64: SAMPLE_PNG_BASE64,
          failureScreenshotMimeType: 'image/png',
        },
      },
      t1 + 12_000,
      {
        storageReady: () => true,
        storeScreenshot: async (key) => {
          storedScreenshots.push(key)
        },
      },
    )

    // Main post & Unggahan MUST be recorded cleanly; ONLY comment stage is marked failed!
    const allUploads = await db.select().from(unggahans)
    expect(allUploads).toHaveLength(1)
    expect(allUploads[0]?.linkUpload).toBe('https://www.facebook.com/reel/55443322')
    expect(storedScreenshots).toHaveLength(1)

    const stagesAfterPartial = await db
      .select()
      .from(autoScheduleStages)
      .where(eq(autoScheduleStages.queueId, queueId!))
    expect(stagesAfterPartial.find((s) => s.kind === 'main')?.status).toBe('completed')
    const failedCommentStage = stagesAfterPartial.find((s) => s.kind === 'comment')
    expect(failedCommentStage).toMatchObject({
      status: 'failed',
      failureCode: 'comment_input_not_found',
    })
    expect(failedCommentStage?.submissionSnapshot?.lastFailureScreenshotKey).toBe(storedScreenshots[0])

    const attempts = await db
      .select()
      .from(publicationAttempts)
      .where(eq(publicationAttempts.queueId, queueId!))
    expect(attempts.some((a) => a.kind === 'comment' && a.failureCode === 'comment_input_not_found')).toBe(true)

    // Now schedule ONLY the failed comment stage standalone at 10:30 WIB -> verify timeline & cancel -> reschedule!
    const commentDispatch = await dispatchQueueComment(db, queueId!, 1, '2099-12-05T10:30:00+07:00')
    expect(commentDispatch.ok).toBe(true)

    const timeline = await getMobileScheduleTimeline(db)
    expect(timeline.upcoming.some((u) => u.jobKind === 'mobile_comment' && u.queueId === queueId)).toBe(true)

    // Cancel comment schedule cleanly, then re-schedule it
    expect((await cancelMobileScheduledStage(db, { queueId: queueId!, kind: 'comment' })).ok).toBe(true)
    expect((await dispatchQueueComment(db, queueId!, 1, '2099-12-05T10:30:00+07:00')).ok).toBe(true)

    // Runner polls at 10:31 WIB and claims a standalone `mobile_comment` job!
    const t2 = Date.parse('2099-12-05T10:31:00+07:00')
    const claimedComment = await pollDueMobileUploadJobs(db, env.scope, [env.serialA], t2)
    expect(claimedComment).toHaveLength(1)
    const commentJob = claimedComment[0]!
    expect(commentJob.jobKind).toBe('mobile_comment')
    expect(commentJob.targetPostUrl).toBe('https://www.facebook.com/reel/55443322')
    expect(commentJob.commentText).toContain('https://s.shopee.co.id/aff-serum-glow')

    // Run standalone mobile_comment through the actual Android driver
    let step = 0
    const commentScreens = [
      [{ ref: 'c-btn', type: 'Button', text: 'Comment' }],
      [{ ref: 'c-in', type: 'EditText', text: 'Write a comment' }],
      [{ ref: 'c-send', type: 'Button', text: 'Post' }],
    ]
    const standaloneDriver = createDefaultMobileMcpUploadDriver(
      async (_serial, tool) => {
        if (tool === 'mobile_list_apps') {
          return { content: [{ type: 'text', text: JSON.stringify(['com.facebook.katana']) }] }
        }
        if (tool === 'mobile_list_elements_on_screen') {
          const payload = commentScreens[Math.min(step, commentScreens.length - 1)]!
          step += 1
          return { content: [{ type: 'text', text: JSON.stringify(payload) }] }
        }
        return { content: [{ type: 'text', text: 'ok' }] }
      },
      { stepDelayMs: 0 },
    )
    const standaloneRes = await standaloneDriver(commentJob, {
      jobId: commentJob.stageId,
      queueId: commentJob.queueId,
      deviceSerial: env.serialA,
      localDir: '',
      remoteDir: '',
      items: [],
      cleanup: async () => {},
    })
    expect(standaloneRes.outcome).toBe('published')

    // Complete the standalone comment job -> row transitions to completed & Unggahan.commentText is filled!
    if (standaloneRes.outcome === 'published') {
      const done = await completeMobileUploadJob(
        db,
        env.scope,
        {
          stageId: commentJob.stageId,
          deviceSerial: env.serialA,
          fence: commentJob.fence,
          claimToken: commentJob.claimToken,
          outcome: 'published',
          publishedUrl: standaloneRes.publishedUrl,
          publishedAt: standaloneRes.publishedAt,
        },
        t2 + 8_000,
      )
      expect(done.status).toBe('completed')
    }

    const [updatedQueue] = await db
      .select()
      .from(autoScheduleQueue)
      .where(eq(autoScheduleQueue.id, queueId!))
    expect(updatedQueue?.status).toBe('completed')

    const [updatedUpload] = await db
      .select()
      .from(unggahans)
      .where(eq(unggahans.id, allUploads[0]!.id))
    expect(updatedUpload?.commentText).toContain('https://s.shopee.co.id/aff-serum-glow')

    const execLogs = await db
      .select()
      .from(mobileDeviceExecutionLogs)
      .where(and(eq(mobileDeviceExecutionLogs.contentId, 'c-fb-partial'), eq(mobileDeviceExecutionLogs.jobKind, 'mobile_comment')))
    expect(execLogs.some((l) => l.outcome === 'failed')).toBe(true)
    expect(execLogs.some((l) => l.outcome === 'comment_posted')).toBe(true)
  })

  it('resolves an unknown comment stage without overwriting the completed main stage', async () => {
    const db = await createTestDb()
    const env = await seedOpsi23Fixture(db)

    await db.insert(contents).values({
      id: 'c-fb-unk',
      workspaceId: env.workspaceId,
      contentCode: '303-R',
      jenis: 'reel',
      filename: 'contents/303-R/cover.jpg',
      videoFilename: 'contents/303-R/video.mp4',
      accountUsername: 'slotone',
    })
    await db.insert(contentProducts).values({
      id: 'cp-fb-unk',
      workspaceId: env.workspaceId,
      contentId: 'c-fb-unk',
      productId: 'prod-glow',
      position: 1,
      productName: 'Serum Glow 30ml',
      brand: 'Livou',
      shopeeLink: 'https://shopee.co.id/product/1/2',
      affiliateLink: 'https://s.shopee.co.id/aff-serum-glow',
    })
    await db.insert(autoSchedulePublications).values({
      id: 'pub-fb-unk',
      contentId: 'c-fb-unk',
      caption: 'Caption FB unknown comment',
      commentText: 'Cek keranjang:',
      commentBlocks: [{ kind: 'text', value: 'Cek keranjang:' }, { kind: 'links' }],
      revision: 1,
    })

    const queueId = await ensureQueueRowForPlatform(db, 'c-fb-unk', 'facebook')
    expect((await dispatchQueueMain(db, queueId!, 1, '2099-12-05T10:00:00+07:00')).ok).toBe(true)
    const t0 = Date.parse('2099-12-05T10:01:00+07:00')
    const [job] = await pollDueMobileUploadJobs(db, env.scope, [env.serialA], t0)
    await completeMobileUploadJob(
      db,
      env.scope,
      {
        stageId: job!.stageId,
        deviceSerial: env.serialA,
        fence: job!.fence,
        claimToken: job!.claimToken,
        outcome: 'published',
        publishedUrl: 'https://www.facebook.com/reel/777888999',
        commentOutcome: {
          status: 'uncertain',
          failureCode: 'comment_outcome_uncertain',
          failureMessage: 'Tombol kirim komentar sudah disentuh',
        },
      },
      t0 + 5_000,
    )

    const resolved = await resolveUnknownMobileJob(db, {
      targetKind: 'stage',
      id: queueId!,
      stageKind: 'comment',
      resolution: 'published',
      publishedUrl: 'https://www.facebook.com/reel/777888999',
    })
    expect(resolved.ok).toBe(true)
    if (resolved.ok) expect(resolved.status).toBe('completed')

    const stages = await db
      .select()
      .from(autoScheduleStages)
      .where(eq(autoScheduleStages.queueId, queueId!))
    expect(stages.find((s) => s.kind === 'main')?.status).toBe('completed')
    expect(stages.find((s) => s.kind === 'comment')?.status).toBe('completed')
  })

  it('posts Instagram bundled self-comment and surfaces linkComment + commentText in /uploaded', async () => {
    const db = await createTestDb()
    const env = await seedOpsi23Fixture(db)

    await db.insert(contents).values({
      id: 'c-ig-1',
      workspaceId: env.workspaceId,
      contentCode: '304-R',
      jenis: 'reel',
      filename: 'contents/304-R/cover.jpg',
      videoFilename: 'contents/304-R/video.mp4',
      accountUsername: 'slotone',
    })
    await db.insert(contentProducts).values({
      id: 'cp-ig-1',
      workspaceId: env.workspaceId,
      contentId: 'c-ig-1',
      productId: 'prod-glow',
      position: 1,
      productName: 'Serum Glow 30ml',
      brand: 'Livou',
      shopeeLink: 'https://shopee.co.id/product/1/2',
      affiliateLink: 'https://s.shopee.co.id/aff-serum-glow',
    })
    await db.insert(autoSchedulePublications).values({
      id: 'pub-ig-1',
      contentId: 'c-ig-1',
      caption: 'Reels IG promo!',
      commentText: 'Link Shopee di bawah:',
      commentBlocks: [{ kind: 'text', value: 'Link Shopee di bawah:' }, { kind: 'links' }],
      revision: 1,
    })

    const queueId = await ensureQueueRowForPlatform(db, 'c-ig-1', 'instagram')
    expect((await dispatchQueueMain(db, queueId!, 1, '2099-12-05T10:00:00+07:00')).ok).toBe(true)
    const t0 = Date.parse('2099-12-05T10:02:00+07:00')
    const [job] = await pollDueMobileUploadJobs(db, env.scope, [env.serialA], t0)
    expect(job?.commentText).toContain('https://s.shopee.co.id/aff-serum-glow')

    await completeMobileUploadJob(
      db,
      env.scope,
      {
        stageId: job!.stageId,
        deviceSerial: env.serialA,
        fence: job!.fence,
        claimToken: job!.claimToken,
        outcome: 'published',
        publishedUrl: 'https://www.instagram.com/reel/IG12345/',
        commentOutcome: {
          status: 'posted',
          commentUrl: 'https://www.instagram.com/reel/IG12345/',
          commentedAt: new Date(t0 + 15_000).toISOString(),
        },
      },
      t0 + 16_000,
    )

    const uploadedList = await listUnggahans(db)
    expect(uploadedList[0]?.platform).toBe('instagram')
    expect(uploadedList[0]?.commentText).toContain('https://s.shopee.co.id/aff-serum-glow')
    expect(uploadedList[0]?.linkComment).toMatchObject({
      url: 'https://www.instagram.com/reel/IG12345/',
      method: 'auto',
    })
  })

  it('classifies post-send tap failure in mobile_comment driver as uncertain without losing screenshot', async () => {
    let step = 0
    const screens = [
      [{ ref: 'c-btn', type: 'Button', text: 'Comment' }],
      [{ ref: 'c-in', type: 'EditText', text: 'Add a comment' }],
      [{ ref: 'c-send', type: 'Button', text: 'Post' }],
    ]
    const driver = createDefaultMobileMcpUploadDriver(
      async (_serial, tool, args) => {
        if (tool === 'mobile_list_apps') {
          return { content: [{ type: 'text', text: JSON.stringify(['com.instagram.android']) }] }
        }
        if (tool === 'mobile_list_elements_on_screen') {
          const payload = screens[Math.min(step, screens.length - 1)]!
          step += 1
          return { content: [{ type: 'text', text: JSON.stringify(payload) }] }
        }
        if (tool === 'mobile_click_on_screen_at_coordinates' && args.ref === 'c-send') {
          throw new Error('ADB dropped right after send tap')
        }
        if (tool === 'mobile_take_screenshot') {
          return { content: [{ type: 'image', data: SAMPLE_PNG_BASE64, mimeType: 'image/png' }] }
        }
        return { content: [{ type: 'text', text: 'ok' }] }
      },
      { stepDelayMs: 0 },
    )

    const commentJob: ClaimedMobileUploadJob = {
      jobKind: 'mobile_comment',
      stageId: 'st-comment-1',
      queueId: 'q-comment-1',
      targetPostUrl: 'https://www.instagram.com/reel/ABC123/',
      contentId: 'c-1',
      contentCode: '305-R',
      workspaceId: 'ws-1',
      deviceId: 'dev-1',
      deviceName: 'HP Kantor A',
      deviceSerial: 'SER-1',
      slotNumber: 1,
      accountId: 'acc-1',
      expectedUsername: 'slotone',
      platform: 'instagram',
      caption: '',
      commentText: 'Link beli: https://s.shopee.co.id/aff-serum-glow',
      productNames: [],
      scheduledAt: '2099-12-05T10:30:00+07:00',
      claimToken: 'c'.repeat(43),
      fence: 1,
      leaseExpiresAt: '2099-12-05T10:33:00+07:00',
    }

    const res = await driver(commentJob, {
      jobId: 'st-comment-1',
      queueId: 'q-comment-1',
      deviceSerial: 'SER-1',
      localDir: '',
      remoteDir: '',
      items: [],
      cleanup: async () => {},
    })

    expect(res.outcome).toBe('uncertain')
    if (res.outcome !== 'published') {
      expect(res.failureCode).toBe('comment_outcome_uncertain')
      expect(res.failureScreenshot?.mimeType).toBe('image/png')
    }
  })
})
