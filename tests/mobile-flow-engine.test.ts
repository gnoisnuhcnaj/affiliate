import { describe, expect, it, vi } from 'vitest'
import { createMobileFlowRunner, createUploadFlowPreparer } from '@/connector/core/mobile-flow-engine'
import {
  canFlowReachPost,
  mobileFlowStepsSchemas,
  shopeeSearchName,
  type MobileFlowKind,
  type MobileFlowPost,
  type MobileFlowStep,
} from '@/connector/protocol/mobile-flow'
import { confirmAppLaunches } from '@/connector/core/mobile-platform-uploader'
import { deviceAlbumName, resolveAlbumTarget } from '@/connector/protocol/mobile-upload-media'
import { createFakePhone, type FakeScreen } from './helpers/fake-phone'

const POST: MobileFlowPost = {
  unggahanId: 'u1',
  linkUpload: 'https://id.shp.ee/abc123',
  isPostLink: true,
  captionSnippet: 'Lip tint velvet tahan seharian',
  expectedUsername: 'sliceoflivou',
}

const OPEN: MobileFlowStep = { id: 'buka', title: 'Buka postingan', action: { do: 'open_post' } }
const READ_VIEWS: MobileFlowStep = {
  id: 'tayangan',
  title: 'Baca tayangan',
  action: { do: 'read', metric: 'views', target: ['tayangan'] },
}

const POST_SCREEN: FakeScreen = [
  { text: '1,2RB tayangan', at: [200, 1900] },
  { text: '87', id: 'com.shopee.id:id/tv_like_count', at: [980, 1200] },
  { text: 'Komentar', at: [980, 1500] },
  { text: '14', at: [980, 1440] },
]

function start(steps: MobileFlowStep[], options?: { screens?: Record<string, FakeScreen>; post?: Partial<MobileFlowPost>; routes?: Record<string, string> }) {
  const phone = createFakePhone({
    screens: { home: [], post: POST_SCREEN, ...options?.screens },
    routes: { 'url:https://id.shp.ee/abc123': 'post', ...options?.routes },
  })
  const run = createMobileFlowRunner(phone.invoke, {
    stepDelayMs: 0,
    findTimeoutMs: 0,
    captureFailureScreenshot: async () => ({ base64: 'c2NyZWVu', mimeType: 'image/png' }),
  })
  const seen: string[] = []
  const outcome = run(
    { platform: 'shopee', deviceName: 'HP 1', deviceSerial: 'HP1', steps, post: { ...POST, ...options?.post } },
    { onStep: async (id, status) => void seen.push(`${id}:${status}`) },
  )
  return { phone, outcome, seen }
}

const problems = (steps: unknown, kind: MobileFlowKind = 'read_metrics') => {
  const parsed = mobileFlowStepsSchemas[kind].safeParse(steps)
  return parsed.success ? [] : parsed.error.issues.map((issue) => issue.message)
}

describe('flow rules', () => {
  it('accepts a read-only flow and rejects one that reads before a post is open', () => {
    expect(problems([OPEN, READ_VIEWS])).toEqual([])
    expect(problems([{ ...OPEN, action: { do: 'open_app' } }, READ_VIEWS])[0]).toMatch(/Postingan harus dibuka/)
    // Going back to the app start means the post is no longer on screen.
    expect(problems([OPEN, { id: 'app', title: 'App', action: { do: 'open_app' } }, READ_VIEWS])[0]).toMatch(
      /Postingan harus dibuka/,
    )
  })

  it('refuses flows that could change something, skip the post, or read nothing for sure', () => {
    const tap = (target: string[]): MobileFlowStep => ({ id: 'tekan', title: 'Tekan', action: { do: 'tap', target } })
    expect(problems([OPEN, tap(['Suka']), READ_VIEWS])).toEqual([
      'Alur baca performa tidak boleh menekan tombol "suka"',
    ])
    expect(problems([OPEN, tap(['com.shopee.id:id/btn_follow']), READ_VIEWS])[0]).toMatch(/"follow"/)
    expect(problems([OPEN, tap(['com.shopee.id:id/tv_detail']), READ_VIEWS])).toEqual([])
    expect(problems([{ ...OPEN, optional: true }, READ_VIEWS])[0]).toMatch(/tidak boleh opsional/)
    expect(problems([OPEN, { ...READ_VIEWS, optional: true }])[0]).toMatch(/Minimal satu angka/)
    expect(problems([OPEN, READ_VIEWS, { ...READ_VIEWS }])[0]).toMatch(/dipakai dua kali/)
    expect(problems([OPEN, { ...READ_VIEWS, action: { do: 'shell', command: 'rm' } }])).not.toEqual([])
  })

  it('searches Shopee with the brand, once', () => {
    expect(shopeeSearchName({ brand: 'LIVOU', name: 'Odette Oversized Shirt' })).toBe('LIVOU Odette Oversized Shirt')
    expect(shopeeSearchName({ brand: 'Livou', name: 'LIVOU Odette' })).toBe('LIVOU Odette')
    expect(shopeeSearchName({ brand: ' ', name: 'Odette' })).toBe('Odette')
  })

  it('knows which posts a flow can find', () => {
    const byCaption: MobileFlowStep = { id: 'cari', title: 'Cari', action: { do: 'tap_post' } }
    expect(canFlowReachPost([OPEN], POST)).toBe(true)
    expect(canFlowReachPost([OPEN], { ...POST, isPostLink: false })).toBe(false)
    expect(canFlowReachPost([byCaption], { ...POST, isPostLink: false })).toBe(true)
    expect(canFlowReachPost([byCaption], { ...POST, captionSnippet: 'promo' })).toBe(false)
  })
})

