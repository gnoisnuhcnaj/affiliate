import {
  DEVICE_SCHEDULE_BUFFER_MINUTES,
  findConflictingDeviceEntry,
  type DeviceCalendarBusyEntry,
} from './publication-scheduling'

export const WEEKLY_PLANNER_HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21] as const
export const WEEKLY_PLANNER_PLATFORM_ORDER = ['tiktok', 'instagram', 'facebook', 'shopee'] as const
export type WeeklyPlannerPlatform = (typeof WEEKLY_PLANNER_PLATFORM_ORDER)[number]

export interface WeeklyPlannerDay {
  date: string
  label: string
  shortLabel: string
  scheduledBlockCount: number
  scheduledItemCount: number
}

export interface WeeklyPlannerDevice {
  id: string
  name: string
  live: boolean
  batteryPercent: number | null
  freeStorageMb: number | null
  screenLocked: boolean | null
  slot1Username: string | null
  slot2Username: string | null
  sessionIssuesCount?: number
}

export interface WeeklyPlannerCellItem {
  id: string
  queueId: string | null
  jobKind: 'content_upload' | 'tiktok_cart' | 'mobile_comment'
  contentId: string
  contentCode: string | null
  platform: string
  scheduledAt: string
  wibMinute: string
  status: string
  isExecuting: boolean
}

export interface WeeklyPlannerHourBlock {
  deviceId: string
  date: string
  hour: number
  accountUsername: string
  slotNumber: 1 | 2 | null
  items: WeeklyPlannerCellItem[]
}

export interface WeeklyPlannerCandidate {
  contentId: string
  contentCode: string | null
  jenis: string
  label: string
  accountUsername: string | null
  deviceId: string | null
  deviceName: string | null
  slotNumber: 1 | 2 | null
  captionReady: boolean
  missingLinkCount: number
  pendingPlatforms: WeeklyPlannerPlatform[]
  skippedBrokenPlatforms?: Array<{ platform: WeeklyPlannerPlatform; reason: string }>
  ready: boolean
  notReadyReason: string | null
}

export interface MobileWeeklyPlannerResponse {
  startDate: string
  days: WeeklyPlannerDay[]
  devices: WeeklyPlannerDevice[]
  blocks: WeeklyPlannerHourBlock[]
  candidates: WeeklyPlannerCandidate[]
}

export interface SimulatedBatchPlatformSlot {
  platform: WeeklyPlannerPlatform
  scheduledAt: string
}

export interface SimulatedBatchItem {
  contentId: string
  contentCode: string | null
  label: string
  accountUsername: string
  deviceId: string
  deviceName: string
  slotNumber: 1 | 2 | null
  date: string
  hour: number
  blockStartAt: string
  platforms: SimulatedBatchPlatformSlot[]
}

export interface SkippedBatchItem {
  contentId: string
  contentCode: string | null
  reason: string
}

export interface WeeklyBatchSimulationResult {
  planned: SimulatedBatchItem[]
  skipped: SkippedBatchItem[]
}

const WIB_OFFSET_MS = 7 * 60 * 60_000
const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

export function normalizeWibDateKey(raw: string | null | undefined, fallbackDate: string): string {
  if (!raw || !DATE_KEY_PATTERN.test(raw)) return fallbackDate
  const [y, m, d] = raw.split('-').map(Number)
  const check = new Date(Date.UTC(y!, m! - 1, d!))
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m! - 1 || check.getUTCDate() !== d) {
    return fallbackDate
  }
  return raw
}

export function shiftWibDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number)
  const shifted = new Date(Date.UTC(y!, m! - 1, d! + deltaDays))
  return shifted.toISOString().slice(0, 10)
}

export function wibDateAndHourFromIso(iso: string): { date: string; hour: number; minute: string } | null {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return null
  const shifted = new Date(ms + WIB_OFFSET_MS)
  const date = shifted.toISOString().slice(0, 10)
  const hour = shifted.getUTCHours()
  const minute = String(shifted.getUTCMinutes()).padStart(2, '0')
  return { date, hour, minute }
}

function normalizeIdentity(value: string): string {
  return value.trim().replace(/^@+/, '').toLowerCase()
}

/**
 * Pure deterministic batch planner that distributes selected ready Content items
 * across each bound HP's free 1-hour account session blocks (`+00/+15/+30/+45` min
 * within each block), respecting:
 * - existing active uploads & delayed TikTok cart jobs on each HP,
 * - exclusive 1-hour cross-account blocks between Slot 1 and Slot 2,
 * - WIB operating hours (`startHour..endHour - 1`), and
 * - optional `maxBlocksPerAccountPerDay` daily pacing per account.
 */
