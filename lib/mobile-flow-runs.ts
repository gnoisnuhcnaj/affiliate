import 'server-only'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { and, asc, eq, gte, inArray, isNull, lt } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { mobileFlowRuns, mobileFlows, unggahans, workspaceBridges, workspaceDevices } from '@/db/schema'
import {
  canFlowReachPost,
  type ClaimedFlowRun,
  type CompleteFlowRunInput,
  type ReportFlowStepInput,
} from '@/connector/protocol/mobile-flow'
import { recordSnapshot } from './api-unggahan-metrics'
import { decodeFailureScreenshot, privateMobileScreenshotObjectKey } from './mobile-failure-screenshot'
import {
  applyStepUpdate,
  findUpcomingUploads,
  listPhonePosts,
  listPhonesInCalibration,
  RUN_SILENT_MS,
  waitingSteps,
  type PhonePost,
} from './mobile-flows'
import { objectStorageConfigured, uploadPhoto } from './r2'
import type { VerifiedBridgeScope } from './workspaces/device-jobs'
import { WorkspaceAccessError, WorkspaceConflictError } from './workspaces/errors'

const HOUR_MS = 60 * 60_000
const DAY_MS = 24 * HOUR_MS
/** A test nobody picked up is dropped, so an office PC switched on later does not act on it. */
const TEST_MAX_WAIT_MS = 30 * 60_000
/** One miss can be a slow phone or a post that was taken down; repeated misses are the screen. */
export const BROKEN_AFTER_FAILURES = 3
const READ_MAX_AGE_MS = 30 * DAY_MS
const READ_FRESH_AGE_MS = 7 * DAY_MS
const READ_FRESH_EVERY_MS = 6 * HOUR_MS
const READ_OLDER_EVERY_MS = DAY_MS
const READ_RETRY_MS = 3 * HOUR_MS
const REFRESH_RETRY_MS = 60_000

type RunRow = typeof mobileFlowRuns.$inferSelect

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

async function requireLiveBridge(db: DbConnection, scope: VerifiedBridgeScope): Promise<void> {
  const [bridge] = await db
    .select({ generation: workspaceBridges.generation, revokedAt: workspaceBridges.revokedAt })
    .from(workspaceBridges)
    .where(and(eq(workspaceBridges.id, scope.bridgeId), eq(workspaceBridges.workspaceId, scope.workspaceId)))
    .limit(1)
  if (!bridge || bridge.revokedAt || bridge.generation !== scope.generation) {
    throw new WorkspaceAccessError('Credential bridge tidak lagi berlaku')
  }
}

/** Lower is sooner; null means this post does not need a reading now. */
function readingPriority(entry: PhonePost, now: number): number | null {
  const since = (value: string | null) => {
    const ms = value ? Date.parse(value) : Number.NaN
    return Number.isFinite(ms) ? now - ms : Number.POSITIVE_INFINITY
  }
  const sinceAttempt = since(entry.attemptedAt)
  if (entry.refreshQueued) return sinceAttempt >= REFRESH_RETRY_MS ? 0 : null
  if (sinceAttempt < READ_RETRY_MS) return null
  const age = since(entry.uploadedAt)
  if (age > READ_MAX_AGE_MS) return null
  const every = age <= READ_FRESH_AGE_MS ? READ_FRESH_EVERY_MS : READ_OLDER_EVERY_MS
  return since(entry.measuredAt) >= every ? 1 : null
}

/** Closes runs whose connector vanished, so a phone never stays "busy testing" forever. */
async function closeSilentRuns(db: DbConnection, deviceIds: readonly string[], now: number): Promise<void> {
  const nowIso = new Date(now).toISOString()
  const silent = and(
    inArray(mobileFlowRuns.deviceId, [...deviceIds]),
    eq(mobileFlowRuns.status, 'running'),
    lt(mobileFlowRuns.updatedAt, new Date(now - RUN_SILENT_MS).toISOString()),
  )
  await db
    .update(mobileFlowRuns)
    .set({
      status: 'failed',
      message: 'Koneksi ke PC kantor terputus di tengah uji. Coba uji lagi.',
      claimTokenHash: null,
      finishedAt: nowIso,
      updatedAt: nowIso,
    })
    .where(and(silent, eq(mobileFlowRuns.mode, 'test')))
  await db.delete(mobileFlowRuns).where(and(silent, eq(mobileFlowRuns.mode, 'live')))
}