describe('flow runner', () => {
  it('replays the steps in order, reads the numbers, and leaves the phone at home', async () => {
    const { phone, outcome, seen } = start([
      OPEN,
      { id: 'popup', title: 'Tutup popup', optional: true, action: { do: 'close_popup' } },
      READ_VIEWS,
      { id: 'suka', title: 'Suka', action: { do: 'read', metric: 'likes', target: ['id:tv_like_count'] } },
      {
        id: 'komentar',
        title: 'Komentar',
        action: { do: 'read', metric: 'comments', target: ['exact:Komentar'], number: 'above' },
      },
    ])
    await expect(outcome).resolves.toMatchObject({
      ok: true,
      metrics: { views: 1200, likes: 87, comments: 14 },
    })
    expect(seen).toEqual([
      'buka:running', 'buka:ok', 'popup:running', 'popup:ok', 'tayangan:running', 'tayangan:ok',
      'suka:running', 'suka:ok', 'komentar:running', 'komentar:ok',
    ])
    expect(phone.current).toBe('home')
    expect(phone.tools()).not.toContain('mobile_click_on_screen_at_coordinates')
  })

  it('names the step that no longer matches and attaches what the phone showed', async () => {
    const { outcome } = start([OPEN, READ_VIEWS], { screens: { post: [{ text: 'Dilihat 1.200' }] } })
    const result = await outcome
    expect(result).toMatchObject({
      ok: false,
      failedStepId: 'tayangan',
      stepFault: true,
      screenshot: { mimeType: 'image/png' },
    })
    expect(result.steps.map((step) => step.status)).toEqual(['ok', 'failed'])
  })

  it('skips an optional step that is missing instead of failing', async () => {
    const { outcome } = start([
      OPEN,
      READ_VIEWS,
      { id: 'simpan', title: 'Simpan', optional: true, action: { do: 'read', metric: 'saves', target: ['disimpan'] } },
    ])
    const result = await outcome
    expect(result.ok).toBe(true)
    expect(result.steps.at(-1)).toMatchObject({ id: 'simpan', status: 'skipped' })
  })

  it('looks again when only the bars of Android came back, instead of skipping a step', async () => {
    const phone = createFakePhone({
      screens: { home: [], post: POST_SCREEN },
      routes: { 'url:https://id.shp.ee/abc123': 'post' },
    })
    let unread = 0
    const run = createMobileFlowRunner(
      async (serial, tool, args, signal) => {
        if (tool === 'mobile_list_elements_on_screen' && unread++ === 0) {
          const bar = { type: 'ImageView', label: 'Back', identifier: 'com.android.systemui:id/back', coordinates: { x: 1, y: 1, width: 9, height: 9 } }
          return { content: [{ type: 'text', text: JSON.stringify([bar]) }] }
        }
        return phone.invoke(serial, tool, args, signal)
      },
      { stepDelayMs: 0, findTimeoutMs: 0, captureFailureScreenshot: async () => undefined },
    )
    const optional: MobileFlowStep = { ...READ_VIEWS, optional: true }
    const result = await run({ platform: 'shopee', deviceName: 'HP 1', deviceSerial: 'HP1', steps: [OPEN, optional], post: POST })
    expect(result).toMatchObject({ ok: true, metrics: { views: 1200 } })
  })

  it('does not blame the flow when the phone is locked or the app wants a login', async () => {
    const locked = start([OPEN, READ_VIEWS], {
      screens: { post: [{ text: '09.41', id: 'com.android.systemui:id/keyguard_clock' }] },
    })
    await expect(locked.outcome).resolves.toMatchObject({ ok: false, stepFault: false, message: 'Layar HP terkunci' })
    const loggedOut = start([OPEN, READ_VIEWS], { screens: { post: [{ text: 'Masuk' }] } })
    await expect(loggedOut.outcome).resolves.toMatchObject({ ok: false, stepFault: false })
  })

  it('refuses a tap when the real control turns out to be a forbidden one', async () => {
    // The locator looks harmless; the element it lands on is the like button.
    const { phone, outcome } = start(
      [OPEN, { id: 'tekan', title: 'Tekan', action: { do: 'tap', target: ['id:v4_ab12'] } }, READ_VIEWS],
      { screens: { post: [...POST_SCREEN, { label: 'Suka', id: 'com.shopee.id:id/v4_ab12' }] } },
    )
    await expect(outcome).resolves.toMatchObject({ ok: false, failedStepId: 'tekan', stepFault: true })
    expect(phone.tools()).not.toContain('mobile_click_on_screen_at_coordinates')
  })

  it('finds a post by caption when only the profile link is known', async () => {
    const profile = 'https://shopee.co.id/sliceoflivou'
    const { outcome } = start(
      [
        { id: 'profil', title: 'Profil', action: { do: 'open_profile' } },
        { id: 'pilih', title: 'Pilih postingan', action: { do: 'tap_post' } },
        READ_VIEWS,
      ],
      {
        post: { linkUpload: profile, isPostLink: false },
        screens: {
          profil: [{ text: 'Masker wajah harian' }, { text: 'Lip tint velvet tahan seharian 🔥' }],
        },
        routes: { [`url:${profile}`]: 'profil', 'tap:Lip tint velvet tahan seharian 🔥': 'post' },
      },
    )
    await expect(outcome).resolves.toMatchObject({ ok: true, metrics: { views: 1200 } })
  })

  it('lets the label decide when one line holds two numbers', async () => {
    const { outcome } = start([OPEN, READ_VIEWS], {
      screens: { post: [{ text: '2 hari lalu · 1.234 tayangan' }] },
    })
    await expect(outcome).resolves.toMatchObject({ metrics: { views: 1234 } })
  })

  it('keeps going when a progress update cannot be delivered', async () => {
    const phone = createFakePhone({
      screens: { post: POST_SCREEN },
      routes: { 'url:https://id.shp.ee/abc123': 'post' },
    })
    const onStep = vi.fn().mockRejectedValue(new Error('offline'))
    const run = createMobileFlowRunner(phone.invoke, { stepDelayMs: 0, findTimeoutMs: 0 })
    await expect(
      run({ platform: 'shopee', deviceName: 'HP 1', deviceSerial: 'HP1', steps: [OPEN, READ_VIEWS], post: POST }, { onStep }),
    ).resolves.toMatchObject({ ok: true })
    expect(onStep).toHaveBeenCalled()
  })
})

