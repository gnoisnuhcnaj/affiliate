import 'server-only'
import { and, desc, eq, gte, inArray, isNotNull, isNull, lte, ne, or, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import {
  accounts,
  autoSchedulePublications,
  autoScheduleStages,
  contentProducts,
  contents,
  devicePlatformAccountSlots,
  mobileFlowRuns,
  mobileFlows,
  tiktokCartJobs,
  unggahans,
  workspaceDeviceAccountSlots,
  workspaceDevices,
  contentSlides,
} from '@/db/schema'
import { canonicalProfileUrl } from '@/connector/core/mobile-platform-uploader'
import {
  canFlowReachPost,
  canFlowUpload,
  flowNeedsProducts,
  shopeeSearchName,
  isMobileFlowTarget,
  MOBILE_FLOW_TARGETS,
  mobileFlowStepsSchemas,
  type FlowStepStatus,
  type MobileFlowKind,
  type MobileFlowPost,
  type MobileFlowStep,
  type MobileFlowUpload,
  isUploadKind,
  type UploadFlowKind,
} from '@/connector/protocol/mobile-flow'
import { mediaKindFor } from '@/lib/photos'
import { accountIdentityKey, normalizeUsername } from './auto-schedule'
import { bestKnownSteps } from './mobile-flow-starter'
import { lookupDeviceSlot, photoPhoneKey, type MobileMcpPlatform } from './device-slot-types'
import type { DeviceFlowView, FlowRunStep, FlowRunView, FlowVersionView } from './mobile-flow-types'
import { getAccountDeviceSlotMap } from './workspaces/device-account-slots'
import {
  WorkspaceConflictError,
  WorkspaceInputError,
  WorkspaceNotFoundError,
} from './workspaces/errors'

const MINUTE_MS = 60_000
/** An agent that stays silent this long has most likely stopped or lost its connection. */
export const LEARNING_IDLE_MS = 10 * MINUTE_MS
/** The office connector asks for work every 15 seconds, so a longer wait means it is away. */
const TEST_PICKUP_MS = 2 * MINUTE_MS
export const RUN_SILENT_MS = 5 * MINUTE_MS
const MAX_LEARNING_STEPS = 40
/** Calibration taps must never overlap a scheduled upload on the same phone. */
const UPLOAD_GUARD_PAST_MS = 5 * MINUTE_MS
const UPLOAD_GUARD_FUTURE_MS = 10 * MINUTE_MS

export interface FlowScope {
  workspaceId: string
  deviceId: string
  platform: MobileMcpPlatform
  kind: MobileFlowKind
}

type FlowRow = typeof mobileFlows.$inferSelect
type RunRow = typeof mobileFlowRuns.$inferSelect

export function waitingSteps(steps: readonly MobileFlowStep[]): FlowRunStep[] {
  return steps.map((step) => ({ id: step.id, title: step.title, status: 'waiting' }))
}

export function applyStepUpdate(
  steps: readonly FlowRunStep[],
  update: { id: string; title?: string; status: FlowStepStatus; message?: string; at: string },
): FlowRunStep[] {
  const known = steps.some((step) => step.id === update.id)
  const next = {
    id: update.id,
    status: update.status,
    at: update.at,
    ...(update.message ? { message: update.message } : {}),
  }
  if (!known) return [...steps, { ...next, title: update.title ?? update.id }]
  return steps.map((step) =>
    step.id === update.id ? { ...next, title: update.title ?? step.title } : step,
  )
}

function whereFlowScope(scope: FlowScope) {
  return and(
    eq(mobileFlows.workspaceId, scope.workspaceId),
    eq(mobileFlows.deviceId, scope.deviceId),
    eq(mobileFlows.platform, scope.platform),
    eq(mobileFlows.kind, scope.kind),
  )
}

function whereRunScope(scope: FlowScope) {
  return and(
    eq(mobileFlowRuns.workspaceId, scope.workspaceId),
    eq(mobileFlowRuns.deviceId, scope.deviceId),
    eq(mobileFlowRuns.platform, scope.platform),
    eq(mobileFlowRuns.kind, scope.kind),
  )
}

function lockFlowScope(tx: DbConnection, scope: FlowScope) {
  const key = ['mobile-flow', scope.workspaceId, scope.deviceId, scope.platform, scope.kind].join(':')
  return tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`)
}

function toRunView(row: RunRow, post: FlowRunView['post'], now: number): FlowRunView {
  const idleMs = now - Date.parse(row.updatedAt)
  const patienceMs =
    row.status === 'queued' ? TEST_PICKUP_MS : row.mode === 'learn' ? LEARNING_IDLE_MS : RUN_SILENT_MS
  const open = row.status === 'queued' || row.status === 'running'
  return {
    id: row.id,
    mode: row.mode as FlowRunView['mode'],
    status: open && idleMs > patienceMs ? 'stalled' : (row.status as FlowRunView['status']),
    flowId: row.flowId,
    steps: row.steps,
    metrics: row.metrics,
    message: row.message,
    screenshotKey: row.screenshotKey,
    post,
    mediaReady: row.mediaReadyAt !== null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    finishedAt: row.finishedAt,
  }
}

function toVersionView(row: FlowRow): FlowVersionView {
  return {
    id: row.id,
    version: row.version,
    status: row.status as FlowVersionView['status'],
    steps: row.steps,
    note: row.note,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    testedAt: row.testedAt,
    activatedAt: row.activatedAt,
    activatedBy: row.activatedBy,
    lastSuccessAt: row.lastSuccessAt,
    broken:
      row.brokenAt && row.brokenStepId
        ? { stepId: row.brokenStepId, message: row.brokenMessage, at: row.brokenAt }
        : null,
  }
}

/** Every flow this phone can have, with its versions and the run people should look at. */
export async function listDeviceFlows(
  db: DbConnection,
  workspaceId: string,
  deviceId: string,
  now = Date.now(),
): Promise<DeviceFlowView[]> {
  const [flowRows, runRows] = await Promise.all([
    db
      .select()
      .from(mobileFlows)
      .where(and(eq(mobileFlows.workspaceId, workspaceId), eq(mobileFlows.deviceId, deviceId)))
      .orderBy(desc(mobileFlows.version))
      .limit(100),
    db
      .select()
      .from(mobileFlowRuns)
      .where(
        and(
          eq(mobileFlowRuns.workspaceId, workspaceId),
          eq(mobileFlowRuns.deviceId, deviceId),
          ne(mobileFlowRuns.status, 'cancelled'),
          // A scheduled reading only matters here when it broke on a step.
          or(ne(mobileFlowRuns.mode, 'live'), eq(mobileFlowRuns.status, 'failed')),
        ),
      )
      .orderBy(desc(mobileFlowRuns.createdAt))
      .limit(100),
  ])
  const shown = MOBILE_FLOW_TARGETS.map(({ platform, kind }) =>
    runRows.find((row) => row.platform === platform && row.kind === kind),
  )
  const idsOf = (key: 'unggahanId' | 'contentId') => shown.flatMap((run) => run?.[key] ?? [])
  const [postIds, contentIds] = [idsOf('unggahanId'), idsOf('contentId')]
  const [posts, practiced] = await Promise.all([
    postIds.length > 0
      ? db
          .select({ id: unggahans.id, contentCode: contents.contentCode, link: unggahans.linkUpload })
          .from(unggahans)
          .innerJoin(contents, eq(contents.id, unggahans.contentId))
          .where(inArray(unggahans.id, postIds))
      : [],
    contentIds.length > 0
      ? db
          .select({ id: contents.id, contentCode: contents.contentCode, link: sql<null>`null` })
          .from(contents)
          .where(inArray(contents.id, contentIds))
      : [],
  ])
  return MOBILE_FLOW_TARGETS.map(({ platform, kind }, index) => {
    const mine = (row: { platform: string; kind: string }) => row.platform === platform && row.kind === kind
    const run = shown[index]
    const post = [...posts, ...practiced].find(({ id }) => id === run?.unggahanId || id === run?.contentId)
    return {
      deviceId,
      platform,
      kind,
      versions: flowRows.filter(mine).map(toVersionView),
      run: run ? toRunView(run, post ? { contentCode: post.contentCode, link: post.link } : null, now) : null,
    }
  })
}

/** Phones whose live flow stopped because the app screen changed. */
export async function listBrokenFlows(
  db: DbConnection,
  workspaceId: string,
): Promise<{ deviceId: string; platform: MobileMcpPlatform; kind: MobileFlowKind }[]> {
  const rows = await db
    .select({ deviceId: mobileFlows.deviceId, platform: mobileFlows.platform, kind: mobileFlows.kind })
    .from(mobileFlows)
    .where(
      and(
        eq(mobileFlows.workspaceId, workspaceId),
        eq(mobileFlows.status, 'active'),
        isNotNull(mobileFlows.brokenAt),
      ),
    )
  return rows.map((row) => ({
    deviceId: row.deviceId,
    platform: row.platform as MobileMcpPlatform,
    kind: row.kind as MobileFlowKind,
  }))
}

/** Where uploading was really tried on the phone and got as far as the publish button. */
export async function listProvenUploads(
  db: DbConnection,
  workspaceId: string,
): Promise<{ deviceId: string; platform: MobileMcpPlatform }[]> {
  const rows = await db
    .selectDistinct({ deviceId: mobileFlows.deviceId, platform: mobileFlows.platform })
    .from(mobileFlows)
    .where(
      and(
        eq(mobileFlows.workspaceId, workspaceId),
        eq(mobileFlows.kind, 'upload_post'),
        isNotNull(mobileFlows.testedAt),
        isNull(mobileFlows.brokenAt),
      ),
    )
  return rows.map((row) => ({ deviceId: row.deviceId, platform: row.platform as MobileMcpPlatform }))
}

/** Where a carousel can go out by phone: there are no built-in steps for it, only taught ones. */
export async function listPhotoPhones(db: DbConnection): Promise<Set<string>> {
  const rows = await db
    .select({ deviceId: mobileFlows.deviceId, platform: mobileFlows.platform })
    .from(mobileFlows)
    .where(
      and(eq(mobileFlows.kind, 'upload_photos'), eq(mobileFlows.status, 'active'), isNull(mobileFlows.brokenAt)),
    )
  return new Set(rows.map((row) => photoPhoneKey(row.deviceId, row.platform)))
}

/** Phones an agent is learning on right now; background reading must leave them alone. */
export async function listPhonesInCalibration(
  db: DbConnection,
  deviceIds: readonly string[],
  now = Date.now(),
): Promise<Set<string>> {
  if (deviceIds.length === 0) return new Set()
  const rows = await db
    .select({ deviceId: mobileFlowRuns.deviceId })
    .from(mobileFlowRuns)
    .where(
      and(
        inArray(mobileFlowRuns.deviceId, [...deviceIds]),
        eq(mobileFlowRuns.mode, 'learn'),
        eq(mobileFlowRuns.status, 'running'),
        gte(mobileFlowRuns.updatedAt, new Date(now - LEARNING_IDLE_MS).toISOString()),
      ),
    )
  return new Set(rows.map((row) => row.deviceId))
}

/** Earliest upload or cart job close enough to collide, per phone. */
export async function findUpcomingUploads(
  db: DbConnection,
  deviceIds: readonly string[],
  now = Date.now(),
): Promise<Map<string, string>> {
  const upcoming = new Map<string, string>()
  if (deviceIds.length === 0) return upcoming
  const from = new Date(now - UPLOAD_GUARD_PAST_MS).toISOString()
  const until = new Date(now + UPLOAD_GUARD_FUTURE_MS).toISOString()
  const [stages, carts] = await Promise.all([
    db
      .select({ deviceId: autoScheduleStages.providerAccountId, at: autoScheduleStages.scheduledAt })
      .from(autoScheduleStages)
      .where(
        and(
          eq(autoScheduleStages.providerId, 'mobile-mcp'),
          inArray(autoScheduleStages.providerAccountId, [...deviceIds]),
          inArray(autoScheduleStages.status, ['pending', 'scheduled', 'submitting', 'progress']),
          gte(autoScheduleStages.scheduledAt, from),
          lte(autoScheduleStages.scheduledAt, until),
        ),
      ),
    db
      .select({ deviceId: tiktokCartJobs.deviceId, at: tiktokCartJobs.scheduledAt })
      .from(tiktokCartJobs)
      .where(
        and(
          inArray(tiktokCartJobs.deviceId, [...deviceIds]),
          inArray(tiktokCartJobs.status, ['scheduled', 'running']),
          gte(tiktokCartJobs.scheduledAt, from),
          lte(tiktokCartJobs.scheduledAt, until),
        ),
      ),
  ])
  for (const { deviceId, at } of [...stages, ...carts]) {
    if (!deviceId || !at) continue
    const known = upcoming.get(deviceId)
    if (!known || at < known) upcoming.set(deviceId, at)
  }
  return upcoming
}

function isPostLink(platform: MobileMcpPlatform, link: string, username: string): boolean {
  const pathOf = (value: string) => new URL(value).pathname.replace(/\/+$/, '').toLowerCase()
  try {
    // Uploads that could not capture a permalink store the profile address instead.
    return !['', pathOf(canonicalProfileUrl(platform, username))].includes(pathOf(link))
  } catch {
    return false
  }
}

export interface PhonePost {
  deviceId: string
  uploadedAt: string
  measuredAt: string | null
  attemptedAt: string | null
  refreshQueued: boolean
  post: MobileFlowPost
}

/** Published posts of one platform whose account lives on one of these phones, newest first. */
export async function listPhonePosts(
  db: DbConnection,
  workspaceId: string,
  deviceIds: readonly string[],
  platform: MobileMcpPlatform,
): Promise<PhonePost[]> {
  if (deviceIds.length === 0) return []
  const [identitySlots, accountSlots] = await Promise.all([
    db
      .select({
        deviceId: workspaceDeviceAccountSlots.deviceId,
        username: workspaceDeviceAccountSlots.identityUsername,
      })
      .from(workspaceDeviceAccountSlots)
      .where(
        and(
          eq(workspaceDeviceAccountSlots.workspaceId, workspaceId),
          inArray(workspaceDeviceAccountSlots.deviceId, [...deviceIds]),
        ),
      ),
    db
      .select({
        deviceId: devicePlatformAccountSlots.deviceId,
        accountId: devicePlatformAccountSlots.accountId,
      })
      .from(devicePlatformAccountSlots)
      .where(
        and(
          eq(devicePlatformAccountSlots.workspaceId, workspaceId),
          eq(devicePlatformAccountSlots.platform, platform),
          inArray(devicePlatformAccountSlots.deviceId, [...deviceIds]),
        ),
      ),
  ])
  const deviceByAccount = new Map(accountSlots.map((slot) => [slot.accountId, slot.deviceId]))
  const deviceByIdentity = new Map(
    identitySlots.map((slot) => [normalizeUsername(slot.username), slot.deviceId]),
  )
  if (deviceByAccount.size === 0 && deviceByIdentity.size === 0) return []

  const rows = await db
    .select({
      id: unggahans.id,
      accountId: unggahans.socialAccountId,
      link: unggahans.linkUpload,
      caption: unggahans.caption,
      uploadedAt: unggahans.uploadedAt,
      measuredAt: unggahans.latestMeasuredAt,
      attemptedAt: unggahans.lastSyncAttemptAt,
      refreshStatus: unggahans.refreshStatus,
      username: accounts.username,
    })
    .from(unggahans)
    .innerJoin(accounts, eq(accounts.id, unggahans.socialAccountId))
    .innerJoin(contents, eq(contents.id, unggahans.contentId))
    .where(
      and(
        eq(unggahans.platform, platform),
        or(isNull(unggahans.providerId), ne(unggahans.providerId, 'buffer')),
        or(isNull(unggahans.lastSyncStatus), ne(unggahans.lastSyncStatus, 'syncing')),
        isNull(accounts.archivedAt),
        or(eq(accounts.workspaceId, workspaceId), isNull(accounts.workspaceId)),
        or(eq(contents.workspaceId, workspaceId), isNull(contents.workspaceId)),
      ),
    )
    .orderBy(desc(unggahans.uploadedAt))

  return rows.flatMap((row) => {
    const deviceId = deviceByAccount.get(row.accountId) ?? deviceByIdentity.get(normalizeUsername(row.username))
    const link = row.link.trim()
    if (!deviceId || !/^https?:\/\//i.test(link)) return []
    const expectedUsername = row.username.trim().replace(/^@+/, '')
    return [
      {
        deviceId,
        uploadedAt: row.uploadedAt,
        measuredAt: row.measuredAt,
        attemptedAt: row.attemptedAt,
        refreshQueued: row.refreshStatus === 'queued',
        post: {
          unggahanId: row.id,
          linkUpload: link,
          isPostLink: isPostLink(platform, link, expectedUsername),
          captionSnippet: row.caption?.replace(/\s+/g, ' ').trim().slice(0, 200) || null,
          expectedUsername,
        },
      },
    ]
  })
}

/** Leaves out carousels with a video in them: the photo steps cannot pick those. */
async function onlyPhotos<T extends { id: string }>(db: DbConnection, library: readonly T[]): Promise<T[]> {
  if (library.length === 0) return []
  const slides = await db
    .select({ contentId: contentSlides.contentId, filename: contentSlides.filename })
    .from(contentSlides)
    .where(inArray(contentSlides.contentId, library.map((content) => content.id)))
  const mixed = new Set(slides.filter((slide) => mediaKindFor(slide.filename) === 'video').map((slide) => slide.contentId))
  // A carousel shows whether the order is kept, so it teaches more than a single photo.
  const count = (content: T) => slides.filter((slide) => slide.contentId === content.id).length
  return library.filter((content) => !mixed.has(content.id)).sort((a, b) => Number(count(b) > 0) - Number(count(a) > 0))
}

/** What this phone could upload, with the texts and products a scheduled upload would use. */
export async function listPhoneUploads(
  db: DbConnection,
  workspaceId: string,
  deviceId: string,
  platform: MobileMcpPlatform,
  kind: UploadFlowKind = 'upload_post',
): Promise<MobileFlowUpload[]> {
  const [slots, platformAccounts] = await Promise.all([
    getAccountDeviceSlotMap(db, workspaceId),
    db
      .select({ id: accounts.id, username: accounts.username, groupName: accounts.groupName })
      .from(accounts)
      .where(
        and(
          eq(accounts.platform, platform),
          isNull(accounts.archivedAt),
          or(eq(accounts.workspaceId, workspaceId), isNull(accounts.workspaceId)),
        ),
      ),
  ])
  const accountByIdentity = new Map(
    platformAccounts
      .filter((account) => lookupDeviceSlot(slots, { ...account, platform })?.deviceId === deviceId)
      .map((account) => [accountIdentityKey(account), account]),
  )
  const photos = kind === 'upload_photos'
  const library = await db
    .select({
      id: contents.id,
      contentCode: contents.contentCode,
      identity: contents.accountUsername,
      caption: autoSchedulePublications.caption,
    })
    .from(contents)
    .leftJoin(autoSchedulePublications, eq(autoSchedulePublications.contentId, contents.id))
    .where(
      and(
        ...(photos
          ? [inArray(contents.jenis, ['carousel', 'single_photo'])]
          : [eq(contents.jenis, 'reel'), isNotNull(contents.videoFilename)]),
        or(eq(contents.workspaceId, workspaceId), isNull(contents.workspaceId)),
      ),
    )
    .orderBy(desc(contents.uploadedAt))

  const allVideos = photos ? await onlyPhotos(db, library) : library
  if (allVideos.length === 0) return []
  // Practice is never published, so any Content will do, also on a phone without a linked account.
  const own = allVideos.filter((video) => accountByIdentity.has(normalizeUsername(video.identity ?? '')))
  const videos = (own.length > 0 ? own : allVideos).slice(0, 20)
  const [anyAccount] = accountByIdentity.values()
  const featured = await db
    .select({ contentId: contentProducts.contentId, brand: contentProducts.brand, name: contentProducts.productName })
    .from(contentProducts)
    .where(inArray(contentProducts.contentId, videos.map((video) => video.id)))
    .orderBy(contentProducts.position)

  return videos.flatMap((video) => {
    const account = accountByIdentity.get(normalizeUsername(video.identity ?? '')) ?? anyAccount
    const needsProducts = flowNeedsProducts(platform)
    const productNames = needsProducts
      ? featured.filter((row) => row.contentId === video.id).map(shopeeSearchName)
      : []
    if (needsProducts && productNames.length === 0) return []
    return [
      {
        contentId: video.id,
        contentCode: video.contentCode,
        ...(account ? { accountId: account.id, expectedUsername: normalizeUsername(account.username) } : {}),
        // Practice never goes public, so a Content without a caption yet still works.
        caption: video.caption?.trim() || 'Uji kalibrasi upload',
        productNames,
      },
    ]
  })
}

/** What a lesson or a test works on: a live post to read, or a Content to fill in. */
type FlowSample = { kind: 'read_metrics'; post: MobileFlowPost } | { kind: UploadFlowKind; upload: MobileFlowUpload }

const sampleColumns = (sample: FlowSample) =>
  sample.kind === 'read_metrics'
    ? { unggahanId: sample.post.unggahanId }
    : { contentId: sample.upload.contentId, accountId: sample.upload.accountId }

const sampleId = (sample: FlowSample) =>
  sample.kind === 'read_metrics' ? sample.post.unggahanId : sample.upload.contentId

async function listSamples(db: DbConnection, scope: FlowScope): Promise<FlowSample[]> {
  const { kind } = scope
  if (isUploadKind(kind)) {
    const uploads = await listPhoneUploads(db, scope.workspaceId, scope.deviceId, scope.platform, kind)
    return uploads.map((upload) => ({ kind, upload }))
  }
  const posts = await listPhonePosts(db, scope.workspaceId, [scope.deviceId], scope.platform)
  return posts.map(({ post }) => ({ kind: 'read_metrics', post }))
}

function canUseSample(platform: string, steps: readonly MobileFlowStep[], sample: FlowSample): boolean {
  return sample.kind === 'read_metrics'
    ? canFlowReachPost(steps, sample.post)
    : canFlowUpload(platform, steps)
}

const MISSING_SAMPLE: Record<MobileFlowKind, { learn: string; test: string }> = {
  read_metrics: {
    learn:
      'Belum ada postingan dari akun di HP ini untuk dijadikan contoh. Tautkan akunnya dan unggah satu konten dulu.',
    test: 'Tidak ada postingan yang bisa dipakai menguji alur ini. Alur butuh link postingan, atau caption minimal 6 huruf.',
  },
  upload_post: {
    learn:
      'Belum ada video untuk dicoba. Siapkan minimal satu Content video, akun mana saja. Untuk Shopee, videonya harus punya produk.',
    test: 'Tidak ada video yang bisa dipakai menguji alur ini. Untuk Shopee, alurnya juga harus memasang produk.',
  },
  upload_photos: {
    learn: 'Belum ada foto untuk dicoba. Siapkan minimal satu Content foto atau carousel yang isinya foto semua.',
    test: 'Tidak ada Content foto yang bisa dipakai menguji alur ini.',
  },
}

function parseSteps(kind: MobileFlowKind, raw: unknown): MobileFlowStep[] {
  const parsed = mobileFlowStepsSchemas[kind].safeParse(raw)
  if (parsed.success) return parsed.data
  const [issue] = parsed.error.issues
  const where = issue && issue.path.length > 0 ? `Langkah ${Number(issue.path[0]) + 1}: ` : ''
  throw new WorkspaceInputError(`${where}${issue?.message ?? 'Susunan langkah tidak valid'}`)
}

async function requirePhone(db: DbConnection, scope: FlowScope) {
  if (!isMobileFlowTarget(scope.platform, scope.kind)) {
    throw new WorkspaceInputError('Alur ini belum bisa dikalibrasi')
  }
  const [device] = await db
    .select()
    .from(workspaceDevices)
    .where(and(eq(workspaceDevices.workspaceId, scope.workspaceId), eq(workspaceDevices.id, scope.deviceId)))
    .limit(1)
  if (!device) throw new WorkspaceNotFoundError('HP tidak ditemukan')
  return device
}

/** Tells the agent to keep its hands off while an upload owns (or is about to own) the phone. */
export async function describePhoneConflict(
  db: DbConnection,
  device: { id: string; activeJobId: string | null },
  now = Date.now(),
): Promise<string | null> {
  if (device.activeJobId) return 'HP sedang mengunggah. Jangan sentuh HP sampai selesai.'
  const at = (await findUpcomingUploads(db, [device.id], now)).get(device.id)
  if (!at) return null
  const time = new Date(at).toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Jakarta',
  })
  return `Ada jadwal posting pukul ${time} WIB di HP ini. Lanjutkan setelah posting itu selesai.`
}

export interface StartedCalibration {
  runId: string
  /** 'this_phone' = repair, 'other_phone' = borrowed from a phone where it already works. */
  basedOn: 'this_phone' | 'other_phone' | 'suggestion'
  steps: readonly MobileFlowStep[]
  brokenStep: { id: string; message: string | null } | null
  samplePost?: MobileFlowPost
  sampleUpload?: MobileFlowUpload
}

/** Opens a learning run so people can follow the agent step by step on the website. */
export async function startFlowCalibration(
  db: DbConnection,
  scope: FlowScope,
  actor: string,
  now = Date.now(),
): Promise<StartedCalibration> {
  const device = await requirePhone(db, scope)
  const conflict = await describePhoneConflict(db, device, now)
  if (conflict) throw new WorkspaceConflictError(conflict)

  const samples = await listSamples(db, scope)
  const sample = samples.find((entry) => entry.kind === 'read_metrics' && entry.post.isPostLink) ?? samples[0]
  if (!sample) throw new WorkspaceInputError(MISSING_SAMPLE[scope.kind].learn)

  return db.transaction(async (transaction) => {
    const tx = transaction as DbConnection
    await lockFlowScope(tx, scope)
    const own = await tx
      .select()
      .from(mobileFlows)
      .where(whereFlowScope(scope))
      // A healthy live version is the best base; otherwise the newest attempt is closest to working.
      .orderBy(
        sql`(${mobileFlows.status} = 'active' and ${mobileFlows.brokenAt} is null) desc`,
        desc(mobileFlows.version),
      )
      .limit(1)
    const known = own[0] ? null : await bestKnownSteps(tx, scope)
    const steps = own[0]?.steps ?? known!.steps
    const brokenStep = own[0]?.brokenStepId
      ? { id: own[0].brokenStepId, message: own[0].brokenMessage }
      : null

    const nowIso = new Date(now).toISOString()
    await tx
      .update(mobileFlowRuns)
      .set({ status: 'cancelled', finishedAt: nowIso, updatedAt: nowIso })
      .where(
        and(
          whereRunScope(scope),
          or(
            and(eq(mobileFlowRuns.mode, 'learn'), eq(mobileFlowRuns.status, 'running')),
            and(eq(mobileFlowRuns.mode, 'test'), eq(mobileFlowRuns.status, 'queued')),
          ),
        ),
      )
    const runId = nanoid()
    await tx.insert(mobileFlowRuns).values({
      id: runId,
      workspaceId: scope.workspaceId,
      deviceId: scope.deviceId,
      platform: scope.platform,
      kind: scope.kind,
      flowId: own[0]?.id ?? null,
      mode: 'learn',
      status: 'running',
      steps: waitingSteps(steps).map((step) =>
        step.id === brokenStep?.id
          ? { ...step, status: 'failed', ...(brokenStep.message ? { message: brokenStep.message } : {}) }
          : step,
      ),
      ...sampleColumns(sample),
      actor,
      createdAt: nowIso,
      updatedAt: nowIso,
    })
    return {
      runId,
      basedOn: known?.basedOn ?? 'this_phone',
      steps,
      brokenStep,
      ...(sample.kind === 'read_metrics' ? { samplePost: sample.post } : { sampleUpload: sample.upload }),
    }
  })
}

async function requireOpenLearningRun(tx: DbConnection, workspaceId: string, runId: string): Promise<RunRow> {
  const [run] = await tx
    .select()
    .from(mobileFlowRuns)
    .where(and(eq(mobileFlowRuns.workspaceId, workspaceId), eq(mobileFlowRuns.id, runId)))
    .limit(1)
    .for('update')
  if (!run || run.mode !== 'learn') throw new WorkspaceNotFoundError('Sesi kalibrasi tidak ditemukan')
  if (run.status !== 'running') {
    throw new WorkspaceConflictError('Sesi kalibrasi ini sudah selesai atau diganti sesi baru')
  }
  return run
}

function scopeOf(row: Pick<FlowRow, 'workspaceId' | 'deviceId' | 'platform' | 'kind'>): FlowScope {
  return {
    workspaceId: row.workspaceId,
    deviceId: row.deviceId,
    platform: row.platform as MobileMcpPlatform,
    kind: row.kind as MobileFlowKind,
  }
}

/** One progress note from the agent. `stop` ends the session without saving a version. */
export async function reportLearningStep(
  db: DbConnection,
  workspaceId: string,
  input: {
    runId: string
    step?: { id: string; title?: string; status: FlowStepStatus; message?: string }
    stop?: string
  },
  now = Date.now(),
): Promise<void> {
  await db.transaction(async (transaction) => {
    const tx = transaction as DbConnection
    const run = await requireOpenLearningRun(tx, workspaceId, input.runId)
    const nowIso = new Date(now).toISOString()
    const steps = input.step ? applyStepUpdate(run.steps, { ...input.step, at: nowIso }) : run.steps
    if (steps.length > MAX_LEARNING_STEPS) {
      throw new WorkspaceInputError(`Maksimal ${MAX_LEARNING_STEPS} langkah dalam satu sesi`)
    }
    await tx
      .update(mobileFlowRuns)
      .set({
        steps,
        updatedAt: nowIso,
        ...(input.stop ? { status: 'failed', message: input.stop, finishedAt: nowIso } : {}),
      })
      .where(eq(mobileFlowRuns.id, run.id))
  })
}

async function insertTestRun(tx: DbConnection, flow: FlowRow, actor: string, nowIso: string): Promise<string> {
  const scope = scopeOf(flow)
  const samples = await listSamples(tx, scope)
  const usable = samples.filter((sample) => canUseSample(scope.platform, flow.steps, sample))
  // A sample that just failed may have been taken down, so a retry looks at another one first.
  const [lastFailed] = await tx
    .select({ unggahanId: mobileFlowRuns.unggahanId, contentId: mobileFlowRuns.contentId })
    .from(mobileFlowRuns)
    .where(
      and(
        eq(mobileFlowRuns.flowId, flow.id),
        ne(mobileFlowRuns.mode, 'learn'),
        eq(mobileFlowRuns.status, 'failed'),
      ),
    )
    .orderBy(desc(mobileFlowRuns.createdAt))
    .limit(1)
  const failedId = lastFailed?.unggahanId ?? lastFailed?.contentId
  const sample = usable.find((entry) => sampleId(entry) !== failedId) ?? usable[0]
  if (!sample) throw new WorkspaceInputError(MISSING_SAMPLE[scope.kind][samples.length > 0 ? 'test' : 'learn'])
  await tx
    .update(mobileFlowRuns)
    .set({ status: 'cancelled', finishedAt: nowIso, updatedAt: nowIso })
    .where(and(whereRunScope(scope), eq(mobileFlowRuns.mode, 'test'), eq(mobileFlowRuns.status, 'queued')))
  const id = nanoid()
  await tx.insert(mobileFlowRuns).values({
    id,
    workspaceId: scope.workspaceId,
    deviceId: scope.deviceId,
    platform: scope.platform,
    kind: scope.kind,
    flowId: flow.id,
    mode: 'test',
    status: 'queued',
    steps: waitingSteps(flow.steps),
    ...sampleColumns(sample),
    actor,
    createdAt: nowIso,
    updatedAt: nowIso,
  })
  return id
}

/** Turns a finished learning session into a new version and queues its first real test. */
export async function saveCalibratedFlow(
  db: DbConnection,
  workspaceId: string,
  input: { runId: string; steps: unknown; note?: string; actor: string },
  now = Date.now(),
): Promise<{ flowId: string; version: number; testRunId: string }> {
  return db.transaction(async (transaction) => {
    const tx = transaction as DbConnection
    const run = await requireOpenLearningRun(tx, workspaceId, input.runId)
    const scope = scopeOf(run)
    const steps = parseSteps(scope.kind, input.steps)
    await lockFlowScope(tx, scope)
    const [latest] = await tx
      .select({ version: sql<number>`coalesce(max(${mobileFlows.version}), 0)::int` })
      .from(mobileFlows)
      .where(whereFlowScope(scope))
    const nowIso = new Date(now).toISOString()
    const [flow] = await tx
      .insert(mobileFlows)
      .values({
        id: nanoid(),
        workspaceId,
        deviceId: scope.deviceId,
        platform: scope.platform,
        kind: scope.kind,
        version: latest.version + 1,
        steps,
        note: input.note?.trim() || null,
        createdBy: input.actor,
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .returning()
    // Keep the agent's notes, but not the old failure of a step it has just repaired.
    const reported = new Map(run.steps.filter((step) => step.status === 'ok').map((step) => [step.id, step]))
    await tx
      .update(mobileFlowRuns)
      .set({
        status: 'passed',
        flowId: flow.id,
        steps: steps.map((step) => ({
          ...(reported.get(step.id) ?? {}),
          id: step.id,
          title: step.title,
          status: 'ok' as const,
        })),
        finishedAt: nowIso,
        updatedAt: nowIso,
      })
      .where(eq(mobileFlowRuns.id, run.id))
    const testRunId = await insertTestRun(tx, flow, input.actor, new Date(now + 1).toISOString())
    return { flowId: flow.id, version: flow.version, testRunId }
  })
}

/** What an agent changes after a try stopped: only the steps that differ, never the whole list. */
export interface FlowFix {
  /** Same id replaces that step. A new id goes after the step it names, else before the one that failed. */
  steps: readonly (MobileFlowStep & { after?: string })[]
  remove: readonly string[]
}

export function applyFlowFix(
  steps: readonly MobileFlowStep[],
  fix: FlowFix,
  failedStepId: string | null,
): MobileFlowStep[] {
  const known = new Set(steps.map((step) => step.id))
  const clean = (step: MobileFlowStep & { after?: string }): MobileFlowStep => {
    const copy = { ...step }
    delete copy.after
    return copy
  }
  const changed = new Map(fix.steps.map((step) => [step.id, clean(step)]))
  const fresh = fix.steps.filter((step) => !known.has(step.id))
  const lost = fresh.find((step) => step.after !== undefined && !known.has(step.after))
  if (lost) throw new WorkspaceInputError(`Langkah "${lost.after}" tidak ada, jadi "${lost.id}" tidak bisa ditaruh setelahnya`)
  const added = fresh.filter((step) => step.after === undefined).map(clean)
  const addedAfter = (id: string) => fresh.filter((step) => step.after === id).map(clean)
  const at = steps.findIndex((step) => step.id === failedStepId)
  if (added.length > 0 && at < 0) throw new WorkspaceInputError('Langkah baru hanya bisa ditambahkan setelah ada langkah yang gagal')
  return steps
    .flatMap((step, index) => [...(index === at ? added : []), changed.get(step.id) ?? step, ...addedAfter(step.id)])
    .filter((step) => !fix.remove.includes(step.id))
}

/**
 * Lets the phone try by itself, without any AI: the best known steps on a phone that has none,
 * otherwise its newest version, with a fix applied when an agent supplies one.
 */
export async function tryFlow(
  db: DbConnection,
  scope: FlowScope,
  input: { actor: string; fix?: FlowFix; note?: string },
  now = Date.now(),
): Promise<{ runId: string; flowId: string; version: number; basedOn: StartedCalibration['basedOn'] }> {
  return db.transaction(async (transaction) => {
    const tx = transaction as DbConnection
    await requirePhone(tx, scope)
    await lockFlowScope(tx, scope)
    const open = await tx
      .select({ id: mobileFlowRuns.id, mode: mobileFlowRuns.mode })
      .from(mobileFlowRuns)
      .where(
        and(
          whereRunScope(scope),
          inArray(mobileFlowRuns.mode, ['learn', 'test']),
          eq(mobileFlowRuns.status, 'running'),
          gte(mobileFlowRuns.updatedAt, new Date(now - RUN_SILENT_MS).toISOString()),
        ),
      )
    // An agent that found the answer hands over from its own lesson; nobody else may interrupt one.
    if (open.some((run) => run.mode === 'test' || !input.fix)) {
      throw new WorkspaceConflictError('Masih ada kalibrasi atau uji yang berjalan di HP ini')
    }
    const nowIso = new Date(now).toISOString()
    if (open.length > 0) {
      await tx
        .update(mobileFlowRuns)
        .set({ status: 'cancelled', finishedAt: nowIso, updatedAt: nowIso })
        .where(inArray(mobileFlowRuns.id, open.map((run) => run.id)))
    }

    const [newest] = await tx
      .select()
      .from(mobileFlows)
      .where(whereFlowScope(scope))
      .orderBy(desc(mobileFlows.version))
      .limit(1)
    if (newest && !input.fix) {
      const runId = await insertTestRun(tx, newest, input.actor, nowIso)
      return { runId, flowId: newest.id, version: newest.version, basedOn: 'this_phone' }
    }

    const known = newest ? null : await bestKnownSteps(tx, scope)
    const [lastRun] = newest
      ? await tx
          .select({ steps: mobileFlowRuns.steps })
          .from(mobileFlowRuns)
          .where(and(eq(mobileFlowRuns.flowId, newest.id), eq(mobileFlowRuns.status, 'failed')))
          .orderBy(desc(mobileFlowRuns.createdAt))
          .limit(1)
      : []
    const failedStepId = lastRun?.steps.find((step) => step.status === 'failed')?.id ?? null
    const base = newest?.steps ?? known!.steps
    const [flow] = await tx
      .insert(mobileFlows)
      .values({
        id: nanoid(),
        workspaceId: scope.workspaceId,
        deviceId: scope.deviceId,
        platform: scope.platform,
        kind: scope.kind,
        version: (newest?.version ?? 0) + 1,
        steps: parseSteps(scope.kind, input.fix ? applyFlowFix(base, input.fix, failedStepId) : base),
        note:
          input.note?.trim() ||
          (known ? (known.basedOn === 'other_phone' ? 'Langkah dari HP lain yang sudah lolos uji' : 'Langkah bawaan') : null),
        createdBy: input.actor,
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .returning()
    const runId = await insertTestRun(tx, flow, input.actor, nowIso)
    return { runId, flowId: flow.id, version: flow.version, basedOn: known?.basedOn ?? 'this_phone' }
  })
}

/** Tries every app of a phone that has not passed yet, one after the other. */
export async function tryAllFlows(
  db: DbConnection,
  workspaceId: string,
  deviceId: string,
  actor: string,
  now = Date.now(),
): Promise<{ started: MobileMcpPlatform[]; skipped: MobileMcpPlatform[] }> {
  const flows = await listDeviceFlows(db, workspaceId, deviceId, now)
  const started: MobileMcpPlatform[] = []
  const skipped: MobileMcpPlatform[] = []
  for (const { platform, kind, versions, run } of flows) {
    if (kind !== 'upload_post' || versions.some((version) => version.testedAt && !version.broken)) continue
    if (run?.status === 'queued' || run?.status === 'running') continue
    try {
      // One millisecond apart, so the phone takes them in this order.
      await tryFlow(db, { workspaceId, deviceId, platform, kind }, { actor }, now + started.length)
      started.push(platform)
    } catch (error) {
      if (!(error instanceof WorkspaceInputError)) throw error
      skipped.push(platform)
    }
  }
  return { started, skipped }
}

/** One run with everything needed to repair it, for the agent that is waiting for it. */
export async function getFlowRun(db: DbConnection, workspaceId: string, runId: string, now = Date.now()) {
  const [row] = await db
    .select({ run: mobileFlowRuns, steps: mobileFlows.steps })
    .from(mobileFlowRuns)
    .leftJoin(mobileFlows, eq(mobileFlows.id, mobileFlowRuns.flowId))
    .where(and(eq(mobileFlowRuns.workspaceId, workspaceId), eq(mobileFlowRuns.id, runId)))
    .limit(1)
  if (!row) throw new WorkspaceNotFoundError('Uji tidak ditemukan')
  const view = toRunView(row.run, null, now)
  const failed = view.steps.find((step) => step.status === 'failed')
  const recent = failed
    ? await db
        .select({ steps: mobileFlowRuns.steps })
        .from(mobileFlowRuns)
        .where(
          and(
            eq(mobileFlowRuns.workspaceId, workspaceId),
            eq(mobileFlowRuns.deviceId, row.run.deviceId),
            eq(mobileFlowRuns.platform, row.run.platform),
            eq(mobileFlowRuns.kind, row.run.kind),
            eq(mobileFlowRuns.mode, 'test'),
            inArray(mobileFlowRuns.status, ['passed', 'failed']),
            lte(mobileFlowRuns.createdAt, row.run.createdAt),
          ),
        )
        .orderBy(desc(mobileFlowRuns.createdAt))
        .limit(10)
    : []
  const other = recent.findIndex((run) => run.steps.find((step) => step.status === 'failed')?.id !== failed?.id)
  return {
    ...view,
    /** How often in a row the phone stopped at this same step. */
    sameStepFailures: other < 0 ? recent.length : other,
    failureScreen: row.run.failureScreen,
    failedStep: failed ? { message: failed.message ?? null, step: row.steps?.find((step) => step.id === failed.id) ?? null } : null,
  }
}

async function requireFlow(tx: DbConnection, workspaceId: string, flowId: string): Promise<FlowRow> {
  const [flow] = await tx
    .select()
    .from(mobileFlows)
    .where(and(eq(mobileFlows.workspaceId, workspaceId), eq(mobileFlows.id, flowId)))
    .limit(1)
  if (!flow) throw new WorkspaceNotFoundError('Versi alur tidak ditemukan')
  return flow
}

/** Replays one version on its phone. The result decides whether it may be switched on. */
export async function queueFlowTest(
  db: DbConnection,
  workspaceId: string,
  flowId: string,
  actor: string,
  now = Date.now(),
): Promise<{ runId: string }> {
  return db.transaction(async (transaction) => {
    const tx = transaction as DbConnection
    const flow = await requireFlow(tx, workspaceId, flowId)
    await lockFlowScope(tx, scopeOf(flow))
    const [running] = await tx
      .select({ id: mobileFlowRuns.id })
      .from(mobileFlowRuns)
      .where(
        and(
          whereRunScope(scopeOf(flow)),
          inArray(mobileFlowRuns.mode, ['learn', 'test']),
          eq(mobileFlowRuns.status, 'running'),
          gte(mobileFlowRuns.updatedAt, new Date(now - RUN_SILENT_MS).toISOString()),
        ),
      )
      .limit(1)
    if (running) throw new WorkspaceConflictError('Masih ada kalibrasi atau uji yang berjalan di HP ini')
    return { runId: await insertTestRun(tx, flow, actor, new Date(now).toISOString()) }
  })
}

/** Switches a tested version on; the previous one stays available to go back to. */
export async function activateFlow(
  db: DbConnection,
  workspaceId: string,
  flowId: string,
  actor: string,
  now = Date.now(),
): Promise<void> {
  await db.transaction(async (transaction) => {
    const tx = transaction as DbConnection
    const scope = scopeOf(await requireFlow(tx, workspaceId, flowId))
    await lockFlowScope(tx, scope)
    const flow = await requireFlow(tx, workspaceId, flowId)
    if (!flow.testedAt || flow.brokenAt) {
      throw new WorkspaceConflictError('Versi ini belum lolos uji di HP. Uji dulu sebelum dipakai.')
    }
    const nowIso = new Date(now).toISOString()
    await tx
      .update(mobileFlows)
      .set({ status: 'archived', updatedAt: nowIso })
      .where(and(whereFlowScope(scope), eq(mobileFlows.status, 'active'), ne(mobileFlows.id, flow.id)))
    await tx
      .update(mobileFlows)
      .set({ status: 'active', activatedAt: nowIso, activatedBy: actor, failStreak: 0, updatedAt: nowIso })
      .where(eq(mobileFlows.id, flow.id))
  })
}

/** Stops scheduled runs of this flow without losing the version. */
export async function deactivateFlow(
  db: DbConnection,
  workspaceId: string,
  flowId: string,
  now = Date.now(),
): Promise<void> {
  await requireFlow(db, workspaceId, flowId)
  await db
    .update(mobileFlows)
    .set({ status: 'archived', updatedAt: new Date(now).toISOString() })
    .where(and(eq(mobileFlows.id, flowId), eq(mobileFlows.status, 'active')))
}