/** Hands idle phones their next flow: a waiting test first, otherwise one scheduled reading. */
export async function pollDueFlowRuns(
  db: DbConnection,
  scope: VerifiedBridgeScope,
  idleSerials: readonly string[],
  now = Date.now(),
): Promise<ClaimedFlowRun[]> {
  if (idleSerials.length === 0) return []
  await requireLiveBridge(db, scope)
  const devices = (
    await db
      .select()
      .from(workspaceDevices)
      .where(
        and(
          eq(workspaceDevices.workspaceId, scope.workspaceId),
          eq(workspaceDevices.bridgeId, scope.bridgeId),
          inArray(workspaceDevices.serial, [...new Set(idleSerials)]),
        ),
      )
  ).filter(
    (device) =>
      device.state === 'device' &&
      device.activeJobId === null &&
      device.screenLocked !== true &&
      (device.batteryPercent === null || device.batteryPercent >= 20),
  )
  if (devices.length === 0) return []
  await closeSilentRuns(db, devices.map((device) => device.id), now)

  const upcoming = await findUpcomingUploads(db, devices.map((device) => device.id), now)
  const free = devices.filter((device) => !upcoming.has(device.id))
  if (free.length === 0) return []
  const freeIds = free.map((device) => device.id)
  const learning = await listPhonesInCalibration(db, freeIds, now)

  const [tests, activeFlows] = await Promise.all([
    db
      .select({ run: mobileFlowRuns, flow: mobileFlows })
      .from(mobileFlowRuns)
      .innerJoin(mobileFlows, eq(mobileFlows.id, mobileFlowRuns.flowId))
      .where(
        and(
          eq(mobileFlowRuns.workspaceId, scope.workspaceId),
          inArray(mobileFlowRuns.deviceId, freeIds),
          eq(mobileFlowRuns.mode, 'test'),
          eq(mobileFlowRuns.status, 'queued'),
          gte(mobileFlowRuns.createdAt, new Date(now - TEST_MAX_WAIT_MS).toISOString()),
        ),
      )
      .orderBy(asc(mobileFlowRuns.createdAt)),
    db
      .select()
      .from(mobileFlows)
      .where(
        and(
          eq(mobileFlows.workspaceId, scope.workspaceId),
          inArray(mobileFlows.deviceId, freeIds),
          eq(mobileFlows.status, 'active'),
          isNull(mobileFlows.brokenAt),
        ),
      ),
  ])

  const postsByPlatform = new Map<string, PhonePost[]>()
  const platforms = new Set([...tests.map(({ flow }) => flow.platform), ...activeFlows.map((flow) => flow.platform)])
  for (const platform of platforms) {
    postsByPlatform.set(
      platform,
      await listPhonePosts(db, scope.workspaceId, freeIds, platform as ClaimedFlowRun['platform']),
    )
  }

  const claimed: ClaimedFlowRun[] = []
  const nowIso = new Date(now).toISOString()
  for (const device of free) {
    const waiting = tests.find(({ run }) => run.deviceId === device.id)
    const claimToken = randomBytes(32).toString('base64url')
    const base = { deviceName: device.name, deviceSerial: device.serial, claimToken }
    if (waiting) {
      const { run, flow } = waiting
      const entry = postsByPlatform
        .get(flow.platform)
        ?.find((candidate) => candidate.post.unggahanId === run.unggahanId)
      const [won] = await db
        .update(mobileFlowRuns)
        .set(
          entry
            ? { status: 'running', claimTokenHash: hashToken(claimToken), updatedAt: nowIso }
            : {
                status: 'failed',
                message: 'Postingan contoh sudah tidak tersedia. Coba uji lagi.',
                finishedAt: nowIso,
                updatedAt: nowIso,
              },
        )
        .where(and(eq(mobileFlowRuns.id, run.id), eq(mobileFlowRuns.status, 'queued')))
        .returning()
      if (!won || !entry) continue
      claimed.push({
        ...base,
        runId: run.id,
        mode: 'test',
        platform: flow.platform as ClaimedFlowRun['platform'],
        kind: flow.kind as ClaimedFlowRun['kind'],
        steps: flow.steps,
        post: entry.post,
      })
      continue
    }

    if (learning.has(device.id)) continue
    const due = activeFlows
      .filter((flow) => flow.deviceId === device.id)
      .flatMap((flow) =>
        (postsByPlatform.get(flow.platform) ?? []).flatMap((entry) => {
          const priority = entry.deviceId === device.id ? readingPriority(entry, now) : null
          return priority !== null && canFlowReachPost(flow.steps, entry.post) ? [{ flow, entry, priority }] : []
        }),
      )
      .sort(
        (a, b) =>
          a.priority - b.priority || (a.entry.measuredAt ?? '').localeCompare(b.entry.measuredAt ?? ''),
      )[0]
    if (!due) continue
    const runId = nanoid()
    await db.transaction(async (tx) => {
      await tx.insert(mobileFlowRuns).values({
        id: runId,
        workspaceId: scope.workspaceId,
        deviceId: device.id,
        platform: due.flow.platform,
        kind: due.flow.kind,
        flowId: due.flow.id,
        mode: 'live',
        status: 'running',
        steps: waitingSteps(due.flow.steps),
        unggahanId: due.entry.post.unggahanId,
        claimTokenHash: hashToken(claimToken),
        actor: 'jadwal',
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      // Both flags must read 'queued' for recordSnapshot to accept the reading as finished.
      await tx
        .update(unggahans)
        .set({ lastSyncAttemptAt: nowIso, lastSyncStatus: 'queued', refreshStatus: 'queued', lastSyncError: null })
        .where(eq(unggahans.id, due.entry.post.unggahanId))
    })
    claimed.push({
      ...base,
      runId,
      mode: 'live',
      platform: due.flow.platform as ClaimedFlowRun['platform'],
      kind: due.flow.kind as ClaimedFlowRun['kind'],
      steps: due.flow.steps,
      post: due.entry.post,
    })
  }
  return claimed
}

async function requireClaimedRun(
  tx: DbConnection,
  scope: VerifiedBridgeScope,
  claim: { runId: string; deviceSerial: string; claimToken: string },
): Promise<RunRow> {
  await requireLiveBridge(tx, scope)
  const [run] = await tx
    .select()
    .from(mobileFlowRuns)
    .where(and(eq(mobileFlowRuns.workspaceId, scope.workspaceId), eq(mobileFlowRuns.id, claim.runId)))
    .limit(1)
    .for('update')
  const [device] = run
    ? await tx
        .select({ serial: workspaceDevices.serial })
        .from(workspaceDevices)
        .where(and(eq(workspaceDevices.id, run.deviceId), eq(workspaceDevices.bridgeId, scope.bridgeId)))
        .limit(1)
    : []
  const expected = Buffer.from(run?.claimTokenHash ?? '')
  const given = Buffer.from(hashToken(claim.claimToken))
  if (
    !run ||
    run.status !== 'running' ||
    device?.serial !== claim.deviceSerial ||
    expected.length !== given.length ||
    !timingSafeEqual(expected, given)
  ) {
    throw new WorkspaceConflictError('Uji alur ini sudah tidak berlaku')
  }
  return run
}

/** Live progress of a test, shown on the website while the phone is moving. */
export async function reportConnectorFlowStep(
  db: DbConnection,
  scope: VerifiedBridgeScope,
  input: ReportFlowStepInput,
  now = Date.now(),
): Promise<void> {
  await db.transaction(async (transaction) => {
    const tx = transaction as DbConnection
    const run = await requireClaimedRun(tx, scope, input)
    const at = new Date(now).toISOString()
    if (!run.steps.some((step) => step.id === input.stepId)) return
    await tx
      .update(mobileFlowRuns)
      .set({
        steps: applyStepUpdate(run.steps, {
          id: input.stepId,
          status: input.status,
          message: input.message,
          at,
        }),
        updatedAt: at,
      })
      .where(eq(mobileFlowRuns.id, run.id))
  })
}

async function storeFailureScreenshot(
  input: CompleteFlowRunInput,
  storage?: {
    storageReady?: () => boolean
    storeScreenshot?: (key: string, bytes: Uint8Array, contentType: string) => Promise<void>
  },
): Promise<string | null> {
  if (input.ok || !input.failureScreenshotBase64) return null
  if (!(storage?.storageReady ?? objectStorageConfigured)()) return null
  try {
    const decoded = decodeFailureScreenshot(input.failureScreenshotBase64)
    const key = privateMobileScreenshotObjectKey(nanoid(), decoded.ext)
    await (storage?.storeScreenshot ?? uploadPhoto)(key, decoded.bytes, decoded.contentType)
    return key
  } catch (error) {
    // The step result matters more than its picture.
    console.warn('Gagal menyimpan screenshot uji alur HP:', error)
    return null
  }
}

/** A post that was taken down fails forever, so one post alone never condemns the whole flow. */
async function failsAcrossPosts(tx: DbConnection, flow: typeof mobileFlows.$inferSelect, now: number): Promise<boolean> {
  const [failedRuns, posts] = await Promise.all([
    tx
      .select({ unggahanId: mobileFlowRuns.unggahanId })
      .from(mobileFlowRuns)
      .where(
        and(
          eq(mobileFlowRuns.flowId, flow.id),
          eq(mobileFlowRuns.mode, 'live'),
          eq(mobileFlowRuns.status, 'failed'),
        ),
      ),
    listPhonePosts(tx, flow.workspaceId, [flow.deviceId], flow.platform as ClaimedFlowRun['platform']),
  ])
  const readable = posts.filter(
    (entry) => now - Date.parse(entry.uploadedAt) <= READ_MAX_AGE_MS && canFlowReachPost(flow.steps, entry.post),
  )
  return new Set(failedRuns.map((run) => run.unggahanId)).size >= Math.min(2, readable.length)
}

/** Books the outcome of a test or a scheduled reading, and flags the step that stopped matching. */
export async function completeFlowRun(
  db: DbConnection,
  scope: VerifiedBridgeScope,
  input: CompleteFlowRunInput,
  now = Date.now(),
  storage?: Parameters<typeof storeFailureScreenshot>[1],
): Promise<void> {
  // Reject a stale claim before spending storage on its screenshot.
  await db.transaction((tx) => requireClaimedRun(tx as DbConnection, scope, input))
  const screenshotKey = await storeFailureScreenshot(input, storage)

  const reading = await db.transaction(async (transaction) => {
    const tx = transaction as DbConnection
    const run = await requireClaimedRun(tx, scope, input)
    const at = new Date(now).toISOString()
    const metrics = input.metrics ?? {}
    const passed = input.ok && Object.keys(metrics).length > 0
    const message = input.message ?? (passed ? null : 'Tidak ada angka yang terbaca')
    const steps = input.steps.reduce(
      (current, result) =>
        current.some((step) => step.id === result.id) ? applyStepUpdate(current, { ...result, at }) : current,
      run.steps,
    )
    const stepFault = !passed && input.stepFault && !!input.failedStepId

    if (run.mode === 'live' && !stepFault) {
      // Good readings live on in the metric history; phone trouble is noted on the Unggahan.
      await tx.delete(mobileFlowRuns).where(eq(mobileFlowRuns.id, run.id))
    } else {
      await tx
        .update(mobileFlowRuns)
        .set({
          status: passed ? 'passed' : 'failed',
          steps,
          metrics,
          message,
          screenshotKey,
          claimTokenHash: null,
          finishedAt: at,
          updatedAt: at,
        })
        .where(eq(mobileFlowRuns.id, run.id))
    }

    const [flow] = run.flowId
      ? await tx.select().from(mobileFlows).where(eq(mobileFlows.id, run.flowId)).limit(1).for('update')
      : []
    if (flow && passed) {
      await tx
        .update(mobileFlows)
        .set({
          ...(run.mode === 'test' ? { testedAt: at } : { lastSuccessAt: at }),
          failStreak: 0,
          brokenStepId: null,
          brokenMessage: null,
          brokenAt: null,
          updatedAt: at,
        })
        .where(eq(mobileFlows.id, flow.id))
      if (run.mode === 'live') {
        await tx
          .delete(mobileFlowRuns)
          .where(
            and(
              eq(mobileFlowRuns.flowId, flow.id),
              eq(mobileFlowRuns.mode, 'live'),
              eq(mobileFlowRuns.status, 'failed'),
            ),
          )
      }
    } else if (flow && stepFault) {
      const failStreak = flow.failStreak + 1
      const broken =
        run.mode === 'test' ||
        (failStreak >= BROKEN_AFTER_FAILURES && (await failsAcrossPosts(tx, flow, now)))
      await tx
        .update(mobileFlows)
        .set({
          failStreak,
          ...(broken ? { brokenStepId: input.failedStepId, brokenMessage: message, brokenAt: at } : {}),
          updatedAt: at,
        })
        .where(eq(mobileFlows.id, flow.id))
    }
    return run.mode === 'live' && run.unggahanId ? { unggahanId: run.unggahanId, passed, metrics, message, at } : null
  })

  if (!reading) return
  if (reading.passed) {
    await recordSnapshot(db, reading.unggahanId, reading.metrics, 'agent', reading.at)
    return
  }
  await db
    .update(unggahans)
    .set({ lastSyncStatus: 'failed', lastSyncError: reading.message?.slice(0, 300) ?? null, refreshStatus: 'idle' })
    .where(eq(unggahans.id, reading.unggahanId))
}