const COMPOSER = 'com.shopee.id.dfpluginshopee16:id'
const UPLOAD: MobileFlowStep[] = [
  { id: 'buat', title: 'Buat video', action: { do: 'tap', target: ['exact:Buat Video'] } },
  { id: 'video', title: 'Pilih video', action: { do: 'pick_media' } },
  { id: 'produk', title: 'Buka produk', each: 'product', action: { do: 'tap', target: ['Tambah Produk'] } },
  { id: 'cari', title: 'Cari produk', each: 'product', action: { do: 'type_product', target: ['edittext'] } },
  { id: 'pilih', title: 'Pilih produk', each: 'product', action: { do: 'tap_product', target: ['exact:Tambah'] } },
  { id: 'caption', title: 'Isi caption', action: { do: 'type_caption', target: [`${COMPOSER}/et_caption`] } },
  { id: 'posting', title: 'Siap posting', action: { do: 'publish', target: [`${COMPOSER}/btn_post`] } },
]

describe('upload flow rules', () => {
  const without = (id: string) => UPLOAD.filter((step) => step.id !== id)

  it('accepts a complete upload flow and explains what is missing', () => {
    expect(problems(UPLOAD, 'upload_post')).toEqual([])
    expect(problems(without('caption'), 'upload_post')[0]).toMatch(/mengisi caption/)
    expect(problems(without('video'), 'upload_post')[0]).toMatch(/memilih video/)
    expect(problems([...without('posting'), UPLOAD[6], { ...UPLOAD[0], id: 'lagi' }], 'upload_post')[0]).toMatch(
      /langkah terakhir/,
    )
    expect(problems(without('pilih'), 'upload_post')[0]).toMatch(/memilih produknya/)
    expect(problems([UPLOAD[0], UPLOAD[1], UPLOAD[2], UPLOAD[5], UPLOAD[4], UPLOAD[6]], 'upload_post')).toContain(
      'Langkah yang diulang per produk harus berurutan',
    )
  })

  it('keeps the publish button out of ordinary taps, and keeps kinds apart', () => {
    const tap = (target: string) => [
      { id: 'tekan', title: 'Tekan', action: { do: 'tap', target: [target] } },
      ...UPLOAD,
    ]
    expect(problems(tap('exact:Posting'), 'upload_post')[0]).toMatch(/tidak boleh menekan tombol "posting"/)
    // Sits next to "Next" in TikTok's editor and goes public at once.
    expect(problems(tap('exact:Your Story'), 'upload_post')[0]).toMatch(/tidak boleh menekan tombol "your story"/)
    // The same button publishes at once under another name on phones set to Indonesian.
    expect(problems(tap('exact:Story Anda'), 'upload_post')[0]).toMatch(/tidak boleh menekan tombol "story anda"/)
    expect(problems(tap('com.ss.android.ugc.trill:id/tv_quick_publish'), 'upload_post')[0]).toMatch(/tidak boleh menekan tombol "publish"/)
    expect(problems(tap(`${COMPOSER}/btn_post`), 'upload_post')[0]).toMatch(/"post"/)
    expect(problems(tap('exact:Simpan'), 'upload_post')).toEqual([])
    expect(problems([...UPLOAD.slice(0, 6), { ...READ_VIEWS }, UPLOAD[6]], 'upload_post')[0]).toMatch(
      /tidak dipakai di alur upload/,
    )
  })
})

