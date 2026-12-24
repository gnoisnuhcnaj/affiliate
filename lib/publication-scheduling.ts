/** Convert one explicit-offset ISO timestamp to canonical UTC, only if future. */
export function normalizeFutureScheduledAt(value: unknown, now = Date.now()): string | null {
  if (typeof value !== 'string') return null
  const match = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.(\d{1,3}))?(Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.exec(value)
  if (!match) return null
  const [, yearText, monthText, dayText, , , , , zone] = match
  const year = Number(yearText)
  const month = Number(monthText)
  const day = Number(dayText)
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  if ((zone.startsWith('+14:') && zone !== '+14:00') || (zone.startsWith('-14:') && zone !== '-14:00')) return null
  const instant = Date.parse(value)
  if (!Number.isFinite(instant) || instant <= now) return null
  return new Date(instant).toISOString()
}

export const DEVICE_SCHEDULE_BUFFER_MINUTES = 15
export const DEVICE_ACCOUNT_BLOCK_MINUTES = 60
export const PRESET_WIB_SLOTS = [
  '08:00',
  '09:00',
  '10:00',
  '11:00',
  '13:00',
  '14:00',
  '15:00',
  '16:00',
  '18:00',
  '19:00',
  '20:00',
] as const

const ACTIVE_DEVICE_STAGE_STATUSES = new Set(['submitting', 'progress', 'unknown', 'scheduled', 'running'])
const WIB_OFFSET_MS = 7 * 60 * 60_000
const ACCOUNT_BLOCK_DURATION_MS = DEVICE_ACCOUNT_BLOCK_MINUTES * 60_000

function normalizeIdentity(value: string): string {
  return value.trim().replace(/^@+/, '').toLowerCase()
}

/**
 * Floor a UTC timestamp to the start of its WIB clock-hour (`HH:00:00+07:00`).
 * Account session blocks on a physical phone follow WIB clock hours so adjacent
 * hours (e.g. `@slot1` 09:00–10:00 vs `@slot2` 10:00–11:00) never falsely collide.
 */
function wibClockHourStartMs(utcMs: number): number {
  return (
    Math.floor((utcMs + WIB_OFFSET_MS) / ACCOUNT_BLOCK_DURATION_MS) * ACCOUNT_BLOCK_DURATION_MS -
    WIB_OFFSET_MS
  )
}

export interface PublicationCalendarAccount {
  id: string
  username: string
  /** Group key (or handle when ungrouped) that owns 1-hour blocks on a phone. */
  identity: string
  platform: string
}

export interface PublicationCalendarDevice {
  id: string
  name: string
  state: string
  lastSeenAt: string | null
  bridgeName: string
  slotNumber: 1 | 2
}

export interface PublicationCalendarEntry {
  queueId: string
  contentId: string
  contentCode: string | null
  scheduledAt: string
  status: string
  thumbnailUrl?: string | null
}

export interface DeviceCalendarBusyEntry {
  queueId: string
  contentId: string
  contentCode: string | null
  accountId: string
  accountUsername: string
  platform: string
  scheduledAt: string
  status: string
  jobKind?: 'content_upload' | 'tiktok_cart' | 'mobile_comment'
}

export interface DeviceAccountBlock {
  identityUsername: string
  startIso: string
  endIso: string
  startMs: number
  endMs: number
  entries: DeviceCalendarBusyEntry[]
}

export interface PublicationCalendarResponse {
  account: PublicationCalendarAccount
  entries: PublicationCalendarEntry[]
  device?: PublicationCalendarDevice
  deviceBusyEntries?: DeviceCalendarBusyEntry[]
}

/**
 * Group active scheduled/in-flight device entries belonging to the same account
 * identity into WIB clock-hour 1-hour account session blocks `[HH:00, HH+1:00)`.
 */
