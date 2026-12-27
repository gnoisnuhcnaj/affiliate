import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createDefaultDeviceAccountChecker,
  createDefaultMobileMcpUploadDriver,
  isAppScreenUnread,
  parseScreenElements,
  pickProductTitle,
  type MobileToolInvoker,
} from '@/connector/core/mobile-platform-uploader'
import type { StagedJobMedia } from '@/connector/core/mobile-media-transfer'
import type { ClaimedMobileUploadJob } from '@/connector/protocol/mobile-upload-jobs'

afterEach(() => {
  vi.useRealTimers()
})

const at = (x: number, y: number) => ({ x, y, width: 100, height: 60 })
const DUMP_ERROR =
  'failed to dump UI from device: failed to get view tree dump: no XML content found in uiautomator dump'
/** As read from the phone: notifications sit in Android's bar, and one even contains "you". */
const systemBars = [
  { type: 'ImageView', label: 'TikTok notification: 1 person you follow', coordinates: at(346, 1) },
  { type: 'ImageView', label: 'Back', identifier: 'com.android.systemui:id/back', coordinates: at(723, 2214) },
  { type: 'ImageView', label: 'Home', identifier: 'com.android.systemui:id/home', coordinates: at(420, 2214) },
]
const liveStream = [
  { type: 'TextView', text: 'toko_lain', identifier: 'com.shopee.id.dfpluginshopee7:id/tv_user_name', coordinates: at(200, 200) },
  { type: 'TextView', text: 'Beri Komentar...', identifier: 'com.shopee.id.dfpluginshopee7:id/tv_send_message', coordinates: at(174, 2085) },
]
const tabs = [
  { type: 'TextView', text: 'Beranda', identifier: 'com.shopee.id:id/title', coordinates: at(61, 2175) },
  { type: 'TextView', text: 'Saya', identifier: 'com.shopee.id:id/title', coordinates: at(944, 2175) },
]

/**
 * Shopee as measured on a Galaxy A30: it reopens inside a live stream whose screen reads as an
 * error, as Android's bars only, or without the tab bar. One BACK leads to its home screen.
 */
function shopee(options: { live: 'error' | 'unread' | 'no-tabs'; username: string | null }) {
  let screen: 'live' | 'home' | 'profile' | 'left' = 'left'
  const seen: string[] = []
  const invoke: MobileToolInvoker = async (_serial, tool, args) => {
    const ok = (text: string) => ({ content: [{ type: 'text' as const, text }] })
    if (tool === 'mobile_list_apps') return ok(JSON.stringify(['com.shopee.id']))
    if (tool === 'mobile_launch_app') screen = 'live'
    if (tool === 'mobile_press_button' && args.button === 'BACK') {
      seen.push('back')
      screen = screen === 'live' ? 'home' : 'left'
    }
    if (tool === 'mobile_click_on_screen_at_coordinates') {
      if (screen === 'home' && Number(args.x) > 800) screen = 'profile'
      else seen.push(`tap:${screen}`)
    }
    if (tool === 'mobile_list_elements_on_screen') {
      if (screen === 'left') return ok('[]')
      if (screen === 'home') return ok(JSON.stringify(tabs))
      if (screen === 'profile') {
        const name = { type: 'TextView', text: options.username ?? '', identifier: 'labelUserName', coordinates: at(148, 111) }
        return ok(JSON.stringify([...(options.username ? [name] : []), ...tabs]))
      }
      if (options.live === 'error') return { isError: true, content: [{ type: 'text', text: DUMP_ERROR }] }
      return ok(JSON.stringify(options.live === 'unread' ? systemBars : liveStream))
    }
    return ok('ok')
  }
  return { invoke, seen }
}

const LIVE = ['error', 'unread', 'no-tabs'] as const