describe('upload flow', () => {
  const composer = (caption = ''): FakeScreen => [
    { text: 'Tambah Produk', at: [540, 600] },
    { text: caption, id: `${COMPOSER}/et_caption`, type: 'EditText', at: [540, 300] },
    { text: 'Posting', id: `${COMPOSER}/btn_post`, at: [540, 2200] },
  ]
  const picker: FakeScreen = [
    { text: 'Lip Tint Velvet', type: 'EditText', at: [540, 200] },
    { text: 'Masker Wajah', at: [300, 700] },
    { text: 'Tambah', id: 'lain', at: [900, 720] },
    { text: 'Livou Lip Tint Velvet 01', at: [300, 1000] },
    { text: 'Tambah', id: 'cocok', at: [900, 1020] },
  ]

  function prepare(input: { steps?: MobileFlowStep[]; productNames?: string[]; typed?: string; ignoresFirstCaption?: boolean } = {}) {
    const caption = 'Lip tint tahan seharian ✨ #ootd'
    const phone = createFakePhone({
      start: 'video',
      screens: {
        video: [{ text: 'Buat Video' }],
        gallery: [{ label: 'Kamera' }, { id: 'com.shopee.id:id/iv_picture' }],
        composer: composer(),
        picker,
        // The app shows the text without the emoji it cannot draw.
        filled: composer(input.typed ?? 'Lip tint tahan seharian #ootd'),
      },
      routes: {
        'tap:Buat Video': 'gallery',
        'tap:com.shopee.id:id/iv_picture': 'composer',
        'tap:Tambah Produk': 'picker',
        'tap:cocok': 'composer',
        [`type:${caption}`]: 'filled',
      },
    })
    const seen: string[] = []
    let ignored = !input.ignoresFirstCaption
    const invoke: typeof phone.invoke = async (serial, tool, args, signal) => {
      if (!ignored && tool === 'mobile_type_keys' && args.text === caption) {
        ignored = true
        phone.calls.push({ tool, args })
        return { content: [] }
      }
      return phone.invoke(serial, tool, args, signal)
    }
    const run = createUploadFlowPreparer(invoke, { stepDelayMs: 0, findTimeoutMs: 0 })
    const result = run(
      {
        platform: 'shopee', deviceName: 'HP 1', deviceSerial: 'HP1', caption,
        productNames: input.productNames ?? ['Lip Tint Velvet'],
      } as Parameters<typeof run>[0],
      ['001_video.mp4'],
      { steps: input.steps ?? UPLOAD, onStep: async (id, status) => void seen.push(`${id}:${status}`) },
    )
    return { phone, result, seen }
  }

  it('fills the composer and stops in front of the publish button', async () => {
    const { phone, result } = prepare()
    const { outcome, publishButton } = await result
    expect(outcome).toMatchObject({ ok: true })
    expect(publishButton).toMatchObject({ text: 'Posting' })
    expect(phone.current).toBe('filled')
    expect(phone.tapped).toEqual(['Buat Video', 'com.shopee.id:id/iv_picture', 'Tambah Produk', 'Lip Tint Velvet', 'cocok', `${COMPOSER}/et_caption`])
  })

  it('types the caption again when the page was not ready, but never twice in a row', async () => {
    const typed = (phone: ReturnType<typeof createFakePhone>) => phone.calls.filter(({ tool, args }) => tool === 'mobile_type_keys' && String(args.text).startsWith('Lip tint tahan')).length
    const once = prepare()
    expect((await once.result).outcome.ok).toBe(true)
    expect(typed(once.phone)).toBe(1)

    const late = prepare({ ignoresFirstCaption: true })
    expect((await late.result).outcome.ok).toBe(true)
    expect(typed(late.phone)).toBe(2)
  })

  it('repeats the product steps for every product', async () => {
    const { result, seen } = prepare({ productNames: ['Lip Tint Velvet', 'Lip Tint Velvet'] })
    const { outcome } = await result
    expect(outcome.ok).toBe(true)
    expect(seen.filter((entry) => entry === 'pilih:ok')).toHaveLength(2)
    expect(outcome.steps.map((step) => step.id)).toEqual(UPLOAD.map((step) => step.id))
  })

  it('never settles for a different product or a missing caption', async () => {
    const other = await prepare({ productNames: ['Serum Vitamin C'] }).result
    expect(other.outcome).toMatchObject({ ok: false, failedStepId: 'pilih', stepFault: true })
    const wrongCaption = await prepare({ typed: 'Caption lama' }).result
    expect(wrongCaption.outcome).toMatchObject({ ok: false, failedStepId: 'posting', stepFault: true })
    expect(wrongCaption.publishButton).toBeNull()
  })

  it('refuses a harmless-looking step that lands on the publish button', async () => {
    const sneaky: MobileFlowStep = { id: 'lanjut', title: 'Lanjut', action: { do: 'tap', target: ['re:btn.post'] } }
    const { result, phone } = prepare({ steps: [...UPLOAD.slice(0, 6), sneaky, UPLOAD[6]] })
    expect((await result).outcome).toMatchObject({ ok: false, failedStepId: 'lanjut' })
    expect(phone.tapped).not.toContain(`${COMPOSER}/btn_post`)
  })
})