export function buildDeviceAccountBlocks(
  entries: readonly DeviceCalendarBusyEntry[],
): DeviceAccountBlock[] {
  const active = entries
    .filter((entry) => ACTIVE_DEVICE_STAGE_STATUSES.has(entry.status) && Number.isFinite(Date.parse(entry.scheduledAt)))
    .sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt))

  const blocks: DeviceAccountBlock[] = []

  for (const entry of active) {
    const identity = normalizeIdentity(entry.accountUsername)
    const entryMs = Date.parse(entry.scheduledAt)
    const blockStartMs = wibClockHourStartMs(entryMs)
    const blockEndMs = blockStartMs + ACCOUNT_BLOCK_DURATION_MS
    const existing = blocks.find(
      (block) =>
        block.identityUsername === identity &&
        block.startMs === blockStartMs,
    )
    if (existing) {
      existing.entries.push(entry)
    } else {
      blocks.push({
        identityUsername: identity,
        startIso: new Date(blockStartMs).toISOString(),
        endIso: new Date(blockEndMs).toISOString(),
        startMs: blockStartMs,
        endMs: blockEndMs,
        entries: [entry],
      })
    }
  }

  return blocks
}

/**
 * Find the first active scheduled/in-flight entry on the same physical device
 * that conflicts with `scheduledAtIso`:
 * - Always enforces `±bufferMinutes` (default 15m) between any two executions on the same HP.
 * - When `currentUsername` is supplied, also enforces exclusive 1-hour (`60m`) WIB clock-hour
 *   session blocks between DIFFERENT account identities so the HP never switches profiles mid-block,
 *   without falsely blocking sub-slots inside an adjacent preceding hour (e.g. `09:15..09:45` vs `10:00`).
 */
export function findConflictingDeviceEntry(
  scheduledAtIso: string,
  entries: readonly DeviceCalendarBusyEntry[],
  currentQueueId?: string,
  bufferMinutesOrOptions?: number | { bufferMinutes?: number; currentUsername?: string },
): DeviceCalendarBusyEntry | null {
  const targetMs = Date.parse(scheduledAtIso)
  if (!Number.isFinite(targetMs)) return null

  const bufferMinutes =
    typeof bufferMinutesOrOptions === 'number'
      ? bufferMinutesOrOptions
      : (bufferMinutesOrOptions?.bufferMinutes ?? DEVICE_SCHEDULE_BUFFER_MINUTES)
  const currentIdentity =
    typeof bufferMinutesOrOptions === 'object' && bufferMinutesOrOptions?.currentUsername
      ? normalizeIdentity(bufferMinutesOrOptions.currentUsername)
      : null

  const windowMs = bufferMinutes * 60_000
  const filtered = entries
    .filter((entry) => {
      if (currentQueueId && entry.queueId === currentQueueId) return false
      if (!ACTIVE_DEVICE_STAGE_STATUSES.has(entry.status)) return false
      return Number.isFinite(Date.parse(entry.scheduledAt))
    })
    .sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt))

  for (const entry of filtered) {
    const entryMs = Date.parse(entry.scheduledAt)
    if (Math.abs(targetMs - entryMs) < windowMs) return entry
  }

  if (currentIdentity) {
    const targetBlockStartMs = wibClockHourStartMs(targetMs)
    const targetEndMs = targetMs + windowMs
    const blocks = buildDeviceAccountBlocks(filtered)
    for (const block of blocks) {
      if (block.identityUsername === currentIdentity) continue
      // Enforce same WIB clock-hour exclusivity plus half-open interval overlap
      // `[targetMs, targetMs + windowMs)` vs `[block.startMs, block.endMs)`.
      if (
        targetBlockStartMs === block.startMs ||
        (targetMs < block.endMs && targetEndMs > block.startMs)
      ) {
        return block.entries[0] ?? null
      }
    }
  }

  return null
}

