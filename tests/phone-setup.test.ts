import { describe, expect, it } from 'vitest'
import { describeSetup, phoneNeedsSetup, pickSetupPhone, type SetupComputer, type SetupPhone } from '@/lib/phone-setup'

const NOW = Date.parse('2099-01-01T10:00:00.000Z')
const ago = (seconds: number) => new Date(NOW - seconds * 1000).toISOString()
const PC: SetupComputer = { id: 'pc', name: 'PC-KANTOR', paired: true, lastSeenAt: ago(5) }
const state = (platform: string, loginState: string) => ({ platform, loginState }) as SetupPhone['platformStates'][number]
const phone = (input: Partial<SetupPhone> = {}): SetupPhone => ({
  id: 'hp', name: 'Galaxy A30', state: 'device', lastSeenAt: ago(5), platformStates: [],
  health: { deviceId: 'hp', batteryPercent: 80, freeStorageMb: 9000, screenLocked: false, telemetryUpdatedAt: ago(5) }, ...input,
})
/** The step the person is on, with a "!" when something is wrong. */
const at = (computer: SetupComputer | null, target: SetupPhone | null) => {
  const { steps, ready } = describeSetup(computer, target, NOW)
  if (ready) return 'siap'
  const current = steps.find((step) => step.status === 'current')
  return `${current?.id}${current?.problem ? '!' : ''}`
}

describe('describeSetup', () => {
  it('walks a new user from nothing to a working phone, driven only by what is reported', () => {
    expect(at(null, null)).toBe('computer')
    expect(at({ ...PC, paired: false, lastSeenAt: null }, null)).toBe('computer')
    expect(at(PC, null)).toBe('plug')
    expect(at(PC, phone({ state: 'unauthorized', health: undefined }))).toBe('allow')
    expect(at(PC, phone({ health: undefined }))).toBe('screen')
    expect(at(PC, phone())).toBe('control')
    expect(at(PC, phone({ platformStates: [state('shopee', 'logged_out')] }))).toBe('accounts')
    expect(at(PC, phone({ platformStates: [state('shopee', 'logged_in'), state('tiktok', 'app_missing')] }))).toBe('siap')
  })

  it('says what is wrong instead of only waiting', () => {
    expect(at({ ...PC, lastSeenAt: ago(300) }, phone())).toBe('computer!')
    const locked = { ...phone().health!, screenLocked: true }
    expect(at(PC, phone({ health: locked }))).toBe('screen!')
    expect(at(PC, phone({ platformStates: [state('shopee', 'check_failed'), state('tiktok', 'app_missing')] }))).toBe('control!')
    // No app to try is not a broken phone.
    expect(at(PC, phone({ platformStates: [state('shopee', 'app_missing')] }))).toBe('control')
  })

  it('goes back when a cable is pulled, and does not get stuck on a phone that hides its lock state', () => {
    const working = { platformStates: [state('shopee', 'logged_in')] }
    expect(at(PC, phone({ ...working, lastSeenAt: ago(600) }))).toBe('plug')
    expect(at(PC, phone({ ...working, health: { ...phone().health!, screenLocked: null } }))).toBe('siap')
  })
})

it('guides the phone that needs it most, unless one was asked for or is already finished', () => {
  const ready = phone({ id: 'a', platformStates: [state('shopee', 'logged_in')] })
  const fresh = phone({ id: 'b' })
  const waiting = phone({ id: 'c', state: 'unauthorized' })
  const unplugged = phone({ id: 'd', lastSeenAt: ago(900) })
  expect([ready, fresh, waiting].map(phoneNeedsSetup)).toEqual([false, true, true])
  expect(pickSetupPhone([ready, fresh, waiting, unplugged], NOW)?.id).toBe('c')
  expect(pickSetupPhone([ready, fresh, unplugged], NOW)?.id).toBe('b')
  expect(pickSetupPhone([ready, fresh], NOW, { phoneId: 'a' })?.id).toBe('a')
  expect(pickSetupPhone([ready], NOW, { finishedIds: new Set(['a']) })).toBeNull()
})
