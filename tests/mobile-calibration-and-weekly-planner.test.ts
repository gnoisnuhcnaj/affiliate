import { describe, expect, it, vi } from 'vitest'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import {
  accounts,
  autoSchedulePublications,
  contentProducts,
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
import {
  commitWeeklyBatchPlan,
  getMobileWeeklyPlannerData,
  simulateWeeklyBatchPlan,
} from '@/lib/mobile-weekly-planner'
import { AUTO_SCHEDULE_WEEKLY_PLANNER_API } from '@/lib/api-paths'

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
})
