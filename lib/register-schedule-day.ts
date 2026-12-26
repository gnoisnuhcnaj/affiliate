import { businessDayKey } from './day-window'
import type { RegisterPlatform } from './register-publication-plan'

export type RegisterScheduleStatus = 'scheduled' | 'published' | 'failed' | 'check'

/** One Content on the phone this Akun posts from, whichever Akun owns it. */
export interface RegisterScheduleEntry {
  id: string
  contentCode: string
  thumbnailUrl: string | null
  accountName: string
  /** False when another Akun on the same phone takes the hour. */
  own: boolean
  at: string
  /** False when only the day was ever recorded, as many manual uploads are. */
  timeKnown: boolean
  status: RegisterScheduleStatus
  platforms: RegisterPlatform[]
}

export interface RegisterScheduleMonth {
  deviceName: string | null
  /** First free hour, computed by the server with the real scheduling rules. */
  nextSlot: string | null
  entries: RegisterScheduleEntry[]
}

export interface RegisterDaySlot {
  /** WIB clock hour, `HH:00`; null collects posts whose hour is unknown. */
  time: string | null
  startIso: string
  entries: RegisterScheduleEntry[]
}

const FIRST_HOUR = 8
const LAST_HOUR = 21
const HOUR_MS = 60 * 60_000
/** Matches the lead time `findNextAvailableDeviceSlot` keeps. */
const LEAD_MS = 10 * 60_000

/**
 * One row per WIB hour, because an Akun owns the phone for a whole hour.
 * Free hours that already passed are dropped; taken hours always stay, so a
 * past day reads as its posting history.
 */
export function buildRegisterDaySlots(
  entries: readonly RegisterScheduleEntry[],
  date: string,
  nowMs: number,
): RegisterDaySlot[] {
  const dayStart = Date.parse(`${date}T00:00:00+07:00`)
  if (!Number.isFinite(dayStart)) return []
  const sameDay = entries.filter((entry) => businessDayKey(entry.at) === date)
  const ofDay = sameDay.filter((entry) => entry.timeKnown)
  const undated = sameDay.filter((entry) => !entry.timeKnown)
  const hours = Array.from({ length: 24 }, (_, hour) => {
    const start = dayStart + hour * HOUR_MS
    return {
      hour,
      start,
      slot: {
        time: `${String(hour).padStart(2, '0')}:00`,
        startIso: new Date(start).toISOString(),
        entries: ofDay
          .filter((entry) => Date.parse(entry.at) >= start && Date.parse(entry.at) < start + HOUR_MS)
          .sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
      },
    }
  })
    .filter(
      ({ hour, start, slot }) =>
        slot.entries.length > 0 || (hour >= FIRST_HOUR && hour <= LAST_HOUR && start > nowMs + LEAD_MS),
    )
    .map(({ slot }) => slot)
  return undated.length > 0
    ? [{ time: null, startIso: new Date(dayStart).toISOString(), entries: undated }, ...hours]
    : hours
}
