import 'server-only'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { and, asc, eq, gte, inArray, isNotNull, isNull, lt, ne, or } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { mobileFlowRuns, mobileFlows, unggahans, workspaceBridges, workspaceDevices } from '@/db/schema'
import {
  canFlowReachPost,
  type ActiveUploadFlow,
  type ClaimedFlowRun,
  type CompleteFlowPreparationInput,
  type CompleteFlowRunInput,
  type DueFlowWork,
  type MobileFlowKind,
  type ReportFlowStepInput,
  isUploadKind,
  UPLOAD_FLOW_KINDS,
  type UploadFlowKind,
} from '@/connector/protocol/mobile-flow'
import { recordSnapshot } from './api-unggahan-metrics'
import { decodeFailureScreenshot, privateMobileScreenshotObjectKey } from './mobile-failure-screenshot'
import {
  applyStepUpdate,
  findUpcomingUploads,
  LEARNING_IDLE_MS,
  listPhonePosts,
  listPhonesInCalibration,
  listPhoneUploads,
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
/** Every miss makes an upload fall back to the built-in steps, so it is flagged sooner. */
export const UPLOAD_BROKEN_AFTER_FAILURES = 2
/** Two days past the 30-day comparison on Uploaded, so a phone that was off can still catch up. */
const READ_MAX_AGE_MS = 32 * DAY_MS
const READ_FRESH_AGE_MS = 7 * DAY_MS
const READ_FRESH_EVERY_MS = 6 * HOUR_MS
const READ_OLDER_EVERY_MS = DAY_MS
const READ_RETRY_MS = 3 * HOUR_MS
const REFRESH_RETRY_MS = 60_000

type RunRow = typeof mobileFlowRuns.$inferSelect
type FlowPlatform = ClaimedFlowRun['platform']

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

function newClaimToken(): { claimToken: string; claimTokenHash: string } {
  const claimToken = randomBytes(32).toString('base64url')
  return { claimToken, claimTokenHash: hashToken(claimToken) }
}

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

/** Example videos: which ones to copy for a lesson that waits, which ones to take off again. */
async function claimExampleVideos(
  db: DbConnection,
  devices: readonly { id: string; serial: string }[],
  now: number,
): Promise<Pick<DueFlowWork, 'preparations' | 'cleanups'>> {
  const nowIso = new Date(now).toISOString()
  const idleSince = new Date(now - LEARNING_IDLE_MS).toISOString()
  const serialOf = new Map(devices.map((device) => [device.id, device.serial]))
  const lessons = and(inArray(mobileFlowRuns.deviceId, [...serialOf.keys()]), eq(mobileFlowRuns.mode, 'learn'))

  const finished = await db
    .update(mobileFlowRuns)
    .set({ mediaReadyAt: null })
    .where(
      and(
        lessons,
        isNotNull(mobileFlowRuns.mediaReadyAt),
        or(ne(mobileFlowRuns.status, 'running'), lt(mobileFlowRuns.updatedAt, idleSince)),
      ),
    )
    .returning()
  const waiting = await db
    .select({ id: mobileFlowRuns.id, deviceId: mobileFlowRuns.deviceId })
    .from(mobileFlowRuns)
    .where(
      and(
        lessons,
        inArray(mobileFlowRuns.kind, [...UPLOAD_FLOW_KINDS]),
        eq(mobileFlowRuns.status, 'running'),
        isNotNull(mobileFlowRuns.contentId),
        isNull(mobileFlowRuns.mediaReadyAt),
        gte(mobileFlowRuns.updatedAt, idleSince),
        // A connector that restarted halfway never reported back; let it try again.
        or(
          isNull(mobileFlowRuns.claimTokenHash),
          lt(mobileFlowRuns.updatedAt, new Date(now - RUN_SILENT_MS).toISOString()),
        ),
      ),
    )
  const preparations: DueFlowWork['preparations'] = []
  for (const run of waiting) {
    const { claimToken, claimTokenHash } = newClaimToken()
    await db
      .update(mobileFlowRuns)
      .set({ claimTokenHash, updatedAt: nowIso })
      .where(eq(mobileFlowRuns.id, run.id))
    preparations.push({ runId: run.id, deviceSerial: serialOf.get(run.deviceId) ?? '', claimToken })
  }
  return {
    preparations,
    cleanups: finished.map((run) => ({ runId: run.id, deviceSerial: serialOf.get(run.deviceId) ?? '' })),
  }
}

/** Books whether the example video reached the phone, so the agent knows when to begin. */
export async function completeFlowPreparation(
  db: DbConnection,
  scope: VerifiedBridgeScope,
  input: CompleteFlowPreparationInput,
  now = Date.now(),
): Promise<void> {
  await db.transaction(async (transaction) => {
    const tx = transaction as DbConnection
    const run = await requireClaimedRun(tx, scope, input, ['learn'])
    const at = new Date(now).toISOString()
    await tx
      .update(mobileFlowRuns)
      .set({
        claimTokenHash: null,
        updatedAt: at,
        ...(input.ok
          ? { mediaReadyAt: at }
          : { status: 'failed', message: input.message ?? 'Video contoh gagal disalin ke HP', finishedAt: at }),
      })
      .where(eq(mobileFlowRuns.id, run.id))
  })
}

/**
 * The live upload flow of a phone, opened as a run so its outcome can be booked. A flow that broke is
 * handed out as well: it stops again without publishing, or works again once the app looks as before.
 */
export async function openUploadFlowRun(
  db: DbConnection,
  target: {
    workspaceId: string
    deviceId: string
    platform: string
    kind: UploadFlowKind
    contentId: string
    accountId: string
  },
  now = Date.now(),
): Promise<ActiveUploadFlow | null> {
  const [flow] = await db
    .select()
    .from(mobileFlows)
    .where(
      and(
        eq(mobileFlows.workspaceId, target.workspaceId),
        eq(mobileFlows.deviceId, target.deviceId),
        eq(mobileFlows.platform, target.platform),
        eq(mobileFlows.kind, target.kind),
        eq(mobileFlows.status, 'active'),
      ),
    )
    .limit(1)
  if (!flow) return null
  const { claimToken, claimTokenHash } = newClaimToken()
  const runId = nanoid()
  const nowIso = new Date(now).toISOString()
  await db.insert(mobileFlowRuns).values({
    ...target,
    id: runId,
    flowId: flow.id,
    mode: 'live',
    status: 'running',
    steps: waitingSteps(flow.steps),
    claimTokenHash,
    actor: 'jadwal',
    createdAt: nowIso,
    updatedAt: nowIso,
  })
  return { runId, claimToken, steps: flow.steps }
}

/** Hands idle phones their next flow: a waiting test first, otherwise one scheduled reading. */
export async function pollDueFlowRuns(
  db: DbConnection,
  scope: VerifiedBridgeScope,
  idleSerials: readonly string[],
  now = Date.now(),
): Promise<DueFlowWork> {
  const nothing: DueFlowWork = { runs: [], preparations: [], cleanups: [] }
  if (idleSerials.length === 0) return nothing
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
  if (devices.length === 0) return nothing
  await closeSilentRuns(db, devices.map((device) => device.id), now)

  const upcoming = await findUpcomingUploads(db, devices.map((device) => device.id), now)
  const free = devices.filter((device) => !upcoming.has(device.id))
  if (free.length === 0) return nothing
  const freeIds = free.map((device) => device.id)
  const learning = await listPhonesInCalibration(db, freeIds, now)
  const examples = await claimExampleVideos(db, free, now)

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
          eq(mobileFlows.kind, 'read_metrics'),
          eq(mobileFlows.status, 'active'),
          isNull(mobileFlows.brokenAt),
        ),
      ),
  ])

  const postsByPlatform = new Map<string, PhonePost[]>()
  const platforms = new Set(
    [...tests.map(({ flow }) => flow), ...activeFlows]
      .filter((flow) => flow.kind === 'read_metrics')
      .map((flow) => flow.platform),
  )
  for (const platform of platforms) {
    postsByPlatform.set(
      platform,
      await listPhonePosts(db, scope.workspaceId, freeIds, platform as FlowPlatform),
    )
  }

  const claimed: ClaimedFlowRun[] = []
  const nowIso = new Date(now).toISOString()
  for (const device of free) {
    const waiting = tests.find(({ run }) => run.deviceId === device.id)
    const { claimToken, claimTokenHash } = newClaimToken()
    const base = { deviceName: device.name, deviceSerial: device.serial, claimToken }
    if (waiting) {
      const { run, flow } = waiting
      const task = await describeTest(db, run, flow, postsByPlatform.get(flow.platform) ?? [])
      const [won] = await db
        .update(mobileFlowRuns)
        .set(
          task
            ? { status: 'running', claimTokenHash, updatedAt: nowIso }
            : {
                status: 'failed',
                message: 'Contoh untuk uji ini sudah tidak tersedia. Coba uji lagi.',
                finishedAt: nowIso,
                updatedAt: nowIso,
              },
        )
        .where(and(eq(mobileFlowRuns.id, run.id), eq(mobileFlowRuns.status, 'queued')))
        .returning()
      if (won && task) claimed.push({ ...base, ...task, runId: run.id, mode: 'test' })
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
        claimTokenHash,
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
      platform: due.flow.platform as FlowPlatform,
      kind: 'read_metrics',
      steps: due.flow.steps,
      post: due.entry.post,
    })
  }
  return { runs: claimed, ...examples }
}

