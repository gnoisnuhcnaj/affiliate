import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createDefaultMobileMcpUploadDriver,
  type MobileToolInvoker,
} from '@/connector/core/mobile-platform-uploader'
import {
  createMultiDeviceUploadScheduler,
  type MobileUploadJobsClient,
} from '@/connector/core/mobile-upload-scheduler'
import type { ClaimedMobileUploadJob } from '@/connector/protocol/mobile-upload-jobs'
import type { StagedJobMedia } from '@/connector/core/mobile-media-transfer'

function makeJob(
  platform: ClaimedMobileUploadJob['platform'],
  overrides: Partial<ClaimedMobileUploadJob> = {},
): ClaimedMobileUploadJob {
  return {
    stageId: `stage-${platform}`,
    queueId: `queue-${platform}`,
    contentId: 'clrJYDp4zdInSdHaZRSxe',
    contentCode: '001-R',
    workspaceId: 'ws-1',
    deviceId: 'dev-a30',
    deviceName: 'Galaxy A30',
    deviceSerial: 'R58M364DQSA',
    slotNumber: 1,
    accountId: `acc-${platform}`,
    expectedUsername: 'sliceoflivou',
    platform,
    caption: 'This is how to style the Odette Oversized Shirt in Black',
    productNames: ['Odette Oversized Shirt'],
    scheduledAt: '2026-12-13T07:00:00.000Z',
    claimToken: 'x'.repeat(43),
    fence: 1,
    leaseExpiresAt: '2026-12-13T07:03:00.000Z',
    ...overrides,
  }
}

function makeStaged(): StagedJobMedia {
  return {
    jobId: 'job-1',
    queueId: 'queue-1',
    deviceSerial: 'R58M364DQSA',
    localDir: '/tmp/job-1',
    remoteDir: '/sdcard/DCIM/LivouUpload/job-1',
    items: [
      {
        index: 0,
        objectKey: 'contents/001-R/001-R_01.mp4',
        kind: 'video',
        fileName: 'livouupload_01.mp4',
        localPath: '/tmp/job-1/livouupload_01.mp4',
        remotePath: '/sdcard/DCIM/LivouUpload/job-1/livouupload_01.mp4',
        bytes: 14_738_856,
        sha256: 'b'.repeat(64),
      },
    ],
    cleanup: async () => {},
  }
}

const at = (x: number, y: number) => ({ x, y, width: 200, height: 80 })
type Screen = Array<Record<string, unknown>>

/** Fake phone: each named node that is tapped moves to the screen given in `next`. */
function fakePhone(
  packageName: string,
  screens: Record<string, { nodes: Screen; next?: Record<string, string> }>,
) {
  let current = 'start'
  const tapped: string[] = []
  const invoke: MobileToolInvoker = async (_serial, tool, args) => {
    if (tool === 'mobile_list_apps') {
      return { content: [{ type: 'text', text: JSON.stringify([packageName]) }] }
    }
    if (tool === 'mobile_list_elements_on_screen') {
      return { content: [{ type: 'text', text: JSON.stringify(screens[current]!.nodes) }] }
    }
    if (tool === 'mobile_click_on_screen_at_coordinates') {
      const node = screens[current]!.nodes.find((n) => {
        const c = n.coordinates as ReturnType<typeof at>
        return Math.abs(c.x + c.width / 2 - Number(args.x)) < 5 && Math.abs(c.y + c.height / 2 - Number(args.y)) < 5
      })
      const name = String(node?.ref ?? 'none')
      tapped.push(name)
      current = screens[current]!.next?.[name] ?? current
    }
    return { content: [{ type: 'text', text: 'ok' }] }
  }
  return { driver: createDefaultMobileMcpUploadDriver(invoke, { stepDelayMs: 0 }), tapped }
}

