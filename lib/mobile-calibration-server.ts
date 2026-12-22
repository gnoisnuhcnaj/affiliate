import 'server-only'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { appSettings, mobileDeviceExecutionLogs } from '@/db/schema'
import {
  CALIBRATION_PLATFORMS,
  CALIBRATION_PLATFORM_SCHEMA,
  CALIBRATION_ROLES,
  CALIBRATION_ROLE_DESCRIPTIONS,
  CALIBRATION_ROLE_SCHEMA,
  countActiveCalibrationOverrides,
  createEmptyMobileCalibrationConfig,
  mobileCalibrationConfigSchema,
  platformCalibrationBehaviorSchema,
  platformCalibrationOverridesSchema,
  platformCalibrationRolesSchema,
  type CalibrationPlatform,
  type CalibrationRole,
  type MobileCalibrationConfig,
  type PlatformCalibrationBehavior,
  type PlatformCalibrationOverrides,
  type PlatformCalibrationRoles,
} from '@/connector/protocol/mobile-calibration'
import {
  detectScreenLocked,
  diagnosePlatformScreenElements,
  extractActiveProfileHandle,
  extractPostMetricsFromElements,
  parseScreenElements,
  PLATFORM_PACKAGE_CANDIDATES,
} from '@/connector/core/mobile-platform-uploader'
import { queueDeviceAccountCheck } from './workspaces/device-account-slots'

export const MOBILE_CALIBRATION_SETTING_KEY = 'mobile_calibration_config_v1'

export async function getMobileCalibrationConfig(db: DbConnection): Promise<MobileCalibrationConfig> {
  const rows = await db
    .select({ value: appSettings.value })
    .from(appSettings)
    .where(eq(appSettings.key, MOBILE_CALIBRATION_SETTING_KEY))
    .limit(1)
  const raw = rows[0]?.value
  if (!raw) return createEmptyMobileCalibrationConfig()
  try {
    const parsed = mobileCalibrationConfigSchema.safeParse(JSON.parse(raw))
    return parsed.success ? parsed.data : createEmptyMobileCalibrationConfig()
  } catch {
    return createEmptyMobileCalibrationConfig()
  }
}

async function saveMobileCalibrationConfig(
  db: DbConnection,
  config: MobileCalibrationConfig,
  nowIso: string,
): Promise<MobileCalibrationConfig> {
  const validated = mobileCalibrationConfigSchema.parse({
    ...config,
    updatedAt: nowIso,
  })
  const serialized = JSON.stringify(validated)
  await db
    .insert(appSettings)
    .values({
      key: MOBILE_CALIBRATION_SETTING_KEY,
      value: serialized,
      updatedAt: nowIso,
    })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: {
        value: serialized,
        updatedAt: nowIso,
      },
    })
  return validated
}

export interface RecentMobileFailureSummary {
  id: string
  deviceId: string
  deviceName: string
  platform: string
  jobKind: string
  accountUsername: string
  outcome: string
  failureCode: string | null
  failureMessage: string | null
  failureScreenshotKey: string | null
  finishedAt: string
}

