import { describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import {
  accounts,
  autoSchedulePublications,
  autoScheduleQueue,
  autoScheduleStages,
  contentProducts,
  contentSlides,
  contents,
  iamApplications,
  iamOrganizations,
  productAffiliateLinks,
  products,
  tiktokCartJobs,
  unggahans,
  workspaceBridges,
  workspaceDeviceAccountSlots,
  workspaceDevices,
  workspaces,
} from '@/db/schema'
import {
  createDefaultMobileMcpUploadDriver,
  diagnosePlatformScreenElements,
  parseScreenElements,
  type MobileToolInvoker,
} from '@/connector/core/mobile-platform-uploader'
import type { ClaimedMobileUploadJob } from '@/connector/protocol/mobile-upload-jobs'
import { setIdentityCrossPostPrefs } from '@/lib/account-crosspost-prefs'
import {
  commitWeeklyBatchPlan,
  getMobileWeeklyPlannerData,
  previewWeeklyBatchPlan,
  simulateWeeklyBatchPlan,
} from '@/lib/mobile-weekly-planner'
import { AUTO_SCHEDULE_WEEKLY_PLANNER_API } from '@/lib/api-paths'
import { scheduleAllPlatformsForContent } from '@/lib/publication-schedule-all'
import { assignPlatformAccountToDevice } from '@/lib/workspaces/device-account-slots'

async function seedPlannerFixture(db: Awaited<ReturnType<typeof createTestDb>>) {
  const workspaceId = nanoid()
  const bridgeId = nanoid()
  const device1Id = nanoid()
  const device2Id = nanoid()
  const productId = nanoid()
  const affiliateAccId = nanoid()
  const nowIso = '2099-12-05T02:00:00.000Z' // 09:00 WIB

  await db.insert(iamOrganizations).values({ id: 'org-wp', name: 'Livou Org' })
  await db.insert(iamApplications).values({ id: 'app-wp', name: 'Livou App' })
  await db.insert(workspaces).values({
    id: workspaceId,
    organizationId: 'org-wp',
    applicationId: 'app-wp',
    name: 'Livou Office',
    active: true,
  })
  await db.insert(workspaceBridges).values({
    id: bridgeId,
    workspaceId,
    name: 'PC Kantor',
    hostId: 'host-wp',
    credentialHash: 'a'.repeat(64),
    lastSeenAt: nowIso,
  })
  await db.insert(workspaceDevices).values([
    {
      id: device1Id,
      workspaceId,
      bridgeId,
      name: 'HP Kantor 1',
      serial: 'ANDROID-HP-1',
      state: 'device',
      lastSeenAt: nowIso,
      batteryPercent: 85,
      freeStorageMb: 4096,
      screenLocked: false,
    },
    {
      id: device2Id,
      workspaceId,
      bridgeId,
      name: 'HP Kantor 2',
      serial: 'ANDROID-HP-2',
      state: 'device',
      lastSeenAt: nowIso,
      batteryPercent: 72,
      freeStorageMb: 8192,
      screenLocked: false,
    },
  ])

  await db.insert(workspaceDeviceAccountSlots).values([
    {
      workspaceId,
      deviceId: device1Id,
      slotNumber: 1,
      identityUsername: 'akun_alpha',
    },
    {
      workspaceId,
      deviceId: device1Id,
      slotNumber: 2,
      identityUsername: 'akun_beta',
    },
    {
      workspaceId,
      deviceId: device2Id,
      slotNumber: 1,
      identityUsername: 'akun_gamma',
    },
  ])

  await db.insert(products).values({
    id: productId,
    brand: 'Livou',
    name: 'Serum Cica',
    shopeeLink: 'https://shopee.co.id/serum-cica',
    picName: 'Admin',
    photoFilename: 'serum.jpg',
  })

  await db.insert(accounts).values([
    { id: affiliateAccId, platform: 'shopee', username: 'aff_owner' },
    { id: 'acc-alpha-tt', platform: 'tiktok', username: '@akun_alpha' },
    { id: 'acc-alpha-ig', platform: 'instagram', username: '@akun_alpha' },
    { id: 'acc-beta-tt', platform: 'tiktok', username: '@akun_beta' },
    { id: 'acc-gamma-tt', platform: 'tiktok', username: '@akun_gamma' },
  ])

  await db.insert(productAffiliateLinks).values({
    id: nanoid(),
    productId,
    platform: 'shopee',
    affiliateAccountId: affiliateAccId,
    link: 'https://s.shopee.co.id/aff-cica',
  })

  const createReadyContent = async (code: string, accountUsername: string, caption = 'Caption siap upload') => {
    const id = nanoid()
    await db.insert(contents).values({
      id,
      contentCode: code,
      filename: `${code}.jpg`,
      videoFilename: `${code}.mp4`,
      jenis: 'reel',
      accountUsername,
    })
    await db.insert(contentProducts).values({
      id: nanoid(),
      contentId: id,
      productId,
      productName: 'Serum Cica',
      brand: 'Livou',
      shopeeLink: 'https://shopee.co.id/serum-cica',
      affiliateLink: 'https://s.shopee.co.id/aff-cica',
      position: 1,
    })
    await db.insert(autoSchedulePublications).values({
      id: nanoid(),
      contentId: id,
      caption,
      commentText: 'Cek link di komentar',
    })
    return id
  }

  return {
    workspaceId,
    device1Id,
    device2Id,
    productId,
    nowMs: Date.parse(nowIso),
    createReadyContent,
  }
}

describe('Item 1: real @mobilenext/mobile-mcp@1.0.17 output & selector calibration', () => {
  it('parses prefixed JSON ("Found these elements on screen: [...]") and compact text formats with disabled filtering', () => {
    const prefixedJson =
      'Found these elements on screen: ' +
      JSON.stringify([
        {
          ref: '@e1',
          type: 'android.widget.TextView',
          text: '@akun_slot2',
          identifier: 'com.ss.android.ugc.trill:id/title',
          coordinates: { x: 100, y: 120, width: 300, height: 60 },
        },
        {
          ref: '@e2',
          type: 'android.widget.Button',
          text: 'Posting',
          enabled: false,
          coordinates: { x: 700, y: 2000, width: 240, height: 100 },
        },
      ])

    const fromPrefixed = parseScreenElements(prefixedJson)
    expect(fromPrefixed).toHaveLength(2)
    expect(fromPrefixed[0]).toMatchObject({
      ref: '@e1',
      text: '@akun_slot2',
      identifier: 'com.ss.android.ugc.trill:id/title',
      x: 250,
      y: 150,
      width: 300,
      height: 60,
    })
    expect(fromPrefixed[1]?.disabled).toBe(true)

    const diagPrefixed = diagnosePlatformScreenElements(prefixedJson, 'tiktok')
    expect(diagPrefixed.elementCount).toBe(2)
    expect(diagPrefixed.matchedRoles.accountSwitcher).toBe(true)
    expect(diagPrefixed.matchedRoles.publish).toBe(false) // disabled button ignored!

    const compactText = [
      'One element per line: @ref Type text= label= name= value= id= at=x,y size=WxH [focused] [selected] [checked] [disabled]',
      '@e1 EditText text="Tulis keterangan..." id="com.ss.android.ugc.trill:id/desc" at=40,400 size=1000x300 focused',
      '@e2 Button text="Posting" label="Terbitkan video" at=780,2100 size=240x96',
      '@e3 TextView text="Tambah keranjang kuning" at=40,1200 size=600x80',
    ].join('\n')

    const fromCompact = parseScreenElements(compactText)
    expect(fromCompact).toHaveLength(3)
    expect(fromCompact[0]).toMatchObject({
      ref: '@e1',
      type: 'EditText',
      text: 'Tulis keterangan...',
      identifier: 'com.ss.android.ugc.trill:id/desc',
      x: 540,
      y: 550,
      width: 1000,
      height: 300,
    })
    const diagCompact = diagnosePlatformScreenElements(compactText, 'tiktok')
    expect(diagCompact.matchedRoles.caption).toBe(true)
    expect(diagCompact.matchedRoles.publish).toBe(true)
    expect(diagCompact.matchedRoles.cartAddLink).toBe(true)
  })

  it('calls mobile_clipboard with {} (not { action: "get" }) and handles prefixed JSON responses end-to-end', async () => {
    let screenStep = 0
    const clipboardCalls: Array<Record<string, unknown>> = []
    const invokeTool: MobileToolInvoker = vi.fn(async (_serial, toolName, args) => {
      if (toolName === 'mobile_list_apps') {
        return {
          content: [{ type: 'text' as const, text: 'Found these apps on device: TikTok (com.ss.android.ugc.trill)' }],
        }
      }
      if (toolName === 'mobile_clipboard') {
        clipboardCalls.push(args)
        if ('text' in args) {
          return { content: [{ type: 'text' as const, text: 'Clipboard updated' }] }
        }
        return {
          content: [{ type: 'text' as const, text: 'https://www.tiktok.com/@akun_alpha/video/74411223344' }],
        }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        screenStep += 1
        if (screenStep === 1) {
          return {
            content: [
              {
                type: 'text' as const,
                text: 'One element per line: @ref Type\n@e1 Button text="Buat" at=480,2180 size=120x100',
              },
            ],
          }
        }
        if (screenStep === 2) {
          return {
            content: [
              {
                type: 'text' as const,
                text:
                  'Found these elements on screen: ' +
                  JSON.stringify([
                    { ref: '@e2', type: 'ImageView', label: '01_item.mp4', coordinates: { x: 20, y: 300, width: 300, height: 300 } },
                  ]),
              },
            ],
          }
        }
        if (screenStep === 3) {
          return {
            content: [
              {
                type: 'text' as const,
                text:
                  'Found these elements on screen: ' +
                  JSON.stringify([
                    { ref: '@e3', type: 'EditText', identifier: 'com.ss.android.ugc.trill:id/desc', coordinates: { x: 40, y: 400, width: 900, height: 200 } },
                    { ref: '@e4', type: 'Button', text: 'Posting', coordinates: { x: 760, y: 2100, width: 240, height: 96 } },
                  ]),
              },
            ],
          }
        }
        if (screenStep === 4) {
          return {
            content: [
              {
                type: 'text' as const,
                text: 'One element per line: @ref Type\n@e5 Button text="Posting" at=760,2100 size=240x96',
              },
            ],
          }
        }
        return {
          content: [
            {
              type: 'text' as const,
              text: 'One element per line: @ref Type\n@e6 TextView text="Berhasil dibagikan" at=100,200 size=500x60\n@e7 Button text="Salin tautan" at=400,1900 size=260x80',
            },
          ],
        }
      }
      return { content: [{ type: 'text' as const, text: 'OK' }] }
    })

    const driver = createDefaultMobileMcpUploadDriver(invokeTool, { stepDelayMs: 0, stepJitterMs: 0 })
    const job: ClaimedMobileUploadJob = {
      jobKind: 'content_upload',
      stageId: 'st-1',
      queueId: 'q-1',
      contentId: 'c-1',
      contentCode: '001-R',
      workspaceId: 'ws-1',
      accountId: 'acc-alpha-tt',
      platform: 'tiktok',
      expectedUsername: 'akun_alpha',
      deviceId: 'dev-1',
      deviceSerial: 'ANDROID-HP-1',
      deviceName: 'HP Kantor 1',
      slotNumber: 1,
      caption: 'Organic video #fyp',
      productNames: [],
      scheduledAt: '2026-12-05T09:00:00+07:00',
      fence: 1,
      claimToken: 'a'.repeat(43),
      leaseExpiresAt: '2026-12-05T09:05:00+07:00',
    }

    const result = await driver(job, {
      jobId: 'st-1',
      queueId: 'q-1',
      deviceSerial: 'ANDROID-HP-1',
      localDir: '/tmp/st-1',
      remoteDir: '/sdcard/DCIM/LivouUpload/st-1',
      items: [
        {
          index: 0,
          objectKey: 'contents/001-R/video.mp4',
          kind: 'video',
          fileName: '01_item.mp4',
          localPath: '/tmp/st-1/01_item.mp4',
          remotePath: '/sdcard/DCIM/LivouUpload/st-1/01_item.mp4',
          bytes: 1234,
          sha256: 'c'.repeat(64),
        },
      ],
      cleanup: async () => {},
    })

    expect(result).toMatchObject({
      outcome: 'published',
      publishedUrl: 'https://www.tiktok.com/@akun_alpha/video/74411223344',
    })
    // First call sets caption `{ text }`, second call reads clipboard `{}` (never `{ action: 'get' }`).
    expect(clipboardCalls).toEqual([{ text: 'Organic video #fyp' }, {}])
  })
})

describe('Item 4: Multi-HP weekly visual grid and batch content planner', () => {
  it('simulates parallel multi-HP placement, Slot 1/2 1-hour exclusivity, daily caps, and cart-job avoidance', async () => {
    expect(AUTO_SCHEDULE_WEEKLY_PLANNER_API).toBe('/api/auto-schedule/weekly-planner')

    const db = await createTestDb()
    const fixture = await seedPlannerFixture(db)

    const cAlpha1 = await fixture.createReadyContent('101-R', '@akun_alpha')
    const cAlpha2 = await fixture.createReadyContent('102-R', '@akun_alpha')
    const cBeta1 = await fixture.createReadyContent('103-R', '@akun_beta')
    const cGamma1 = await fixture.createReadyContent('104-R', '@akun_gamma')
    const cNotReady = await fixture.createReadyContent('105-R', '@akun_alpha', '')

    // Seed an existing delayed TikTok cart job at 10:00 WIB on HP Kantor 1 for akun_beta
    // so the simulator must skip 10:00 WIB on HP Kantor 1 for akun_alpha!
    const existingUploadId = nanoid()
    await db.insert(unggahans).values({
      id: existingUploadId,
      contentId: cNotReady,
      platform: 'tiktok',
      socialAccountId: 'acc-beta-tt',
      linkUpload: 'https://www.tiktok.com/@akun_beta/video/1',
      uploadedAt: '2099-12-01T10:00',
    })
    await db.insert(tiktokCartJobs).values({
      id: nanoid(),
      workspaceId: fixture.workspaceId,
      unggahanId: existingUploadId,
      contentId: cNotReady,
      accountId: 'acc-beta-tt',
      deviceId: fixture.device1Id,
      scheduledAt: '2099-12-05T10:00:00+07:00',
      status: 'scheduled',
    })

    const data = await getMobileWeeklyPlannerData(db, {
      startDate: '2099-12-05',
      now: fixture.nowMs, // 09:00 WIB -> earliest schedulable hour on 2099-12-05 is 10:00 WIB
    })

    expect(data.days).toHaveLength(7)
    expect(data.devices).toHaveLength(2)
    expect(data.devices[0]).toMatchObject({
      name: 'HP Kantor 1',
      slot1Username: 'akun_alpha',
      slot2Username: 'akun_beta',
      live: true,
    })
    // The seeded 10:00 WIB TikTok cart job appears in the visual grid blocks!
    expect(data.blocks).toHaveLength(1)
    expect(data.blocks[0]).toMatchObject({
      deviceId: fixture.device1Id,
      date: '2099-12-05',
      hour: 10,
      accountUsername: 'akun_beta',
      slotNumber: 2,
    })

    const notReadyCandidate = data.candidates.find((c) => c.contentId === cNotReady)
    expect(notReadyCandidate?.ready).toBe(false)
    expect(notReadyCandidate?.notReadyReason).toContain('Caption')

    // Pure simulation with maxBlocksPerAccountPerDay = 1:
    // - HP 1 at 10:00 is taken by akun_beta cart job -> cAlpha1 goes to HP 1 11:00 WIB (2099-12-05)
    // - cAlpha2 hits daily cap (1/day for akun_alpha) -> rolls to next day 2099-12-06 08:00 WIB!
    // - cBeta1 already has 1 block on 2099-12-05 (the 10:00 cart job) -> rolls to 2099-12-06 09:00 WIB (1-hour exclusive after cAlpha2's 08:00)!
    // - cGamma1 is on HP 2 (parallel!) -> gets 2099-12-05 10:00 WIB immediately!
    const committed = await commitWeeklyBatchPlan(db, {
      contentIds: [cAlpha1, cAlpha2, cBeta1, cGamma1, cNotReady],
      startDate: '2099-12-05',
      startHour: 8,
      endHour: 22,
      maxBlocksPerAccountPerDay: 1,
      now: fixture.nowMs,
    })

    expect(committed.failed).toHaveLength(0)
    expect(committed.skipped).toHaveLength(1)
    expect(committed.skipped[0]?.contentId).toBe(cNotReady)
    expect(committed.scheduled).toHaveLength(4)

    const byId = new Map(committed.scheduled.map((s) => [s.contentId, s]))
    expect(byId.get(cAlpha1)?.blockStartAt).toBe(new Date('2099-12-05T11:00:00+07:00').toISOString())
    expect(byId.get(cAlpha1)?.platformCount).toBe(2) // tiktok + instagram
    expect(byId.get(cAlpha2)?.blockStartAt).toBe(new Date('2099-12-06T08:00:00+07:00').toISOString())
    expect(byId.get(cBeta1)?.blockStartAt).toBe(new Date('2099-12-06T09:00:00+07:00').toISOString())
    expect(byId.get(cGamma1)?.blockStartAt).toBe(new Date('2099-12-05T10:00:00+07:00').toISOString())

    // Reloading planner reflects all newly scheduled blocks cleanly in the 7-day grid.
    const after = await getMobileWeeklyPlannerData(db, {
      startDate: '2099-12-05',
      now: fixture.nowMs,
    })
    // 1 existing cart block + 4 newly committed blocks = 5 hour blocks across the week
    expect(after.blocks).toHaveLength(5)
    // Pure simulation helper returns deterministic empty skip when all selected items fit
    const dry = simulateWeeklyBatchPlan({
      candidates: data.candidates,
      selectedContentIds: [cGamma1],
      existingBusyEntriesByDevice: {},
      startDate: '2099-12-07',
      now: fixture.nowMs,
    })
    expect(dry.planned).toHaveLength(1)
    expect(dry.planned[0]?.hour).toBe(8)
  })

  it('excludes Facebook in Weekly Planner when IG->FB cross-post is enabled and respects per-platform devices & unbound platforms', async () => {
    const db = await createTestDb()
    const fixture = await seedPlannerFixture(db)

    // Add Facebook under @akun_alpha and enable IG -> FB auto cross-post.
    await db.insert(accounts).values({
      id: 'acc-alpha-fb',
      platform: 'facebook',
      username: '@akun_alpha',
    })
    await setIdentityCrossPostPrefs(db, {
      identity: 'akun_alpha',
      instagramToFacebook: true,
      instagramToThreads: false,
    })

    const cFresh = await fixture.createReadyContent('201-R', '@akun_alpha')
    const cFbOnlyRemaining = await fixture.createReadyContent('202-R', '@akun_alpha')
    // Mark TikTok + Instagram already published on cFbOnlyRemaining so only Facebook remains.
    await db.insert(unggahans).values([
      {
        id: nanoid(),
        contentId: cFbOnlyRemaining,
        platform: 'tiktok',
        socialAccountId: 'acc-alpha-tt',
        linkUpload: 'https://www.tiktok.com/@akun_alpha/video/202',
        uploadedAt: '2099-12-04T10:00',
      },
      {
        id: nanoid(),
        contentId: cFbOnlyRemaining,
        platform: 'instagram',
        socialAccountId: 'acc-alpha-ig',
        linkUpload: 'https://www.instagram.com/reel/202/',
        uploadedAt: '2099-12-04T10:15',
      },
    ])

    // Multi-device + unbound platform identity: tiktok on HP 1, shopee on HP 2, instagram UNBOUND!
    await db.insert(accounts).values([
      { id: 'acc-split-tt', workspaceId: fixture.workspaceId, platform: 'tiktok', username: '@akun_split' },
      { id: 'acc-split-sh', workspaceId: fixture.workspaceId, platform: 'shopee', username: '@akun_split' },
      { id: 'acc-split-ig', workspaceId: fixture.workspaceId, platform: 'instagram', username: '@akun_split' },
    ])
    await assignPlatformAccountToDevice(db, fixture.workspaceId, {
      deviceId: fixture.device1Id,
      accountId: 'acc-split-tt',
      slotNumber: 1,
    })
    await assignPlatformAccountToDevice(db, fixture.workspaceId, {
      deviceId: fixture.device2Id,
      accountId: 'acc-split-sh',
      slotNumber: 1,
    })
    const cSplit = await fixture.createReadyContent('203-R', '@akun_split')

    // Occupy 10:00 WIB on HP 2 (while HP 1 is free at 10:00 WIB) via a scheduled TikTok cart job for @akun_gamma.
    const gammaUploadId = nanoid()
    const cGammaRef = await fixture.createReadyContent('204-R', '@akun_gamma')
    await db.insert(unggahans).values({
      id: gammaUploadId,
      contentId: cGammaRef,
      platform: 'tiktok',
      socialAccountId: 'acc-gamma-tt',
      linkUpload: 'https://www.tiktok.com/@akun_gamma/video/204',
      uploadedAt: '2099-12-01T10:00',
    })
    await db.insert(tiktokCartJobs).values({
      id: nanoid(),
      workspaceId: fixture.workspaceId,
      unggahanId: gammaUploadId,
      contentId: cGammaRef,
      accountId: 'acc-gamma-tt',
      deviceId: fixture.device2Id,
      scheduledAt: '2099-12-05T10:00:00+07:00',
      status: 'scheduled',
    })

    const planner = await getMobileWeeklyPlannerData(db, {
      startDate: '2099-12-05',
      now: fixture.nowMs,
    })

    // 1. IG -> FB cross-post: fresh content drops facebook; FB-only remaining content disappears from candidates!
    const freshCand = planner.candidates.find((c) => c.contentId === cFresh)
    expect(freshCand?.ready).toBe(true)
    expect(freshCand?.pendingPlatforms).toEqual(['tiktok', 'instagram'])
    expect(planner.candidates.find((c) => c.contentId === cFbOnlyRemaining)).toBeUndefined()

    // 2. Multi-device + unbound platform: unbound instagram is skipped, tiktok/shopee carry per-platform device IDs.
    const splitCand = planner.candidates.find((c) => c.contentId === cSplit)
    expect(splitCand?.ready).toBe(true)
    expect(splitCand?.pendingPlatforms).toEqual(['tiktok', 'shopee'])
    expect(splitCand?.platformDeviceIds).toEqual({
      tiktok: fixture.device1Id,
      shopee: fixture.device2Id,
    })
    expect(splitCand?.skippedBrokenPlatforms).toEqual([
      expect.objectContaining({
        platform: 'instagram',
        reason: expect.stringMatching(/belum terpasang ke slot HP/i),
      }),
    ])

    // 3. Preview & commit place cSplit first while HP 1 is free at 10:00 WIB -> must still skip 10:00 WIB
    //    because HP 2 is occupied by @akun_gamma, then cFresh fills 10:00 WIB on HP 1 with 2 platforms (IG->FB skipped)!
    const preview = await previewWeeklyBatchPlan(db, {
      contentIds: [cSplit, cFresh],
      startDate: '2099-12-05',
      startHour: 8,
      endHour: 22,
      maxBlocksPerAccountPerDay: 2,
      now: fixture.nowMs,
    })
    expect(preview.skipped).toHaveLength(0)
    const freshPlan = preview.planned.find((p) => p.contentId === cFresh)
    const splitPlan = preview.planned.find((p) => p.contentId === cSplit)
    expect(freshPlan?.platforms.map((p) => p.platform)).toEqual(['tiktok', 'instagram'])
    expect(freshPlan?.hour).toBe(10)
    expect(splitPlan?.hour).toBe(11)

    const committed = await commitWeeklyBatchPlan(db, {
      contentIds: [cSplit, cFresh],
      startDate: '2099-12-05',
      startHour: 8,
      endHour: 22,
      maxBlocksPerAccountPerDay: 2,
      now: fixture.nowMs,
    })
    expect(committed.failed).toHaveLength(0)
    expect(committed.scheduled).toHaveLength(2)
    expect(committed.scheduled.find((s) => s.contentId === cFresh)?.platformCount).toBe(2)
    expect(committed.scheduled.find((s) => s.contentId === cSplit)).toMatchObject({
      blockStartAt: new Date('2099-12-05T11:00:00+07:00').toISOString(),
      platformCount: 2,
    })
  })

  it('refuses carousels for phones in the planner and at dispatch', async () => {
    const db = await createTestDb()
    const fixture = await seedPlannerFixture(db)
    const contentId = await fixture.createReadyContent('402-C', '@akun_gamma')
    await db.update(contents).set({ jenis: 'carousel' }).where(eq(contents.id, contentId))
    await db.insert(contentSlides).values({
      id: 'slide-402',
      contentId,
      filename: 'contents/402-C/402-C_02_x.jpg',
      position: 2,
    })

    const planner = await getMobileWeeklyPlannerData(db, { startDate: '2099-12-05', now: fixture.nowMs })
    expect(planner.candidates.find((c) => c.contentId === contentId)).toMatchObject({
      ready: false,
      notReadyReason: expect.stringContaining('Carousel'),
    })
    const direct = await scheduleAllPlatformsForContent(
      db,
      { contentId, startScheduledAt: '2099-12-05T10:00:00+07:00' },
      fixture.nowMs,
    )
    expect(direct).toMatchObject({ ok: false, error: expect.stringContaining('Carousel') })
  })

  it('schedules a ready Content whose shared draft was never opened in the Workspace', async () => {
    const db = await createTestDb()
    const fixture = await seedPlannerFixture(db)
    const contentId = await fixture.createReadyContent('401-R', '@akun_gamma')
    await db.delete(autoSchedulePublications).where(eq(autoSchedulePublications.contentId, contentId))

    const input = { contentIds: [contentId], startDate: '2099-12-05', now: fixture.nowMs }
    expect((await previewWeeklyBatchPlan(db, input)).planned).toHaveLength(1)
    const committed = await commitWeeklyBatchPlan(db, input)

    expect(committed.failed).toEqual([])
    expect(committed.scheduled).toHaveLength(1)
    const [draft] = await db
      .select()
      .from(autoSchedulePublications)
      .where(eq(autoSchedulePublications.contentId, contentId))
    expect(draft?.caption).toContain('Serum Cica')
  })

  it('excludes completed stages outside the requested 7-day window from blocks while preserving active future collisions', async () => {
    const db = await createTestDb()
    const fixture = await seedPlannerFixture(db)

    const cPastCompleted = await fixture.createReadyContent('301-R', '@akun_alpha')
    const cInWindowCompleted = await fixture.createReadyContent('302-R', '@akun_alpha')
    const cFutureActive = await fixture.createReadyContent('303-R', '@akun_alpha')
    const cBatchCandidate = await fixture.createReadyContent('304-R', '@akun_beta')

    const qPast = nanoid()
    const qInWindow = nanoid()
    const qFutureActive = nanoid()
    await db.insert(autoScheduleQueue).values([
      {
        id: qPast,
        contentId: cPastCompleted,
        platform: 'tiktok',
        accountId: 'acc-alpha-tt',
        caption: 'Past done',
        productIds: '[]',
        scheduledFor: '2099-11-20',
        status: 'completed',
      },
      {
        id: qInWindow,
        contentId: cInWindowCompleted,
        platform: 'tiktok',
        accountId: 'acc-alpha-tt',
        caption: 'In window done',
        productIds: '[]',
        scheduledFor: '2099-12-06',
        status: 'completed',
      },
      {
        id: qFutureActive,
        contentId: cFutureActive,
        platform: 'tiktok',
        accountId: 'acc-alpha-tt',
        caption: 'Future active',
        productIds: '[]',
        scheduledFor: '2099-12-14',
        status: 'progress',
      },
    ])

    await db.insert(autoScheduleStages).values([
      {
        id: nanoid(),
        queueId: qPast,
        kind: 'main',
        status: 'completed',
        providerId: 'mobile-mcp',
        providerAccountId: fixture.device1Id,
        scheduledAt: '2099-11-20T09:00:00+07:00',
      },
      {
        id: nanoid(),
        queueId: qInWindow,
        kind: 'main',
        status: 'completed',
        providerId: 'mobile-mcp',
        providerAccountId: fixture.device1Id,
        scheduledAt: '2099-12-06T09:00:00+07:00',
      },
      {
        id: nanoid(),
        queueId: qFutureActive,
        kind: 'main',
        status: 'progress',
        providerId: 'mobile-mcp',
        providerAccountId: fixture.device1Id,
        scheduledAt: '2099-12-14T08:00:00+07:00',
      },
    ])

    const planner = await getMobileWeeklyPlannerData(db, {
      startDate: '2099-12-05',
      now: fixture.nowMs,
    })

    // Only the in-window completed stage appears in blocks; past completed and day-10 active stages do not.
    expect(planner.blocks).toHaveLength(1)
    expect(planner.blocks[0]).toMatchObject({
      date: '2099-12-06',
      hour: 9,
      accountUsername: 'akun_alpha',
    })
    expect(planner.blocks.some((b) => b.date === '2099-11-20')).toBe(false)

    // Active stage on 2099-12-14 08:00 WIB (outside the 7-day 2099-12-05..11 window)
    // must still occupy `busyEntriesByDevice` so @akun_beta on the same HP skips 08:00 -> 09:00 WIB!
    const preview = await previewWeeklyBatchPlan(db, {
      contentIds: [cBatchCandidate],
      startDate: '2099-12-14',
      startHour: 8,
      endHour: 22,
      maxBlocksPerAccountPerDay: 1,
      now: fixture.nowMs,
    })
    expect(preview.planned).toHaveLength(1)
    expect(preview.planned[0]).toMatchObject({
      contentId: cBatchCandidate,
      date: '2099-12-14',
      hour: 9,
    })
  })
})