describe('photo upload flow', () => {
  const ID = 'com.instagram.android:id'
  const PHOTOS: MobileFlowStep[] = [
    { id: 'foto', title: 'Pilih foto', action: { do: 'pick_photos', target: [`${ID}/tile`] } },
    { id: 'caption', title: 'Isi caption', action: { do: 'type_caption', target: ['edittext'] } },
    { id: 'posting', title: 'Siap posting', action: { do: 'publish', target: ['exact:Bagikan'] } },
  ]
  const FILES = ['01_a.jpg', '02_b.jpg', '03_c.jpg']

  function pick(options: { firstPicked?: boolean; taken?: number; shown?: string[]; extra?: boolean; missing?: boolean } = {}) {
    const [first, second, third] = options.shown ?? ['', '', '']
    // Listed out of order on purpose. Instagram writes a time on every photo, which is no video length.
    const tiles = [
      { label: 'Kamera', id: `${ID}/tile`, at: [180, 600] as [number, number] },
      { label: 'Foto dibuat 9:19', text: third, id: `${ID}/tile`, at: [180, 960] as [number, number] },
      { label: 'Foto dibuat 9:19', text: second, id: `${ID}/tile`, at: [900, 604] as [number, number] },
      ...(options.missing ? [] : [{ label: 'Foto dibuat 9:19', text: first, id: `${ID}/tile`, at: [540, 600] as [number, number] }]),
      ...(options.extra ? [{ label: 'Tangkapan layar pribadi', id: `${ID}/tile`, at: [540, 958] as [number, number] }] : []),
    ]
    const phone = createFakePhone({
      start: 'gallery',
      screens: {
        gallery: [...tiles, { text: `Berikutnya (${options.taken ?? 3})`, at: [900, 2200] }, { type: 'EditText', text: 'Halo semua', at: [540, 300] }, { text: 'Bagikan', at: [540, 2300] }],
      },
    })
    const places: unknown[] = []
    const run = createUploadFlowPreparer(
      async (serial, tool, args, signal) => {
        if (tool === 'mobile_click_on_screen_at_coordinates') places.push([args.x, args.y])
        return phone.invoke(serial, tool, args, signal)
      },
      { stepDelayMs: 0, findTimeoutMs: 0 },
    )
    const steps = PHOTOS.map((step) =>
      step.action.do === 'pick_photos' && options.firstPicked ? { ...step, action: { ...step.action, firstPicked: true } } : step,
    )
    const job = { platform: 'instagram', deviceName: 'HP 1', deviceSerial: 'HP1', caption: 'Halo semua', productNames: [] }
    return { places, result: run(job as unknown as Parameters<typeof run>[0], FILES, { steps }) }
  }

  it('has rules of its own', () => {
    expect(problems(PHOTOS, 'upload_photos')).toEqual([])
    expect(problems(PHOTOS, 'upload_post')).toContain('Aksi "pick_photos" tidak dipakai di alur upload')
    expect(problems(PHOTOS.slice(1), 'upload_photos')[0]).toMatch(/memilih foto/)
    expect(problems([{ ...PHOTOS[0], action: { do: 'tap', target: ['exact:Bagikan'] } }, ...PHOTOS.slice(1)], 'upload_photos')).not.toEqual([])
  })

  it('presses the photos of the album row by row, so the slides keep their order', async () => {
    const { places, result } = pick({ shown: ['1', '2', '3'] })
    expect((await result).outcome).toMatchObject({ ok: true })
    expect(places.slice(0, 3)).toEqual([[540, 600], [900, 604], [180, 960]])
  })

  it('leaves the photo alone that the app picked by itself', async () => {
    const { places, result } = pick({ firstPicked: true })
    expect((await result).outcome.ok).toBe(true)
    expect(places.slice(0, 2)).toEqual([[900, 604], [180, 960]])
  })

  it('touches nothing when the screen shows a photo too many or too few', async () => {
    for (const options of [{ extra: true }, { missing: true }]) {
      const { places, result } = pick(options)
      expect((await result).outcome).toMatchObject({ ok: false, failedStepId: 'foto', message: 'Album KontenUji harus terbuka dan berisi tepat 3 foto' })
      expect(places).toEqual([])
    }
  })

  it('stops when the app took another number of photos, or another order', async () => {
    expect((await pick({ taken: 2 }).result).outcome).toMatchObject({ ok: false, failedStepId: 'foto', message: 'Terpilih 2 foto, seharusnya 3' })
    expect((await pick({ shown: ['2', '1', '3'] }).result).outcome).toMatchObject({ ok: false, message: 'Foto ke-1 terpilih sebagai nomor 2' })
  })

  it('leaves a switch alone that is already on', async () => {
    for (const checked of [true, false]) {
      const phone = createFakePhone({ start: 'a', screens: { a: [{ text: 'Pilih', checked }, { type: 'EditText', text: 'Halo semua', at: [540, 900] }, { text: 'Bagikan', at: [540, 2300] }, { label: 'x', id: `${ID}/tile`, at: [180, 1200] }] } })
      const run = createUploadFlowPreparer(phone.invoke, { stepDelayMs: 0, findTimeoutMs: 0 })
      const steps: MobileFlowStep[] = [{ id: 'banyak', title: 'Pilih beberapa', action: { do: 'tap', target: ['exact:Pilih'], unlessSelected: true } }, ...PHOTOS]
      const job = { platform: 'instagram', deviceName: 'HP 1', deviceSerial: 'HP1', caption: 'Halo semua', productNames: [] }
      expect((await run(job as unknown as Parameters<typeof run>[0], ['01_a.jpg'], { steps })).outcome.ok).toBe(true)
      expect(phone.tapped.includes('Pilih')).toBe(!checked)
    }
  })
})