describe('phone uploads stop before an irreversible tap when the post would be wrong', () => {
  it('refuses a carousel instead of publishing only its first slide', async () => {
    const staged = makeStaged()
    staged.items.push({ ...staged.items[0]!, index: 1, fileName: '02_item.jpg' })
    const phone = fakePhone('com.instagram.android', { start: { nodes: [] } })
    const result = await phone.driver(makeJob('instagram'), staged)
    expect(result).toMatchObject({ outcome: 'failed', failureCode: 'carousel_not_supported' })
    expect(phone.tapped).toEqual([])
  })

  it('never saves a TikTok cart when the product is not in the showcase', async () => {
    const phone = fakePhone('com.ss.android.ugc.trill', {
      start: { nodes: [{ ref: 'edit', text: 'Edit video', coordinates: at(100, 1500) }], next: { edit: 'form' } },
      form: { nodes: [{ ref: 'link', text: 'Tambah tautan produk', coordinates: at(100, 900) }], next: { link: 'list' } },
      list: {
        nodes: [
          { ref: 'other', text: 'Kaos Polos Pria', coordinates: at(100, 700) },
          { ref: 'save', text: 'Simpan', coordinates: at(700, 1800) },
        ],
      },
    })
    const result = await phone.driver(
      makeJob('tiktok', { jobKind: 'tiktok_cart', targetPostUrl: 'https://www.tiktok.com/@a/video/1' }),
      { ...makeStaged(), items: [] },
    )
    expect(result).toMatchObject({ outcome: 'failed', failureCode: 'cart_product_not_found' })
    expect(phone.tapped).not.toContain('save')
  })

  it('does not publish a text-only Facebook post when the media is missing from the gallery', async () => {
    const phone = fakePhone('com.facebook.katana', {
      start: { nodes: [{ ref: 'create', text: 'Create post', coordinates: at(100, 300) }], next: { create: 'composer' } },
      composer: {
        nodes: [
          { ref: 'caption', text: "What's on your mind?", type: 'EditText', coordinates: at(100, 400) },
          { ref: 'post', text: 'POST', type: 'Button', coordinates: at(800, 100) },
        ],
      },
    })
    const result = await phone.driver(makeJob('facebook'), makeStaged())
    expect(result).toMatchObject({ outcome: 'failed', failureCode: 'media_not_found' })
    expect(phone.tapped).not.toContain('post')
  })

  const shopeeUntilComposer = (composer: Screen, extra: Record<string, { nodes: Screen; next?: Record<string, string> }> = {}) =>
    fakePhone('com.shopee.id', {
      start: { nodes: [{ ref: 'create', text: 'Create', coordinates: at(800, 100) }], next: { create: 'gallery' } },
      gallery: {
        nodes: [{ ref: 'tile', identifier: 'com.shopee.id:id/ll_check', coordinates: at(100, 600) }],
        next: { tile: 'composer' },
      },
      composer: { nodes: composer, next: { cart: 'search' } },
      ...extra,
    })
  const caption = { ref: 'caption', identifier: 'com.shopee.id.dfpluginshopee16:id/et_caption', type: 'EditText', coordinates: at(100, 400) }
  const post = { ref: 'post', identifier: 'com.shopee.id.dfpluginshopee16:id/btn_post', text: 'Posting', coordinates: at(500, 2000) }
  const cart = { ref: 'cart', identifier: 'com.shopee.id.dfpluginshopee16:id/add_product_panel_view', coordinates: at(100, 1200) }

  it('does not publish Shopee Video when the product panel is missing', async () => {
    const phone = shopeeUntilComposer([caption, post])
    const result = await phone.driver(makeJob('shopee'), makeStaged())
    expect(result).toMatchObject({ outcome: 'failed', failureCode: 'cart_attach_failed' })
    expect(phone.tapped).not.toContain('post')
  })

  it('does not attach an unrelated Shopee search result', async () => {
    const phone = shopeeUntilComposer([caption, post, cart], {
      search: {
        nodes: [
          { ref: 'field', type: 'EditText', text: 'Odette Oversized Shirt', coordinates: at(100, 200) },
          { ref: 'title', text: 'Panci Anti Lengket 24cm', coordinates: at(100, 900) },
          { ref: 'add', text: 'Tambah', coordinates: at(800, 900) },
        ],
      },
    })
    const result = await phone.driver(makeJob('shopee'), makeStaged())
    expect(result).toMatchObject({ outcome: 'failed', failureCode: 'cart_attach_failed' })
    expect(phone.tapped).not.toContain('add')
  })

  it('does not publish without the caption when its field cannot be found', async () => {
    const phone = shopeeUntilComposer([post])
    const result = await phone.driver(makeJob('shopee', { productNames: [] }), makeStaged())
    expect(result).toMatchObject({ outcome: 'failed', failureCode: 'caption_field_not_found' })
    expect(phone.tapped).not.toContain('post')
  })

  it('selects a photo, not the newest video, for a photo Content on Instagram', async () => {
    const staged = makeStaged()
    staged.items[0] = { ...staged.items[0]!, kind: 'photo', fileName: '01_item.jpg' }
    const thumb = 'com.instagram.android:id/gallery_grid_item_thumbnail'
    const phone = fakePhone('com.instagram.android', {
      start: { nodes: [{ ref: 'create', text: 'Create', coordinates: at(500, 2000) }], next: { create: 'gallery' } },
      gallery: {
        nodes: [
          { ref: 'video', identifier: thumb, label: 'Video thumbnail, created today', coordinates: at(100, 900) },
          { ref: 'photo', identifier: thumb, label: 'Photo thumbnail, created today', coordinates: at(500, 900) },
        ],
      },
    })
    await phone.driver(makeJob('instagram'), staged)
    expect(phone.tapped).toContain('photo')
    expect(phone.tapped).not.toContain('video')
  })
})