describe('reading the active Shopee account', () => {
  it.each(LIVE)('finds it behind a live stream (%s)', async (live) => {
    const phone = shopee({ live, username: 'sliceoflivou' })
    const check = createDefaultDeviceAccountChecker(phone.invoke, { stepDelayMs: 0 })
    const results = await check({ deviceId: 'd', deviceName: 'A30', deviceSerial: 'S', platforms: ['shopee'], reason: 'manual' })
    expect(results).toMatchObject([{ platform: 'shopee', loginState: 'logged_in', activeHandle: '@sliceoflivou' }])
    // One BACK is known to be safe; nothing inside the stream is ever tapped.
    expect(phone.seen).toEqual(['back'])
  })

  it.each([1, 2, 3])('asks again when the list of apps fails %i times', async (failures) => {
    const phone = shopee({ live: 'unread', username: 'sliceoflivou' })
    let asked = 0
    const invoke: MobileToolInvoker = async (serial, tool, args, signal) => {
      if (tool === 'mobile_list_apps' && asked++ < failures) {
        return { isError: true, content: [{ type: 'text', text: 'device offline' }] }
      }
      return phone.invoke(serial, tool, args, signal)
    }
    const check = createDefaultDeviceAccountChecker(invoke, { stepDelayMs: 0 })
    const [result] = await check({ deviceId: 'd', deviceName: 'A30', deviceSerial: 'S', platforms: ['shopee'], reason: 'manual' })
    expect(result).toMatchObject(
      failures < 3
        ? { loginState: 'logged_in', activeHandle: '@sliceoflivou' }
        : { loginState: 'check_failed', appInstalled: true, statusMessage: 'Gagal memeriksa daftar aplikasi di HP: device offline' },
    )
  })

  it('says so when Saya opened but shows no name, instead of calling it fine', async () => {
    const phone = shopee({ live: 'unread', username: null })
    const check = createDefaultDeviceAccountChecker(phone.invoke, { stepDelayMs: 0 })
    const [result] = await check({ deviceId: 'd', deviceName: 'A30', deviceSerial: 'S', platforms: ['shopee'], reason: 'manual' })
    expect(result).toMatchObject({ loginState: 'check_failed', statusMessage: 'Nama akun di tab Saya Shopee tidak terbaca' })
  })

  it('never takes the name of a live host for the account', async () => {
    const stuck: MobileToolInvoker = async (_serial, tool) => ({
      content: [{ type: 'text', text: JSON.stringify(tool === 'mobile_list_apps' ? ['com.shopee.id'] : liveStream) }],
    })
    const check = createDefaultDeviceAccountChecker(stuck, { stepDelayMs: 0 })
    const [result] = await check({ deviceId: 'd', deviceName: 'A30', deviceSerial: 'S', platforms: ['shopee'], reason: 'manual' })
    expect(result).toMatchObject({ loginState: 'check_failed', activeHandle: null, statusMessage: expect.stringContaining('Tab Saya') })
  })

  it('knows a screen that was not read from one that was, and from a locked phone', () => {
    const read = (nodes: unknown[]) => isAppScreenUnread(parseScreenElements(JSON.stringify(nodes)))
    expect(read(systemBars)).toBe(true)
    expect(read([...systemBars, ...tabs])).toBe(false)
    expect(read([])).toBe(false)
    expect(read([...systemBars, { type: 'View', identifier: 'com.android.systemui:id/keyguard_status_view', coordinates: at(0, 0) }])).toBe(false)
  })
})

describe('uploading to Shopee', () => {
  async function upload(phone: ReturnType<typeof shopee>, rehearsal = false) {
    vi.useFakeTimers()
    const prepare = vi.fn(async () => ({ ok: false as const, failureCode: 'berhenti', failureMessage: 'cukup sampai sini' }))
    const driver = createDefaultMobileMcpUploadDriver(phone.invoke, {
      stepDelayMs: 1,
      stepJitterMs: 0,
      captureFailureScreenshot: async () => undefined,
      prepareUploadWithFlow: prepare as never,
    })
    let done = false
    const job = { platform: 'shopee', deviceSerial: 'S', deviceName: 'A30', expectedUsername: 'sliceoflivou', caption: '', productNames: ['Baju'] }
    const media = { items: [{ index: 0, objectKey: 'x', kind: 'video', fileName: 'x.mp4', localPath: '', remotePath: '', bytes: 1, sha256: '' }] }
    const steps = [{ id: 'a', title: 'A', action: { do: 'publish', target: ['x'] } }]
    const promise = driver(
      job as unknown as ClaimedMobileUploadJob,
      media as unknown as StagedJobMedia,
      undefined,
      { steps, rehearsal } as never,
    ).finally(() => {
      done = true
    })
    for (let i = 0; i < 120 && !done; i += 1) await vi.advanceTimersByTimeAsync(3000)
    return { result: await promise, started: prepare.mock.calls.length > 0 }
  }

  it.each(LIVE)('starts once the right account was seen (%s)', async (live) => {
    expect((await upload(shopee({ live, username: 'sliceoflivou' }))).started).toBe(true)
  })

  it('stops on another account, although Shopee writes it without "@"', async () => {
    const { result, started } = await upload(shopee({ live: 'unread', username: 'akun.lain' }))
    expect(started).toBe(false)
    expect(result).toMatchObject({ outcome: 'failed', failureCode: 'account_switch_failed', failureMessage: expect.stringContaining('@akun.lain') })
  })

  it.each(['akun.lain', null])('practises on whoever is signed in, because practice never publishes (%s)', async (username) => {
    expect((await upload(shopee({ live: 'unread', username }), true)).started).toBe(true)
  })

  it('stops when the account cannot be read, instead of hoping for the best', async () => {
    const { result, started } = await upload(shopee({ live: 'unread', username: null }))
    expect(started).toBe(false)
    expect(result).toMatchObject({ outcome: 'failed', failureCode: 'account_unverified' })
  })
})

it('picks the product of the right shop when another sells the same name', () => {
  const titles = ['[BBb] Odette Oversized Shirt Kemeja', 'LIVOU - Odette Oversized Shirt', 'Celana Kulot'].map((text, y) => ({ type: 'TextView', text, coordinates: at(0, y * 100) }))
  const list = parseScreenElements(JSON.stringify(titles))
  expect(pickProductTitle(list, 'LIVOU Odette Oversized Shirt')?.text).toBe('LIVOU - Odette Oversized Shirt')
  expect(pickProductTitle(list, 'Odette Oversized Shirt')?.text).toBe('[BBb] Odette Oversized Shirt Kemeja')
  expect(pickProductTitle(list, 'Serum Wajah')).toBeNull()
})