export async function getMobileCalibrationOverview(
  db: DbConnection,
  workspaceId?: string | null,
): Promise<{
  calibration: MobileCalibrationConfig
  summary: ReturnType<typeof countActiveCalibrationOverrides>
  defaultPackages: typeof PLATFORM_PACKAGE_CANDIDATES
  roleGuide: Record<CalibrationRole, string>
  recentFailures: RecentMobileFailureSummary[]
}> {
  const calibration = await getMobileCalibrationConfig(db)
  const summary = countActiveCalibrationOverrides(calibration)
  let recentFailures: RecentMobileFailureSummary[] = []

  if (workspaceId) {
    recentFailures = await db
      .select({
        id: mobileDeviceExecutionLogs.id,
        deviceId: mobileDeviceExecutionLogs.deviceId,
        deviceName: mobileDeviceExecutionLogs.deviceName,
        platform: mobileDeviceExecutionLogs.platform,
        jobKind: mobileDeviceExecutionLogs.jobKind,
        accountUsername: mobileDeviceExecutionLogs.accountUsername,
        outcome: mobileDeviceExecutionLogs.outcome,
        failureCode: mobileDeviceExecutionLogs.failureCode,
        failureMessage: mobileDeviceExecutionLogs.failureMessage,
        failureScreenshotKey: mobileDeviceExecutionLogs.failureScreenshotKey,
        finishedAt: mobileDeviceExecutionLogs.finishedAt,
      })
      .from(mobileDeviceExecutionLogs)
      .where(
        and(
          eq(mobileDeviceExecutionLogs.workspaceId, workspaceId),
          inArray(mobileDeviceExecutionLogs.outcome, ['failed', 'uncertain']),
        ),
      )
      .orderBy(desc(mobileDeviceExecutionLogs.finishedAt))
      .limit(10)
  }

  return {
    calibration,
    summary,
    defaultPackages: PLATFORM_PACKAGE_CANDIDATES,
    roleGuide: CALIBRATION_ROLE_DESCRIPTIONS,
    recentFailures,
  }
}

export const updateMobileCalibrationInputSchema = z.strictObject({
  platform: CALIBRATION_PLATFORM_SCHEMA,
  mode: z.enum(['merge', 'replace']).default('merge'),
  packageNames: platformCalibrationOverridesSchema.shape.packageNames,
  roles: platformCalibrationRolesSchema.optional(),
  behavior: platformCalibrationBehaviorSchema.optional(),
  notes: z.string().trim().max(500).optional(),
  updatedBy: z.string().trim().max(120).optional(),
  triggerAccountCheck: z.boolean().optional(),
  deviceId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,100}$/)
    .optional(),
})

export type UpdateMobileCalibrationInput = z.infer<typeof updateMobileCalibrationInputSchema>

function dedupeStrings(values: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of values) {
    const trimmed = item.trim()
    if (!trimmed) continue
    const key = trimmed.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(trimmed)
  }
  return out
}

function mergePlatformOverrides(
  existing: PlatformCalibrationOverrides | undefined,
  incoming: {
    packageNames?: string[]
    roles?: PlatformCalibrationRoles
    behavior?: PlatformCalibrationBehavior
    notes?: string
  },
  mode: 'merge' | 'replace',
  nowIso: string,
  updatedBy?: string,
): PlatformCalibrationOverrides {
  const baseRoles: PlatformCalibrationRoles = mode === 'merge' ? { ...(existing?.roles ?? {}) } : {}
  if (incoming.roles) {
    for (const role of CALIBRATION_ROLES) {
      const nextList = incoming.roles[role]
      if (nextList === undefined) continue
      if (nextList.length === 0) {
        delete baseRoles[role]
        continue
      }
      if (mode === 'merge') {
        const merged = dedupeStrings([...nextList, ...(baseRoles[role] ?? [])]).slice(0, 12)
        baseRoles[role] = merged
      } else {
        baseRoles[role] = dedupeStrings(nextList).slice(0, 12)
      }
    }
  }

  const nextPackages =
    incoming.packageNames !== undefined
      ? incoming.packageNames.length === 0
        ? undefined
        : mode === 'merge'
          ? dedupeStrings([...incoming.packageNames, ...(existing?.packageNames ?? [])]).slice(0, 6)
          : dedupeStrings(incoming.packageNames).slice(0, 6)
      : mode === 'merge'
        ? existing?.packageNames
        : undefined

  const cleanedRoles: PlatformCalibrationRoles = {}
  for (const role of CALIBRATION_ROLES) {
    const list = baseRoles[role]
    if (list && list.length > 0) cleanedRoles[role] = list
  }

  const mergedBehavior: PlatformCalibrationBehavior =
    mode === 'merge'
      ? { ...(existing?.behavior ?? {}), ...(incoming.behavior ?? {}) }
      : { ...(incoming.behavior ?? {}) }
  const hasBehavior = Object.values(mergedBehavior).some((value) => value !== undefined)

  return platformCalibrationOverridesSchema.parse({
    ...(nextPackages && nextPackages.length > 0 ? { packageNames: nextPackages } : {}),
    ...(Object.keys(cleanedRoles).length > 0 ? { roles: cleanedRoles } : {}),
    ...(hasBehavior ? { behavior: mergedBehavior } : {}),
    ...(incoming.notes !== undefined
      ? incoming.notes
        ? { notes: incoming.notes }
        : {}
      : mode === 'merge' && existing?.notes
        ? { notes: existing.notes }
        : {}),
    updatedAt: nowIso,
    ...(updatedBy ? { updatedBy } : existing?.updatedBy ? { updatedBy: existing.updatedBy } : {}),
  })
}