/**
 * Pick the earliest collision-free future WIB timestamp (UTC ISO string) for `identityUsername`
 * on a physical device.
 *
 * - When `requireFullHourBlock` is true (e.g. "Jadwalkan Semua Platform"), finds a clean
 *   1-hour block where `+0m`, `+15m`, `+30m`, and `+45m` are all free.
 * - When `entriesBySubSlot` is provided, checks each sub-slot against its corresponding device's
 *   active entries so multi-device identities find a clean block across all involved phones.
 * - Otherwise prefers an open 15m sub-slot inside `identityUsername`'s own existing 1-hour
 *   block or the next free hourly boundary between 08:00 and 21:45 WIB.
 */
export function findNextAvailableDeviceSlot(
  entries: readonly DeviceCalendarBusyEntry[],
  identityUsername: string,
  options?: {
    afterMs?: number
    currentQueueId?: string
    requireFullHourBlock?: boolean
    subSlotCount?: number
    entriesBySubSlot?: readonly (readonly DeviceCalendarBusyEntry[])[]
  },
): string {
  const afterMs = (options?.afterMs ?? Date.now()) + 10 * 60_000
  const stepMs = DEVICE_SCHEDULE_BUFFER_MINUTES * 60_000
  const hasPerSubSlotEntries = Boolean(options?.entriesBySubSlot && options.entriesBySubSlot.length > 0)
  const subSlots = hasPerSubSlotEntries
    ? options!.entriesBySubSlot!.length
    : options?.requireFullHourBlock
      ? Math.max(1, options.subSlotCount ?? 4)
      : 1

  // Round up to the next 15-minute boundary in WIB.
  const firstWibMs = Math.ceil((afterMs + WIB_OFFSET_MS) / stepMs) * stepMs

  for (let offset = 0; offset < 14 * 96; offset += 1) {
    const wibMs = firstWibMs + offset * stepMs
    const wibDate = new Date(wibMs)
    const hour = wibDate.getUTCHours()
    const minute = wibDate.getUTCMinutes()

    if (hour < 8 || hour >= 22) continue
    if (options?.requireFullHourBlock && minute !== 0) continue

    const utcMs = wibMs - WIB_OFFSET_MS
    if (utcMs <= afterMs - 5 * 60_000) continue

    let valid = true
    for (let i = 0; i < subSlots; i += 1) {
      const candidateIso = new Date(utcMs + i * stepMs).toISOString()
      const slotEntries = hasPerSubSlotEntries ? (options!.entriesBySubSlot![i] ?? entries) : entries
      const conflict = findConflictingDeviceEntry(candidateIso, slotEntries, options?.currentQueueId, {
        currentUsername: identityUsername,
      })
      if (conflict) {
        valid = false
        break
      }
    }
    if (valid) return new Date(utcMs).toISOString()
  }

  // Fallback 15 days out at 09:00 WIB if completely saturated.
  const fallbackDay = new Date(afterMs + 15 * 24 * 60 * 60_000 + WIB_OFFSET_MS)
  const y = fallbackDay.getUTCFullYear()
  const m = String(fallbackDay.getUTCMonth() + 1).padStart(2, '0')
  const d = String(fallbackDay.getUTCDate()).padStart(2, '0')
  return new Date(`${y}-${m}-${d}T09:00:00+07:00`).toISOString()
}

/** UTC bounds for a WIB calendar month; end is exclusive. */
export function publicationCalendarMonthRange(month: string): { start: string; end: string } | null {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month)
  if (!match) return null
  const year = Number(match[1])
  const monthNumber = Number(match[2])
  const nextYear = monthNumber === 12 ? year + 1 : year
  const nextMonth = monthNumber === 12 ? 1 : monthNumber + 1
  const start = new Date(`${match[1]}-${match[2]}-01T00:00:00+07:00`)
  const end = new Date(`${String(nextYear).padStart(4, '0')}-${String(nextMonth).padStart(2, '0')}-01T00:00:00+07:00`)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null
  return { start: start.toISOString(), end: end.toISOString() }
}
