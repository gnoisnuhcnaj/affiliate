import { describe, expect, it } from 'vitest'
import { planRegisterPlatforms, type RegisterAccount, type RegisterPlatform } from '@/lib/register-publication-plan'
import type { AccountDeviceSlotSummary } from '@/lib/device-slot-types'

const slot: AccountDeviceSlotSummary = {
  deviceId: 'd', deviceName: 'HP', deviceState: 'device', deviceLastSeenAt: null, bridgeId: 'b', bridgeName: 'PC', slotNumber: 1,
}
const account = (platform: RegisterPlatform, ready = false): RegisterAccount => ({
  id: platform, platform, username: 'livou', tiktokCartStatus: ready ? 'ready' : 'not_ready', bufferReady: platform === 'threads',
})
const all = (ready: boolean) => (['tiktok', 'shopee', 'instagram', 'facebook', 'threads'] as const).map((platform) => account(platform, ready))
const plan = (over: Partial<Parameters<typeof planRegisterPlatforms>[0]> = {}) =>
  Object.fromEntries(planRegisterPlatforms({ accounts: all(true), deviceSlots: { livou: slot }, crossPost: undefined, excluded: new Set(), carousel: false, ...over })
    .map((entry) => [entry.platform, entry]))

describe('planRegisterPlatforms', () => {
  it('reads each link route from cart readiness', () => {
    const ready = plan()
    expect(Object.values(ready).map((entry) => entry.route)).toEqual(['cart_later', 'cart', 'cart_manual', 'cart_manual', 'second_caption'])
    const none = plan({ accounts: all(false) })
    expect(Object.values(none).map((entry) => entry.route)).toEqual(['none', 'cart', 'none', 'comment', 'second_caption'])
    expect(none.shopee).toMatchObject({ blocker: 'cart_missing', selected: false })
  })

  it('makes cross-posted platforms follow Instagram, and stand alone without it', () => {
    const crossPost = { instagramToFacebook: true, instagramToThreads: false }
    expect(plan({ crossPost, excluded: new Set(['facebook']) }).facebook).toMatchObject({ linked: true, selected: true, route: 'link_manual' })
    expect(plan({ crossPost, excluded: new Set(['instagram']) }).facebook).toMatchObject({ linked: false, selected: true, blocker: null })
  })

  it('names what is missing instead of offering a schedule that would fail', () => {
    expect(plan({ deviceSlots: {} }).tiktok.blocker).toBe('no_device')
    expect(plan({ deviceSlots: { livou: { ...slot, sessionStatus: 'logged_out' } } }).tiktok.blocker).toBe('device_issue')
    expect(plan({ accounts: [account('tiktok')] }).instagram.blocker).toBe('no_account')
    expect(plan({ accounts: [{ ...account('threads'), bufferReady: false }] }).threads.blocker).toBe('not_connected')
  })

  it('sends a carousel to Threads only, unless Instagram would cross-post it', () => {
    const carousel = plan({ carousel: true })
    expect(Object.values(carousel).filter((entry) => entry.selected).map((entry) => entry.platform)).toEqual(['threads'])
    expect(plan({ carousel: true, crossPost: { instagramToFacebook: false, instagramToThreads: true } }).threads.blocker).toBe('carousel')
  })
})