function hasPlatformBehavior(behavior?: PlatformCalibrationBehavior): boolean {
  return Boolean(behavior && Object.values(behavior).some((value) => value !== undefined))
}

export async function updateMobileCalibrationPlatform(
  db: DbConnection,
  rawInput: unknown,
  options?: { workspaceId?: string | null; now?: number },
): Promise<{
  ok: true
  calibration: MobileCalibrationConfig
  summary: ReturnType<typeof countActiveCalibrationOverrides>
  queuedDeviceIds: string[]
}> {
  const input = updateMobileCalibrationInputSchema.parse(rawInput)
  const now = options?.now ?? Date.now()
  const nowIso = new Date(now).toISOString()

  const saved = await db.transaction(async (transaction) => {
    const tx = transaction as DbConnection
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`app-settings:${MOBILE_CALIBRATION_SETTING_KEY}`}))`,
    )
    const current = await getMobileCalibrationConfig(tx)
    const existingPlatform = Object.hasOwn(current.platforms, input.platform)
      ? current.platforms[input.platform]
      : undefined

    const mergedPlatform = mergePlatformOverrides(
      existingPlatform,
      {
        packageNames: input.packageNames,
        roles: input.roles,
        behavior: input.behavior,
        notes: input.notes,
      },
      input.mode,
      nowIso,
      input.updatedBy,
    )

    const nextPlatforms = { ...current.platforms }
    if (
      !mergedPlatform.packageNames?.length &&
      !mergedPlatform.roles &&
      !hasPlatformBehavior(mergedPlatform.behavior) &&
      !mergedPlatform.notes?.trim()
    ) {
      delete nextPlatforms[input.platform]
    } else {
      nextPlatforms[input.platform] = mergedPlatform
    }

    return saveMobileCalibrationConfig(
      tx,
      {
        version: current.version + 1,
        updatedAt: nowIso,
        platforms: nextPlatforms,
      },
      nowIso,
    )
  })

  let queuedDeviceIds: string[] = []
  if (input.triggerAccountCheck && options?.workspaceId) {
    const queued = await queueDeviceAccountCheck(db, options.workspaceId, {
      ...(input.deviceId ? { deviceId: input.deviceId } : {}),
      now,
    }).catch(() => null)
    if (queued) queuedDeviceIds = queued.queuedDeviceIds
  }

  return {
    ok: true,
    calibration: saved,
    summary: countActiveCalibrationOverrides(saved),
    queuedDeviceIds,
  }
}

export const resetMobileCalibrationInputSchema = z.strictObject({
  platform: z.union([CALIBRATION_PLATFORM_SCHEMA, z.literal('all')]),
  role: CALIBRATION_ROLE_SCHEMA.optional(),
})

export async function resetMobileCalibrationPlatform(
  db: DbConnection,
  rawInput: unknown,
  now = Date.now(),
): Promise<{
  ok: true
  calibration: MobileCalibrationConfig
  summary: ReturnType<typeof countActiveCalibrationOverrides>
}> {
  const input = resetMobileCalibrationInputSchema.parse(rawInput)
  const nowIso = new Date(now).toISOString()

  const saved = await db.transaction(async (transaction) => {
    const tx = transaction as DbConnection
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`app-settings:${MOBILE_CALIBRATION_SETTING_KEY}`}))`,
    )
    const current = await getMobileCalibrationConfig(tx)

    const nextPlatforms = { ...current.platforms }
    if (input.platform === 'all') {
      for (const p of CALIBRATION_PLATFORMS) {
        delete nextPlatforms[p]
      }
    } else if (input.role) {
      const entry = Object.hasOwn(nextPlatforms, input.platform)
        ? nextPlatforms[input.platform]
        : undefined
      if (entry?.roles) {
        const nextRoles = { ...entry.roles }
        delete nextRoles[input.role]
        const hasRoles = Object.keys(nextRoles).length > 0
        if (
          !hasRoles &&
          !entry.packageNames?.length &&
          !hasPlatformBehavior(entry.behavior) &&
          !entry.notes?.trim()
        ) {
          delete nextPlatforms[input.platform]
        } else {
          const updatedEntry: PlatformCalibrationOverrides = {
            ...entry,
            updatedAt: nowIso,
          }
          if (hasRoles) {
            updatedEntry.roles = nextRoles
          } else {
            delete updatedEntry.roles
          }
          nextPlatforms[input.platform] = updatedEntry
        }
      }
    } else {
      delete nextPlatforms[input.platform]
    }

    return saveMobileCalibrationConfig(
      tx,
      {
        version: current.version + 1,
        updatedAt: nowIso,
        platforms: nextPlatforms,
      },
      nowIso,
    )
  })

  return {
    ok: true,
    calibration: saved,
    summary: countActiveCalibrationOverrides(saved),
  }
}

