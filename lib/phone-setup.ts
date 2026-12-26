import {
  isDeviceSlotLive,
  type DeviceCheckMetaView,
  type DeviceHealthTelemetryView,
  type DevicePlatformStateView,
} from './device-slot-types'

/**
 * Where a new phone stands on its way to being usable, worked out from what the PC and the phone
 * really report. Nothing here is a box a person ticks: every step is checked (ADR-0100).
 */

export type SetupStepId = 'computer' | 'plug' | 'allow' | 'screen' | 'control' | 'accounts'
export type SetupStepStatus = 'done' | 'current' | 'waiting'

export interface SetupStep {
  id: SetupStepId
  status: SetupStepStatus
  /** Something is wrong, rather than just not done yet. */
  problem?: boolean
}

export interface SetupComputer {
  id: string
  name: string
  paired: boolean
  lastSeenAt: string | null
}

export interface SetupPhone {
  id: string
  name: string
  state: string
  lastSeenAt: string | null
  health?: DeviceHealthTelemetryView
  checkMeta?: DeviceCheckMetaView
  platformStates: readonly DevicePlatformStateView[]
}

/** A PC reports every 10 seconds; a few missed reports are normal on a busy network. */
const COMPUTER_ONLINE_MS = 45_000

export function isComputerOnline(computer: SetupComputer | null, now: number): boolean {
  if (!computer?.paired || !computer.lastSeenAt) return false
  return now - Date.parse(computer.lastSeenAt) < COMPUTER_ONLINE_MS
}

/** Plugged in right now, whether or not it already allows this PC. */
export function isPhonePluggedIn(phone: SetupPhone, now: number): boolean {
  if (phone.state === 'unauthorized') {
    return phone.lastSeenAt !== null && now - Date.parse(phone.lastSeenAt) < COMPUTER_ONLINE_MS
  }
  return isDeviceSlotLive({ deviceState: phone.state, deviceLastSeenAt: phone.lastSeenAt }, now)
}

/** The PC opened an app on the phone and read its screen: proof that it can really be driven. */
export function isPhoneControlled(phone: SetupPhone): boolean {
  return phone.platformStates.some((state) => state.loginState === 'logged_in' || state.loginState === 'logged_out')
}

const isSignedIn = (phone: SetupPhone) => phone.platformStates.some((state) => state.loginState === 'logged_in')

/** Whether the check that proves control ran and could not get anywhere. */
function didControlFail(phone: SetupPhone): boolean {
  return (
    phone.platformStates.length > 0 &&
    !isPhoneControlled(phone) &&
    phone.platformStates.some((state) => state.loginState === 'check_failed')
  )
}

export function phoneNeedsSetup(phone: SetupPhone): boolean {
  return phone.state === 'unauthorized' || !isPhoneControlled(phone) || !isSignedIn(phone)
}

export function describeSetup(
  computer: SetupComputer | null,
  phone: SetupPhone | null,
  now: number,
): { steps: SetupStep[]; ready: boolean } {
  const online = isComputerOnline(computer, now)
  const pluggedIn = phone !== null && isPhonePluggedIn(phone, now)
  const allowed = pluggedIn && phone.state === 'device'
  const checks: Record<SetupStepId, { done: boolean; problem?: boolean }> = {
    // Paired but silent means the app was closed or the PC is off.
    computer: { done: online, problem: computer?.paired === true && !online },
    plug: { done: pluggedIn },
    allow: { done: allowed },
    screen: {
      // Some phones do not tell; only a phone that says it is locked is held back.
      done: allowed && !!phone.health?.telemetryUpdatedAt && phone.health.screenLocked !== true,
      problem: phone?.health?.screenLocked === true,
    },
    control: { done: allowed && isPhoneControlled(phone), problem: phone !== null && didControlFail(phone) },
    accounts: { done: allowed && isSignedIn(phone) },
  }
  const order: SetupStepId[] = ['computer', 'plug', 'allow', 'screen', 'control', 'accounts']
  let blocked = false
  const steps = order.map((id): SetupStep => {
    const { done, problem } = checks[id]
    // A later step can only count once everything before it holds.
    if (blocked) return { id, status: 'waiting' }
    if (done) return { id, status: 'done' }
    blocked = true
    return { id, status: 'current', ...(problem ? { problem } : {}) }
  })
  return { steps, ready: !blocked }
}

/** The phone the guide is about: the one asked for, else the plugged-in one with the most left to do. */
export function pickSetupPhone(
  phones: readonly SetupPhone[],
  now: number,
  options: { phoneId?: string | null; finishedIds?: ReadonlySet<string> } = {},
): SetupPhone | null {
  const asked = phones.find((phone) => phone.id === options.phoneId)
  if (asked) return asked
  const plugged = phones.filter((phone) => isPhonePluggedIn(phone, now) && !options.finishedIds?.has(phone.id))
  return (
    plugged.find((phone) => phone.state === 'unauthorized') ??
    plugged.find((phone) => phoneNeedsSetup(phone)) ??
    plugged[0] ??
    null
  )
}