export function simulateWeeklyBatchPlan(input: {
  candidates: readonly WeeklyPlannerCandidate[]
  selectedContentIds: readonly string[]
  existingBusyEntriesByDevice: Record<string, readonly DeviceCalendarBusyEntry[]>
  startDate: string
  startHour?: number
  endHour?: number
  maxBlocksPerAccountPerDay?: number
  maxHorizonDays?: number
  now?: number
}): WeeklyBatchSimulationResult {
  const now = input.now ?? Date.now()
  const minStartMs = now + 10 * 60_000
  const startHour = Math.max(8, Math.min(21, Math.trunc(input.startHour ?? 8)))
  const endHour = Math.max(startHour + 1, Math.min(22, Math.trunc(input.endHour ?? 22)))
  const maxPerDay = Math.max(0, Math.trunc(input.maxBlocksPerAccountPerDay ?? 2))
  const maxHorizonDays = Math.max(7, Math.min(21, Math.trunc(input.maxHorizonDays ?? 14)))
  const stepMs = DEVICE_SCHEDULE_BUFFER_MINUTES * 60_000

  const candidateById = new Map(input.candidates.map((c) => [c.contentId, c]))
  const workingBusy = new Map<string, DeviceCalendarBusyEntry[]>()
  const existingBlocksByAccountDay = new Map<string, Set<number>>()

  for (const [deviceId, entries] of Object.entries(input.existingBusyEntriesByDevice)) {
    workingBusy.set(deviceId, [...entries])
    for (const entry of entries) {
      const parts = wibDateAndHourFromIso(entry.scheduledAt)
      if (!parts) continue
      const key = `${deviceId}:${parts.date}:${normalizeIdentity(entry.accountUsername)}`
      const hours = existingBlocksByAccountDay.get(key) ?? new Set<number>()
      hours.add(parts.hour)
      existingBlocksByAccountDay.set(key, hours)
    }
  }

  const planned: SimulatedBatchItem[] = []
  const skipped: SkippedBatchItem[] = []
  const seenIds = new Set<string>()

  for (const rawId of input.selectedContentIds) {
    const contentId = rawId.trim()
    if (!contentId || seenIds.has(contentId)) continue
    seenIds.add(contentId)

    const candidate = candidateById.get(contentId)
    if (!candidate) {
      skipped.push({ contentId, contentCode: null, reason: 'Content tidak ditemukan di daftar kandidat' })
      continue
    }
    if (!candidate.ready || !candidate.deviceId || !candidate.accountUsername || candidate.pendingPlatforms.length === 0) {
      skipped.push({
        contentId: candidate.contentId,
        contentCode: candidate.contentCode,
        reason: candidate.notReadyReason ?? 'Content belum siap dijadwalkan',
      })
      continue
    }

    const identity = normalizeIdentity(candidate.accountUsername)
    const deviceEntries = workingBusy.get(candidate.deviceId) ?? []
    workingBusy.set(candidate.deviceId, deviceEntries)

    let placed: SimulatedBatchItem | null = null

    outer: for (let dayOffset = 0; dayOffset < maxHorizonDays; dayOffset += 1) {
      const date = shiftWibDateKey(input.startDate, dayOffset)
      const dayKey = `${candidate.deviceId}:${date}:${identity}`
      const usedHours = existingBlocksByAccountDay.get(dayKey) ?? new Set<number>()
      if (maxPerDay > 0 && usedHours.size >= maxPerDay) continue

      for (let hour = startHour; hour < endHour; hour += 1) {
        const hh = String(hour).padStart(2, '0')
        const blockStartMs = Date.parse(`${date}T${hh}:00:00+07:00`)
        if (!Number.isFinite(blockStartMs) || blockStartMs < minStartMs) continue

        // Ensure this 1-hour window is free for all pending platforms (+00/+15/+30/+45)
        // and does not collide with another block on the same hour for the same account.
        if (usedHours.has(hour)) continue

        let fits = true
        const subSlots: SimulatedBatchPlatformSlot[] = []
        for (let i = 0; i < candidate.pendingPlatforms.length; i += 1) {
          const platform = candidate.pendingPlatforms[i]!
          const subIso = new Date(blockStartMs + i * stepMs).toISOString()
          const conflict = findConflictingDeviceEntry(subIso, deviceEntries, undefined, {
            currentUsername: identity,
          })
          if (conflict) {
            fits = false
            break
          }
          subSlots.push({ platform, scheduledAt: subIso })
        }

        if (!fits) continue

        const blockStartIso = new Date(blockStartMs).toISOString()
        placed = {
          contentId: candidate.contentId,
          contentCode: candidate.contentCode,
          label: candidate.label,
          accountUsername: identity,
          deviceId: candidate.deviceId,
          deviceName: candidate.deviceName ?? 'HP Kantor',
          slotNumber: candidate.slotNumber,
          date,
          hour,
          blockStartAt: blockStartIso,
          platforms: subSlots,
        }

        for (const sub of subSlots) {
          deviceEntries.push({
            queueId: `planned:${candidate.contentId}:${sub.platform}`,
            contentId: candidate.contentId,
            contentCode: candidate.contentCode,
            accountId: `planned:${identity}`,
            accountUsername: identity,
            platform: sub.platform,
            scheduledAt: sub.scheduledAt,
            status: 'progress',
            jobKind: 'content_upload',
          })
        }
        usedHours.add(hour)
        existingBlocksByAccountDay.set(dayKey, usedHours)
        break outer
      }
    }

    if (placed) {
      planned.push(placed)
    } else {
      skipped.push({
        contentId: candidate.contentId,
        contentCode: candidate.contentCode,
        reason: `Tidak ada blok 1 jam kosong di ${candidate.deviceName ?? 'HP'} dalam ${maxHorizonDays} hari ke depan`,
      })
    }
  }

  return { planned, skipped }
}
