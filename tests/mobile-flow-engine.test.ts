import { describe, expect, it, vi } from 'vitest'
import { createMobileFlowRunner } from '@/connector/core/mobile-flow-engine'
import {
  canFlowReachPost,
  mobileFlowStepsSchema,
  type MobileFlowPost,
  type MobileFlowStep,
} from '@/connector/protocol/mobile-flow'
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

const problems = (steps: unknown) => {
  const parsed = mobileFlowStepsSchema.safeParse(steps)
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