describe('promotions of the app itself', () => {
  const open: MobileFlowStep[] = [
    { id: 'tunggu', title: 'Tunggu edit', action: { do: 'wait_for', target: ['exact:Lanjut'] } },
    { id: 'foto', title: 'Pilih foto', action: { do: 'pick_photos', target: ['exact:ubin'] } },
    { id: 'caption', title: 'Isi caption', action: { do: 'type_caption', target: ['edittext'] } },
    { id: 'posting', title: 'Siap posting', action: { do: 'publish', target: ['exact:Bagikan'] } },
  ]
  const edit: FakeScreen = [{ text: 'Lanjut' }, { text: 'ubin' }, { type: 'EditText', text: 'Halo semua', at: [540, 900] }, { text: 'Bagikan', at: [540, 2300] }]
  const start = (promo: string) => {
    const phone = createFakePhone({ start: 'promo', screens: { promo: [{ text: 'Coba pintasan kamera baru' }, { text: promo }], edit }, routes: { [`tap:${promo}`]: 'edit' } })
    const run = createUploadFlowPreparer(phone.invoke, { stepDelayMs: 0, findTimeoutMs: 0 })
    const job = { platform: 'instagram', deviceName: 'HP 1', deviceSerial: 'HP1', caption: 'Halo semua', productNames: [] }
    return { phone, result: run(job as unknown as Parameters<typeof run>[0], ['01_a.jpg'], { steps: open.map((step) => (step.id === 'tunggu' ? { ...step, action: { do: 'wait_for', target: ['exact:Lanjut'], timeoutMs: 1000 } } : step)) }) }
  }

  it('are waved away when they cover the screen a step waits for', async () => {
    const { phone, result } = start('Lain kali')
    expect((await result).outcome.ok).toBe(true)
    expect(phone.tapped[0]).toBe('Lain kali')
  })

  it('never lead to pressing a longer text that only contains those words', async () => {
    const { phone, result } = start('Lain kali beli dua ya')
    expect((await result).outcome).toMatchObject({ ok: false, failedStepId: 'tunggu' })
    expect(phone.tapped).toEqual([])
  })
})