/** What a queued test has to do, or null when its sample disappeared in the meantime. */
async function describeTest(
  db: DbConnection,
  run: RunRow,
  flow: typeof mobileFlows.$inferSelect,
  posts: readonly PhonePost[],
) {
  const platform = flow.platform as FlowPlatform
  const kind = flow.kind as MobileFlowKind
  if (isUploadKind(kind)) {
    const uploads = await listPhoneUploads(db, run.workspaceId, run.deviceId, platform, kind)
    const upload = uploads.find((candidate) => candidate.contentId === run.contentId)
    return upload ? { kind, platform, steps: flow.steps, upload } : null
  }
  const entry = posts.find((candidate) => candidate.post.unggahanId === run.unggahanId)
  return entry ? { kind: 'read_metrics' as const, platform, steps: flow.steps, post: entry.post } : null
}

async function requireClaimedRun(
  tx: DbConnection,
  scope: VerifiedBridgeScope,
  claim: { runId: string; deviceSerial: string; claimToken: string },
  modes: readonly string[] = ['test', 'live'],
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
    !modes.includes(run.mode) ||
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
  if (!input.failureScreenshotBase64) return null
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
    listPhonePosts(tx, flow.workspaceId, [flow.deviceId], flow.platform as FlowPlatform),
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
    const uploading = isUploadKind(run.kind)
    const passed = input.ok && (uploading || Object.keys(metrics).length > 0)
    const message = input.message ?? (passed ? null : uploading ? 'Uji berhenti' : 'Tidak ada angka yang terbaca')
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
          failureScreen: stepFault ? (input.failureScreen ?? null) : null,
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
        (uploading
          ? failStreak >= UPLOAD_BROKEN_AFTER_FAILURES
          : failStreak >= BROKEN_AFTER_FAILURES && (await failsAcrossPosts(tx, flow, now)))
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