it('keeps the failure outcome when the traced message is longer than the API accepts', async () => {
  const completed: Array<Parameters<MobileUploadJobsClient['completeJob']>[0]> = []
  const job = makeJob('tiktok')
  const jobsClient: MobileUploadJobsClient = {
    pollDueJobs: async () => (completed.length === 0 ? [job] : []),
    checkpointJob: async () => ({ ok: true, leaseExpiresAt: job.leaseExpiresAt }),
    completeJob: async (input) => {
      completed.push(input)
      return { ok: true, status: 'failed' }
    },
  }
  const scheduler = createMultiDeviceUploadScheduler({
    jobsClient,
    mediaStager: { stageJobMediaToDevice: async () => makeStaged(), cleanupJobMedia: async () => {} },
    renewIntervalMs: 0,
    listDevices: async () => [{ id: job.deviceSerial, name: 'HP', state: 'online' }],
    uploadDriver: async () => ({ outcome: 'uncertain', failureCode: 'x', failureMessage: 'a'.repeat(5000) }),
  })
  await scheduler.runTick()
  await scheduler.waitForIdle()
  expect(completed[0]?.failureMessage).toHaveLength(1200)
})

describe('active account is confirmed on the Profile tab before posting (ADR-0081)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  const home = [
    { type: 'Button', label: 'Buat', identifier: 'com.ss.android.ugc.trill:id/osa', coordinates: at(440, 2000) },
    { type: 'Button', label: 'Profil', identifier: 'com.ss.android.ugc.trill:id/osg', coordinates: at(860, 2000) },
    { type: 'TextView', text: 'Untuk Anda', coordinates: at(440, 100) },
  ]
  const igHome = [
    { label: 'Create', identifier: 'com.instagram.android:id/action_bar_left_button', coordinates: at(20, 60) },
    { label: 'Profil', identifier: 'com.instagram.android:id/profile_tab', coordinates: at(860, 2000) },
  ]

  /** Phone with two logged-in accounts; `canSwitch` decides whether the target is in the switcher. */
  function twoAccountPhone(platform: 'tiktok' | 'instagram', canSwitch: boolean) {
    let active = 'akun.lain'
    let screen: 'home' | 'profile' | 'switcher' | 'create' = 'home'
    const isTikTok = platform === 'tiktok'
    const profile = () =>
      isTikTok
        ? [
            { type: 'Button', text: 'Nama Toko', identifier: 'com.ss.android.ugc.trill:id/teq', coordinates: at(400, 60) },
            { type: 'TextView', text: `@${active}`, identifier: 'com.ss.android.ugc.trill:id/taw', coordinates: at(400, 500) },
          ]
        : [
            { type: 'Button', text: active, identifier: 'com.instagram.android:id/action_bar_title', coordinates: at(400, 60) },
            { type: 'View', identifier: 'com.instagram.android:id/profile_header_container', coordinates: at(0, 200) },
          ]
    const nodes = () => {
      if (screen === 'home') return isTikTok ? home : igHome
      if (screen === 'profile') return profile()
      if (screen === 'switcher') {
        return [
          { type: 'TextView', text: 'akun.lain', coordinates: at(100, 1400) },
          ...(canSwitch ? [{ type: 'TextView', text: 'sliceoflivou', coordinates: at(100, 1600) }] : []),
        ]
      }
      return []
    }
    const invoke: MobileToolInvoker = async (_serial, tool, args) => {
      const ok = (text: string) => ({ content: [{ type: 'text' as const, text }] })
      if (tool === 'mobile_list_apps') {
        return ok(JSON.stringify([isTikTok ? 'com.ss.android.ugc.trill' : 'com.instagram.android']))
      }
      if (tool === 'mobile_launch_app') screen = 'home'
      if (tool === 'mobile_list_elements_on_screen') return ok(JSON.stringify(nodes()))
      if (tool === 'mobile_click_on_screen_at_coordinates') {
        const x = Number(args.x)
        const y = Number(args.y)
        if (screen === 'home') screen = x > 800 ? 'profile' : 'create'
        else if (screen === 'profile' && y < 200) screen = 'switcher'
        else if (screen === 'switcher' && y > 1600) {
          active = 'sliceoflivou'
          screen = 'profile'
        }
      }
      return ok('ok')
    }
    return {
      driver: createDefaultMobileMcpUploadDriver(invoke, { stepDelayMs: 1, stepJitterMs: 0 }),
      state: () => ({ active, screen }),
    }
  }

  async function run(platform: 'tiktok' | 'instagram', canSwitch: boolean) {
    vi.useFakeTimers()
    const phone = twoAccountPhone(platform, canSwitch)
    let done = false
    const promise = phone.driver(makeJob(platform), makeStaged()).finally(() => {
      done = true
    })
    for (let i = 0; i < 80 && !done; i += 1) await vi.advanceTimersByTimeAsync(3000)
    return { result: await promise, ...phone.state() }
  }

  it.each(['tiktok', 'instagram'] as const)('%s switches to the scheduled account first', async (platform) => {
    const { result, active } = await run(platform, true)
    expect(active).toBe('sliceoflivou')
    expect(result).not.toMatchObject({ failureCode: 'account_switch_failed' })
  })

  /** A phone whose profile page is given; everything else leads to a home screen with tabs. */
  async function runWithProfile(platform: 'tiktok' | 'instagram', pages: unknown[][]) {
    vi.useFakeTimers()
    let page = -1
    const tapped: number[] = []
    const invoke: MobileToolInvoker = async (_serial, tool, args) => {
      const ok = (text: string) => ({ content: [{ type: 'text' as const, text }] })
      if (tool === 'mobile_list_apps') return ok(JSON.stringify(['com.ss.android.ugc.trill', 'com.instagram.android']))
      if (tool === 'mobile_launch_app') page = -1
      if (tool === 'mobile_click_on_screen_at_coordinates') {
        tapped.push(Number(args.x))
        page = Math.min(page + 1, pages.length - 1)
      }
      if (tool === 'mobile_list_elements_on_screen') {
        return ok(JSON.stringify(page < 0 ? (platform === 'tiktok' ? home : igHome) : pages[page]))
      }
      return ok('ok')
    }
    let done = false
    const driver = createDefaultMobileMcpUploadDriver(invoke, { stepDelayMs: 1, stepJitterMs: 0 })
    const promise = driver(makeJob(platform), makeStaged()).finally(() => {
      done = true
    })
    for (let i = 0; i < 120 && !done; i += 1) await vi.advanceTimersByTimeAsync(3000)
    return { result: await promise, tapped }
  }

  it('is not fooled by a bio that mentions the scheduled account', async () => {
    const { result } = await runWithProfile('instagram', [
      [
        { type: 'TextView', text: 'livou.official', identifier: 'com.instagram.android:id/action_bar_title', coordinates: at(332, 83) },
        { type: 'View', identifier: 'com.instagram.android:id/profile_header_container', coordinates: at(0, 230) },
        { type: 'TextView', text: 'fun side: @sliceoflivou', coordinates: at(42, 583) },
        { type: 'TextView', text: 'sliceoflivou', identifier: 'com.instagram.android:id/igds_prism_chip_label', coordinates: at(106, 784) },
      ],
    ])
    expect(result).toMatchObject({ outcome: 'failed', failureCode: 'account_switch_failed', failureMessage: expect.stringContaining('@livou.official') })
  })

  it('declines a question TikTok put on top of the profile, then reads the account', async () => {
    const { result, tapped } = await runWithProfile('tiktok', [
      [
        { type: 'TextView', text: 'Give TikTok access to your Facebook friends list and email?', coordinates: at(225, 915) },
        { type: 'Button', text: 'OK', coordinates: at(540, 1319) },
        { type: 'Button', text: 'Don\u2019t allow', coordinates: at(172, 1319) },
      ],
      [{ type: 'TextView', text: '@sliceoflivou', identifier: 'com.ss.android.ugc.trill:id/taw', coordinates: at(42, 360) }],
    ])
    expect(result).not.toMatchObject({ failureCode: 'account_unverified' })
    expect(result).not.toMatchObject({ failureCode: 'account_switch_failed' })
    // The second tap answers the question: "Don't allow", never "OK".
    expect(tapped[1]).toBeLessThan(400)
  })

  it.each(['tiktok', 'instagram'] as const)('%s never opens Create on another account', async (platform) => {
    const { result, screen } = await run(platform, false)
    expect(result).toMatchObject({ outcome: 'failed', failureCode: 'account_switch_failed' })
    expect(screen).not.toBe('create')
  })
})