describe('opening an app', () => {
  it('tries again only when the phone stayed on its home screen', async () => {
    const launches = async (fronts: string[]) => {
      const calls: string[] = []
      const invoke = confirmAppLaunches(async (_serial, tool) => {
        calls.push(tool)
        return { content: [{ type: 'text', text: tool === 'mobile_get_foreground_app' ? (fronts.shift() ?? '') : 'Launched' }] }
      }, 0)
      await invoke('HP1', 'mobile_launch_app', { packageName: 'com.shopee.id' })
      return calls.filter((tool) => tool === 'mobile_launch_app').length
    }
    const home = 'Foreground app: Beranda One UI (com.sec.android.app.launcher), activity: x.LauncherActivity'
    expect(await launches([home, home])).toBe(2)
    // A slow start is not a failed one.
    expect(await launches([home, 'Foreground app: Shopee (com.shopee.id), activity: HomeActivity'])).toBe(1)
    expect(await launches(['Foreground app: Izin (com.google.android.permissioncontroller), activity: x'])).toBe(1)
  })
})

describe('the album of an upload', () => {
  it('is named after the account that posts, in a form every phone accepts as a folder', () => {
    expect(deviceAlbumName('@sliceoflivou')).toBe('sliceoflivou')
    expect(deviceAlbumName('.Toko Baju_01/../x')).toBe('TokoBaju_01..x')
    for (const nobody of [undefined, '', '@', '日本']) expect(deviceAlbumName(nobody)).toBe('KontenUji')
  })

  it('is filled in where a step names it, also in steps taught under the former name', () => {
    expect(resolveAlbumTarget('exact:{album}', 'claryna.a')).toBe('exact:claryna.a')
    expect(resolveAlbumTarget('exact:Livou', 'claryna.a')).toBe('exact:claryna.a')
    expect(resolveAlbumTarget('exact:Livou Store', 'claryna.a')).toBe('exact:Livou Store')
  })
})