export const diagnoseScreenInputSchema = z.strictObject({
  platform: CALIBRATION_PLATFORM_SCHEMA,
  elementsText: z.string().min(1).max(300_000),
  candidateRoles: platformCalibrationRolesSchema.optional(),
  mode: z.enum(['merge', 'replace']).default('merge'),
})

export async function diagnoseScreenWithCalibration(
  db: DbConnection,
  rawInput: unknown,
): Promise<{
  platform: CalibrationPlatform
  elementCount: number
  screenLockedDetected: boolean
  detectedHandle: string | null
  detectedMetrics: Record<string, number>
  matchedRoles: ReturnType<typeof diagnosePlatformScreenElements>['matchedRoles']
  sampleInteractiveElements: Array<{
    ref?: string
    type: string
    text: string
    label: string
    identifier: string
  }>
}> {
  const input = diagnoseScreenInputSchema.parse(rawInput)
  const current = await getMobileCalibrationConfig(db)
  const effectiveConfig: MobileCalibrationConfig = input.candidateRoles
    ? {
        ...current,
        platforms: {
          ...current.platforms,
          [input.platform]: mergePlatformOverrides(
            Object.hasOwn(current.platforms, input.platform)
              ? current.platforms[input.platform]
              : undefined,
            { roles: input.candidateRoles },
            input.mode,
            new Date().toISOString(),
          ),
        },
      }
    : current

  const elements = parseScreenElements(input.elementsText)
  const diagnostic = diagnosePlatformScreenElements(
    input.elementsText,
    input.platform,
    effectiveConfig,
  )
  const detectedHandle = extractActiveProfileHandle(elements, input.platform, effectiveConfig)
  const detectedMetrics: Record<string, number> =
    input.platform === 'tiktok' || input.platform === 'instagram'
      ? (extractPostMetricsFromElements(elements, input.platform, effectiveConfig) as Record<
          string,
          number
        >)
      : {}

  const sampleInteractiveElements = elements
    .filter((el) => !el.disabled && (el.text || el.label || el.identifier))
    .slice(0, 40)
    .map((el) => ({
      ...(el.ref ? { ref: el.ref } : {}),
      type: el.type,
      text: el.text.slice(0, 80),
      label: el.label.slice(0, 80),
      identifier: el.identifier.slice(0, 120),
    }))

  return {
    platform: input.platform,
    elementCount: diagnostic.elementCount,
    screenLockedDetected: detectScreenLocked(elements),
    detectedHandle,
    detectedMetrics,
    matchedRoles: diagnostic.matchedRoles,
    sampleInteractiveElements,
  }
}
