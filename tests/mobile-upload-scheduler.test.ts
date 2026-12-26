import { createHash } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { eq } from 'drizzle-orm'
import { NextRequest } from 'next/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  accounts,
  autoSchedulePublications,
  autoScheduleStages,
  contentProducts,
  contents,
  iamApplications,
  iamOrganizations,
  productAffiliateLinks,
  products,
  publicationAttempts,
  unggahanProducts,
  unggahans,
  workspaceBridges,
  workspaceDevices,
  workspaces,
} from '@/db/schema'
import {
  MOBILE_UPLOAD_LEASE_GRACE_MS,
  MOBILE_UPLOAD_LEASE_MS,
  type ClaimedMobileUploadJob,
} from '@/connector/protocol/mobile-upload-jobs'
import {
  createMobileMediaStager,
  type AdbCommandRunner,
} from '@/connector/core/mobile-media-transfer'
import {
  canonicalProfileUrl,
  createDefaultMobileMcpUploadDriver,
  createSerializedMobileToolTransport,
  type SerializedMobileToolSource,
} from '@/connector/core/mobile-platform-uploader'
import {
  createMobileUploadJobsClient,
  createMultiDeviceUploadScheduler,
} from '@/connector/core/mobile-upload-scheduler'
import { createWorkspaceInventoryClient } from '@/connector/core/workspace-inventory'
import { ensureQueueRowForPlatform } from '@/lib/api-auto-schedule'
import { handleMobileUploadMediaRequest } from '@/lib/mobile-upload-media'
import {
  checkpointMobileUploadJob,
  completeMobileUploadJob,
  handleMobileUploadJobsRequest,
  pollDueMobileUploadJobs,
} from '@/lib/mobile-upload-runner'
import { dispatchQueueMain } from '@/lib/provider-dispatch'
import type { MediaStreamObject } from '@/lib/r2'
import { assignAccountIdentityToDevice } from '@/lib/workspaces/device-account-slots'
import { proxy } from '@/proxy'
import { createTestDb } from './helpers/test-db'

type TestDb = Awaited<ReturnType<typeof createTestDb>>

const tempDirs: string[] = []
afterEach(async () => {
  vi.unstubAllEnvs()
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

function sha256(value: string | Uint8Array): string {
  return createHash('sha256').update(value).digest('hex')
}

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function bytesStream(bytes: Uint8Array, contentType: string): MediaStreamObject {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes)
      controller.close()
    },
  })
  return { body, contentType, contentLength: bytes.byteLength }
}

function createFakeAdb() {
  const remoteFiles = new Map<string, number>()
  const commands: string[][] = []
  const runAdb: AdbCommandRunner = async (args) => {
    commands.push([...args])
    const serial = args[1]
    if (args[2] === 'get-state') {
      return { stdout: 'device\n', stderr: '' }
    }
    if (args[2] === 'push') {
      const localPath = args[3]
      const remotePath = args[4]
      const { stat } = await import('node:fs/promises')
      const info = await stat(localPath)
      remoteFiles.set(`${serial}:${remotePath}`, info.size)
      return { stdout: '1 file pushed.\n', stderr: '' }
    }
    if (args[2] === 'shell' && args[3] === 'stat' && args[4] === '-c' && args[5] === '%s') {
      const remotePath = args[6]
      const size = remoteFiles.get(`${serial}:${remotePath}`)
      return { stdout: size !== undefined ? `${size}\n` : '', stderr: '' }
    }
    if (args[2] === 'shell' && args[3] === 'rm' && args[4] === '-rf') {
      const remoteDir = args[5]
      for (const key of [...remoteFiles.keys()]) {
        if (key.startsWith(`${serial}:${remoteDir}`)) remoteFiles.delete(key)
      }
      return { stdout: '', stderr: '' }
    }
    return { stdout: '', stderr: '' }
  }
  return { runAdb, remoteFiles, commands }
}

async function seedMultiPhoneWorkspace(db: TestDb) {
  const nowIso = '2099-12-05T02:00:00.000Z'
  const orgId = 'org-sched-1'
  const appId = 'app-sched-1'
  const workspaceId = 'ws-sched-1'
  const bridgeId = 'S'.repeat(21)
  const token = `wbridge_${bridgeId}_${'t'.repeat(43)}`
  const serialA = 'PHONE-A-001'
  const serialB = 'PHONE-B-002'

  await db.insert(iamOrganizations).values({ id: orgId, name: 'Livou Sched Org' })
  await db.insert(iamApplications).values({ id: appId, name: 'Livou App' })
  await db.insert(workspaces).values({
    id: workspaceId,
    organizationId: orgId,
    applicationId: appId,
    name: 'Livou Office Multi-HP',
    active: true,
  })
  await db.insert(workspaceBridges).values({
    id: bridgeId,
    workspaceId,
    name: 'Windows Office PC',
    hostId: 'host-win-01',
    credentialHash: sha256(token),
    lastSeenAt: nowIso,
  })
  await db.insert(workspaceDevices).values([
    {
      id: 'dev-hp-a',
      workspaceId,
      bridgeId,
      serial: serialA,
      name: 'HP Kantor A',
      state: 'device',
      lastSeenAt: nowIso,
    },
    {
      id: 'dev-hp-b',
      workspaceId,
      bridgeId,
      serial: serialB,
      name: 'HP Kantor B',
      state: 'device',
      lastSeenAt: nowIso,
    },
  ])

  await db.insert(products).values({
    id: 'prod-1',
    workspaceId,
    brand: 'Livou',
    name: 'Serum Glow 30ml',
    photoFilename: 'products/serum.jpg',
    shopeeLink: 'https://shopee.co.id/product/1/2',
    picName: 'Admin',
  })

  await db.insert(accounts).values([
    { id: 'acc-a1-tiktok', platform: 'tiktok', username: 'sliceoflivou' },
    { id: 'acc-a2-ig', platform: 'instagram', username: 'xyz' },
    { id: 'acc-b1-ig', platform: 'instagram', username: 'brandbeta' },
    { id: 'acc-aff-shopee', platform: 'shopee', username: 'sliceoflivou' },
  ])
  await db.insert(productAffiliateLinks).values([
    {
      id: 'pal-shopee-1',
      productId: 'prod-1',
      affiliateAccountId: 'acc-aff-shopee',
      platform: 'shopee',
      link: 'https://s.shopee.co.id/aff-serum-1',
    },
    {
      id: 'pal-tiktok-1',
      productId: 'prod-1',
      affiliateAccountId: 'acc-a1-tiktok',
      platform: 'tiktok',
      link: 'https://vt.tiktok.com/aff-serum-1',
    },
  ])

  await assignAccountIdentityToDevice(db, workspaceId, {
    deviceId: 'dev-hp-a',
    identityUsername: 'sliceoflivou',
    slotNumber: 1,
  })
  await assignAccountIdentityToDevice(db, workspaceId, {
    deviceId: 'dev-hp-a',
    identityUsername: 'xyz',
    slotNumber: 2,
  })
  await assignAccountIdentityToDevice(db, workspaceId, {
    deviceId: 'dev-hp-b',
    identityUsername: 'brandbeta',
    slotNumber: 1,
  })

  const scope = { bridgeId, workspaceId, generation: 1 }

  async function scheduleMobileContent(input: {
    contentId: string
    contentCode: string
    mediaKey: string
    username: string
    platform: 'tiktok' | 'instagram' | 'facebook' | 'shopee'
    caption: string
    scheduledAtIso: string
  }) {
    const isReel = input.mediaKey.endsWith('.mp4')
    await db.insert(contents).values({
      id: input.contentId,
      workspaceId,
      contentCode: input.contentCode,
      jenis: isReel ? 'reel' : 'single_photo',
      filename: isReel ? input.mediaKey.replace(/\.mp4$/, '_cover.jpg') : input.mediaKey,
      ...(isReel ? { videoFilename: input.mediaKey } : {}),
      accountUsername: input.username,
    })
    await db.insert(contentProducts).values({
      id: `cp-${input.contentId}`,
      workspaceId,
      contentId: input.contentId,
      productId: 'prod-1',
      position: 1,
      productName: 'Serum Glow 30ml',
      brand: 'Livou',
      shopeeLink: 'https://shopee.co.id/product/1/2',
      affiliateLink: 'https://shopee.co.id/product/1/2',
    })
    await db.insert(autoSchedulePublications).values({
      id: `pub-${input.contentId}`,
      contentId: input.contentId,
      caption: input.caption,
      commentText: '',
      commentBlocks: [],
      revision: 1,
    })
    const queueId = await ensureQueueRowForPlatform(db, input.contentId, input.platform)
    if (!queueId) throw new Error(`Expected queue row for ${input.contentId}`)
    const scheduled = await dispatchQueueMain(db, queueId, 1, input.scheduledAtIso)
    if (!scheduled.ok) throw new Error(`Failed to schedule ${input.contentId}: ${scheduled.error}`)
    const [stageRow] = await db
      .select({ id: autoScheduleStages.id })
      .from(autoScheduleStages)
      .where(eq(autoScheduleStages.queueId, queueId))
      .limit(1)
    if (!stageRow) throw new Error(`Expected main stage row for ${queueId}`)
    return { queueId, stageId: stageRow.id }
  }

  return {
    orgId,
    workspaceId,
    bridgeId,
    token,
    serialA,
    serialB,
    scope,
    scheduleMobileContent,
  }
}

function createRoutedFetch(
  db: TestDb,
  mediaPayloads: Map<string, { bytes: Uint8Array; contentType: string }>,
  getNow: () => number,
): typeof fetch {
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const parsed = new URL(url)
    const request = new Request(url, init)
    if (parsed.pathname === '/api/internal-mobile-upload/jobs') {
      return handleMobileUploadJobsRequest(request, { db, now: getNow })
    }
    if (parsed.pathname === '/api/internal-mobile-upload/media') {
      return handleMobileUploadMediaRequest(request, {
        db,
        storageConfigured: () => true,
        readStream: async (key) => {
          const hit = mediaPayloads.get(key)
          return hit ? bytesStream(hit.bytes, hit.contentType) : null
        },
      })
    }
    return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 })
  }
}

describe('proxy exemption for mobile upload jobs', () => {
  it('opens only exact /api/internal-mobile-upload/jobs and blocks subpaths with 401', async () => {
    vi.stubEnv('SESSION_SECRET', 'synthetic-session-secret')
    const exact = await proxy(
      new NextRequest('https://app.example.test/api/internal-mobile-upload/jobs', {
        method: 'POST',
      }),
    )
    expect(exact.status).toBe(200)
    const extra = await proxy(
      new NextRequest('https://app.example.test/api/internal-mobile-upload/jobs/extra', {
        method: 'POST',
      }),
    )
    expect(extra.status).toBe(401)
  })
})

describe('multi-HP parallel & per-HP serial execution scheduler', () => {
  it('runs HP A and HP B concurrently while serializing Slot 1 -> Slot 2 on HP A, creates Unggahan rows, and cleans up staged files', async () => {
    const db = await createTestDb()
    const env = await seedMultiPhoneWorkspace(db)
    const stagingRoot = await mkdtemp(path.join(tmpdir(), 'livou-sched-stage-'))
    tempDirs.push(stagingRoot)

    const videoA1 = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70])
    const photoA2 = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
    const photoB1 = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])
    const mediaPayloads = new Map([
      ['contents/010-R/clip_a1.mp4', { bytes: videoA1, contentType: 'video/mp4' }],
      ['contents/011-S/photo_a2.jpg', { bytes: photoA2, contentType: 'image/jpeg' }],
      ['contents/012-S/photo_b1.png', { bytes: photoB1, contentType: 'image/png' }],
    ])

    const jobA1 = await env.scheduleMobileContent({
      contentId: 'c-a1',
      contentCode: '010-R',
      mediaKey: 'contents/010-R/clip_a1.mp4',
      username: 'sliceoflivou',
      platform: 'tiktok',
      caption: 'Promo TikTok HP A Slot 1',
      scheduledAtIso: '2099-12-05T10:00:00+07:00',
    })
    const jobA2 = await env.scheduleMobileContent({
      contentId: 'c-a2',
      contentCode: '011-S',
      mediaKey: 'contents/011-S/photo_a2.jpg',
      username: 'xyz',
      platform: 'instagram',
      caption: 'Promo IG HP A Slot 2',
      scheduledAtIso: '2099-12-05T11:00:00+07:00',
    })
    const jobB1 = await env.scheduleMobileContent({
      contentId: 'c-b1',
      contentCode: '012-S',
      mediaKey: 'contents/012-S/photo_b1.png',
      username: 'brandbeta',
      platform: 'instagram',
      caption: 'Promo IG HP B Slot 1',
      scheduledAtIso: '2099-12-05T10:00:00+07:00',
    })

    let nowMs = Date.parse('2099-12-05T10:05:00+07:00')
    const routedFetch = createRoutedFetch(db, mediaPayloads, () => nowMs)
    const fakeAdb = createFakeAdb()
    const origin = 'https://affiliate.livougroup.com'

    const jobsClient = createMobileUploadJobsClient({
      origin,
      credential: env.token,
      fetch: routedFetch,
    })
    const mediaStager = createMobileMediaStager({
      origin,
      credential: env.token,
      stagingRoot,
      runAdb: fakeAdb.runAdb,
      fetch: routedFetch,
    })

    const a1Entered = deferred()
    const b1Entered = deferred()
    const releaseBoth = deferred()
    const startedEvents: Array<{ serial: string; username: string; fence: number; concurrentCount: number }> = []
    let currentInDriver = 0
    let maxConcurrent = 0

    const scheduler = createMultiDeviceUploadScheduler({
      jobsClient,
      mediaStager,
      renewIntervalMs: 0,
      listDevices: async () => [
        { id: env.serialA, name: 'HP Kantor A', state: 'online' },
        { id: env.serialB, name: 'HP Kantor B', state: 'online' },
      ],
      uploadDriver: async (job, staged) => {
        currentInDriver += 1
        maxConcurrent = Math.max(maxConcurrent, currentInDriver)
        startedEvents.push({
          serial: job.deviceSerial,
          username: job.expectedUsername,
          fence: job.fence,
          concurrentCount: currentInDriver,
        })
        expect(staged.items.length).toBe(1)
        expect(fakeAdb.remoteFiles.has(`${job.deviceSerial}:${staged.items[0].remotePath}`)).toBe(true)

        if (job.contentId === 'c-a1') {
          a1Entered.resolve()
          await releaseBoth.promise
        } else if (job.contentId === 'c-b1') {
          b1Entered.resolve()
          await releaseBoth.promise
        }

        currentInDriver -= 1
        return {
          outcome: 'published',
          publishedUrl: canonicalProfileUrl(job.platform, job.expectedUsername),
          publishedAt: new Date(nowMs).toISOString(),
        }
      },
    })

    // Tick 1: claims HP A Slot 1 (@sliceoflivou) and HP B Slot 1 (@brandbeta) in parallel.
    const tick1 = await scheduler.runTick()
    expect(tick1.claimedCount).toBe(2)
    await Promise.all([a1Entered.promise, b1Entered.promise])
    expect(maxConcurrent).toBe(2)
    expect(scheduler.activeSerials().sort()).toEqual([env.serialA, env.serialB])

    // Advance clock to @xyz's 11:00 block while HP A is still busy with jobA1:
    // Tick 2 must NOT claim HP A Slot 2 yet (strictly serial per HP).
    nowMs = Date.parse('2099-12-05T11:01:00+07:00')
    const tick2 = await scheduler.runTick()
    expect(tick2.claimedCount).toBe(0)

    releaseBoth.resolve()
    await scheduler.waitForIdle()

    // Tick 3: HP A is now idle and claims Slot 2 (@xyz) with monotonic fence = 2.
    const tick3 = await scheduler.runTick()
    expect(tick3.claimedCount).toBe(1)
    await scheduler.waitForIdle()

    const hpAEvents = startedEvents.filter((e) => e.serial === env.serialA)
    expect(hpAEvents.map((e) => [e.username, e.fence])).toEqual([
      ['sliceoflivou', 1],
      ['xyz', 2],
    ])
    const hpBEvents = startedEvents.filter((e) => e.serial === env.serialB)
    expect(hpBEvents.map((e) => [e.username, e.fence])).toEqual([['brandbeta', 1]])

    // Verify all 3 Unggahan rows + unggahan_products were recorded with method='auto' and providerId='mobile-mcp'.
    const allUnggahan = await db.select().from(unggahans)
    expect(allUnggahan).toHaveLength(3)
    for (const row of allUnggahan) {
      expect(row.method).toBe('auto')
      expect(row.providerId).toBe('mobile-mcp')
      const linkedProducts = await db
        .select()
        .from(unggahanProducts)
        .where(eq(unggahanProducts.unggahanId, row.id))
      expect(linkedProducts.map((p) => p.productId)).toEqual(['prod-1'])
    }

    // Verify stages completed, device locks released, and remote /sdcard/DCIM/LivouUpload cleaned up.
    const stages = await db.select().from(autoScheduleStages)
    expect(stages.filter((s) => [jobA1.stageId, jobA2.stageId, jobB1.stageId].includes(s.id)).every((s) => s.status === 'completed')).toBe(true)

    const devices = await db.select().from(workspaceDevices)
    expect(devices.every((d) => d.activeJobId === null && d.leaseExpiresAt === null)).toBe(true)
    expect(fakeAdb.remoteFiles.size).toBe(0)
    expect(
      fakeAdb.commands.some(
        (cmd) => cmd[2] === 'shell' && cmd[3] === 'rm' && cmd[4] === '-rf' && cmd[5].includes('/sdcard/DCIM/LivouUpload/'),
      ),
    ).toBe(true)
  })

  it('uploads a job whose generated ID starts with a dash, like one in 64 does', async () => {
    const db = await createTestDb()
    const env = await seedMultiPhoneWorkspace(db)
    const stagingRoot = await mkdtemp(path.join(tmpdir(), 'livou-sched-dash-'))
    tempDirs.push(stagingRoot)
    const job = await env.scheduleMobileContent({
      contentId: 'c-dash',
      contentCode: '030-S',
      mediaKey: 'contents/030-S/photo.jpg',
      username: 'sliceoflivou',
      platform: 'tiktok',
      caption: 'ID berawalan tanda hubung',
      scheduledAtIso: '2099-12-05T10:00:00+07:00',
    })
    const stageId = '-XUMK10nMs9ruMJ3fX1da'
    await db.update(autoScheduleStages).set({ id: stageId }).where(eq(autoScheduleStages.id, job.stageId))

    const nowMs = Date.parse('2099-12-05T10:05:00+07:00')
    const media = new Map([
      ['contents/030-S/photo.jpg', { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), contentType: 'image/jpeg' }],
    ])
    const routedFetch = createRoutedFetch(db, media, () => nowMs)
    const fakeAdb = createFakeAdb()
    const origin = 'https://affiliate.livougroup.com'
    const statuses: string[] = []
    const scheduler = createMultiDeviceUploadScheduler({
      jobsClient: createMobileUploadJobsClient({ origin, credential: env.token, fetch: routedFetch }),
      mediaStager: createMobileMediaStager({ origin, credential: env.token, stagingRoot, runAdb: fakeAdb.runAdb, fetch: routedFetch }),
      renewIntervalMs: 0,
      onStatusChange: (status) => statuses.push(status),
      listDevices: async () => [{ id: env.serialA, name: 'HP Kantor A', state: 'online' }],
      uploadDriver: async (claimed) => ({
        outcome: 'published',
        publishedUrl: canonicalProfileUrl(claimed.platform, claimed.expectedUsername),
        publishedAt: new Date(nowMs).toISOString(),
      }),
    })
    await scheduler.runTick()
    await scheduler.waitForIdle()

    const [stage] = await db.select().from(autoScheduleStages).where(eq(autoScheduleStages.id, stageId))
    expect(stage).toMatchObject({ status: 'completed', failureCode: null })
    expect(statuses).toContain('Auto upload aktif · 1 HP mengunggah (1 HP online)')
    // Always an absolute path, so the dash can never be read as an option.
    const folders = fakeAdb.commands.filter((cmd) => cmd.some((part) => part.includes(stageId)))
    expect(folders.length).toBeGreaterThan(0)
    expect(folders.flat().filter((part) => part.startsWith(stageId))).toEqual([])
  })

  it('marks pre-publish media staging failures as failed, logs attempt, and frees the phone', async () => {
    const db = await createTestDb()
    const env = await seedMultiPhoneWorkspace(db)
    const stagingRoot = await mkdtemp(path.join(tmpdir(), 'livou-sched-fail-'))
    tempDirs.push(stagingRoot)

    const job = await env.scheduleMobileContent({
      contentId: 'c-fail',
      contentCode: '020-S',
      mediaKey: 'contents/020-S/missing.jpg',
      username: 'sliceoflivou',
      platform: 'tiktok',
      caption: 'Akan gagal saat stage media',
      scheduledAtIso: '2099-12-05T10:00:00+07:00',
    })

    const nowMs = Date.parse('2099-12-05T10:05:00+07:00')
    // Empty mediaPayloads -> R2 returns 404 during media download -> pre-publish media_stage_failed.
    const routedFetch = createRoutedFetch(db, new Map(), () => nowMs)
    const fakeAdb = createFakeAdb()
    const origin = 'https://affiliate.livougroup.com'

    const scheduler = createMultiDeviceUploadScheduler({
      jobsClient: createMobileUploadJobsClient({ origin, credential: env.token, fetch: routedFetch }),
      mediaStager: createMobileMediaStager({
        origin,
        credential: env.token,
        stagingRoot,
        runAdb: fakeAdb.runAdb,
        fetch: routedFetch,
      }),
      renewIntervalMs: 0,
      listDevices: async () => [{ id: env.serialA, name: 'HP Kantor A', state: 'online' }],
      uploadDriver: vi.fn(async () => {
        throw new Error('Driver must not run when media staging fails')
      }),
    })

    await scheduler.runTick()
    await scheduler.waitForIdle()

    const [stage] = await db
      .select()
      .from(autoScheduleStages)
      .where(eq(autoScheduleStages.id, job.stageId))
    expect(stage.status).toBe('failed')
    expect(stage.failureCode).toBe('media_stage_failed')

    const attempts = await db
      .select()
      .from(publicationAttempts)
      .where(eq(publicationAttempts.queueId, job.queueId))
    expect(attempts).toHaveLength(1)
    expect(attempts[0].failureCode).toBe('media_stage_failed')

    const [device] = await db
      .select()
      .from(workspaceDevices)
      .where(eq(workspaceDevices.id, 'dev-hp-a'))
    expect(device.activeJobId).toBeNull()
    expect(await db.select().from(unggahans)).toHaveLength(0)
  })

  it('marks post-tap uncertain outcomes as unknown and never auto-retries them', async () => {
    const db = await createTestDb()
    const env = await seedMultiPhoneWorkspace(db)
    const stagingRoot = await mkdtemp(path.join(tmpdir(), 'livou-sched-uncertain-'))
    tempDirs.push(stagingRoot)

    const job = await env.scheduleMobileContent({
      contentId: 'c-uncertain',
      contentCode: '030-S',
      mediaKey: 'contents/030-S/pic.jpg',
      username: 'sliceoflivou',
      platform: 'tiktok',
      caption: 'Batas aman pasca klik terbitkan',
      scheduledAtIso: '2099-12-05T10:00:00+07:00',
    })

    const nowMs = Date.parse('2099-12-05T10:05:00+07:00')
    const routedFetch = createRoutedFetch(
      db,
      new Map([['contents/030-S/pic.jpg', { bytes: new Uint8Array([1, 2, 3, 4]), contentType: 'image/jpeg' }]]),
      () => nowMs,
    )
    const fakeAdb = createFakeAdb()
    const origin = 'https://affiliate.livougroup.com'
    const jobsClient = createMobileUploadJobsClient({ origin, credential: env.token, fetch: routedFetch })

    const scheduler = createMultiDeviceUploadScheduler({
      jobsClient,
      mediaStager: createMobileMediaStager({
        origin,
        credential: env.token,
        stagingRoot,
        runAdb: fakeAdb.runAdb,
        fetch: routedFetch,
      }),
      renewIntervalMs: 0,
      listDevices: async () => [{ id: env.serialA, name: 'HP Kantor A', state: 'online' }],
      uploadDriver: async () => ({
        outcome: 'uncertain',
        failureCode: 'publish_outcome_uncertain',
        failureMessage: 'Tombol terbitkan sudah ditekan tetapi koneksi terputus',
      }),
    })

    await scheduler.runTick()
    await scheduler.waitForIdle()

    const [stage] = await db
      .select()
      .from(autoScheduleStages)
      .where(eq(autoScheduleStages.id, job.stageId))
    expect(stage.status).toBe('unknown')
    expect(stage.failureCode).toBe('publish_outcome_uncertain')

    const [device] = await db
      .select()
      .from(workspaceDevices)
      .where(eq(workspaceDevices.id, 'dev-hp-a'))
    expect(device.activeJobId).toBeNull()

    // Subsequent poll must NEVER re-claim an unknown stage.
    const nextPoll = await jobsClient.pollDueJobs([env.serialA])
    expect(nextPoll).toEqual([])
  })

  it('recovers expired leases after grace (claimed -> failed, running -> unknown) and rejects stale-fence completion with 409', async () => {
    const db = await createTestDb()
    const env = await seedMultiPhoneWorkspace(db)

    const j1 = await env.scheduleMobileContent({
      contentId: 'c-lease-claimed',
      contentCode: '040-S',
      mediaKey: 'contents/040-S/a.jpg',
      username: 'sliceoflivou',
      platform: 'tiktok',
      caption: 'Job 1 crash sebelum publishing',
      scheduledAtIso: '2099-12-05T10:00:00+07:00',
    })
    const j2 = await env.scheduleMobileContent({
      contentId: 'c-lease-running',
      contentCode: '041-S',
      mediaKey: 'contents/041-S/b.jpg',
      username: 'xyz',
      platform: 'instagram',
      caption: 'Job 2 crash saat publishing',
      scheduledAtIso: '2099-12-05T11:00:00+07:00',
    })

    const t0 = Date.parse('2099-12-05T10:02:00+07:00')
    const claimed1 = await pollDueMobileUploadJobs(db, env.scope, [env.serialA], t0)
    expect(claimed1).toHaveLength(1)
    expect(claimed1[0].stageId).toBe(j1.stageId)
    expect(claimed1[0].fence).toBe(1)

    // Before lease + grace expires, phone stays locked.
    const midPoll = await pollDueMobileUploadJobs(
      db,
      env.scope,
      [env.serialA],
      t0 + MOBILE_UPLOAD_LEASE_MS + MOBILE_UPLOAD_LEASE_GRACE_MS - 1_000,
    )
    expect(midPoll).toEqual([])

    // After lease + grace expires while still `claimed`, j1 -> `failed` and j2 (at 11:00) is claimed with fence = 2.
    const t1 = Date.parse('2099-12-05T11:02:00+07:00')
    const claimed2 = await pollDueMobileUploadJobs(db, env.scope, [env.serialA], t1)
    expect(claimed2).toHaveLength(1)
    expect(claimed2[0].stageId).toBe(j2.stageId)
    expect(claimed2[0].fence).toBe(2)

    const [stage1] = await db
      .select()
      .from(autoScheduleStages)
      .where(eq(autoScheduleStages.id, j1.stageId))
    expect(stage1.status).toBe('failed')
    expect(stage1.failureCode).toBe('lease_expired_before_publish')

    // Late completion with stale fence 1 must return HTTP 409.
    const staleRes = await handleMobileUploadJobsRequest(
      new Request('https://affiliate.livougroup.com/api/internal-mobile-upload/jobs', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${env.token}`,
        },
        body: JSON.stringify({
          action: 'complete_job',
          stageId: claimed1[0].stageId,
          deviceSerial: env.serialA,
          fence: claimed1[0].fence,
          claimToken: claimed1[0].claimToken,
          outcome: 'published',
          publishedUrl: 'https://www.tiktok.com/@sliceoflivou',
        }),
      }),
      { db, now: () => t1 + 5_000 },
    )
    expect(staleRes.status).toBe(409)

    // Transition j2 to `running` via checkpoint_job(phase: 'publishing'), then let it expire -> `unknown`.
    await checkpointMobileUploadJob(
      db,
      env.scope,
      {
        stageId: claimed2[0].stageId,
        deviceSerial: env.serialA,
        fence: claimed2[0].fence,
        claimToken: claimed2[0].claimToken,
        phase: 'publishing',
      },
      t1 + 10_000,
    )

    const t2 = t1 + 10_000 + MOBILE_UPLOAD_LEASE_MS + MOBILE_UPLOAD_LEASE_GRACE_MS + 1_000
    const afterRunningExpire = await pollDueMobileUploadJobs(db, env.scope, [env.serialA], t2)
    expect(afterRunningExpire).toEqual([])

    const [stage2] = await db
      .select()
      .from(autoScheduleStages)
      .where(eq(autoScheduleStages.id, j2.stageId))
    expect(stage2.status).toBe('unknown')
    expect(stage2.failureCode).toBe('lease_expired_uncertain')

    const [device] = await db
      .select()
      .from(workspaceDevices)
      .where(eq(workspaceDevices.id, 'dev-hp-a'))
    expect(device.activeJobId).toBeNull()
    expect(device.leaseExpiresAt).toBeNull()

    // Ensure completeMobileUploadJob rejects stale fence directly too.
    await expect(
      completeMobileUploadJob(
        db,
        env.scope,
        {
          stageId: claimed2[0].stageId,
          deviceSerial: env.serialA,
          fence: claimed2[0].fence,
          claimToken: claimed2[0].claimToken,
          outcome: 'published',
          publishedUrl: 'https://www.instagram.com/xyz/',
        },
        t2 + 1_000,
      ),
    ).rejects.toThrow(/tidak lagi berlaku/)
  })
})

describe('serialized Mobile MCP transport & default platform uploader', () => {
  it('serializes overlapping calls from two concurrent phone workers without hitting NativeMobileMcp busy errors', async () => {
    let busy = false
    const screenStepByDevice = new Map<string, number>()
    const launchedPackages = new Map<string, string>()

    const fakeMcp: SerializedMobileToolSource = {
      async callTool(name, input) {
        if (busy) throw new Error('Native Mobile MCP session busy')
        busy = true
        try {
          await new Promise((resolve) => setTimeout(resolve, 5))
          const serial = String(input.device ?? '')
          if (name === 'mobile_list_apps') {
            return {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify(['com.ss.android.ugc.trill', 'com.instagram.android']),
                },
              ],
            } satisfies CallToolResult
          }
          if (name === 'mobile_launch_app') {
            launchedPackages.set(serial, String(input.packageName ?? ''))
            screenStepByDevice.set(serial, 0)
            return { content: [{ type: 'text', text: 'launched' }] }
          }
          if (name === 'mobile_list_elements_on_screen') {
            const step = screenStepByDevice.get(serial) ?? 0
            screenStepByDevice.set(serial, step + 1)
            const screens = [
              [{ ref: 'btn-create', text: 'Create', coordinates: { x: 500, y: 1800, width: 100, height: 100 } }],
              [{ ref: 'media-01', text: '01_item.mp4', coordinates: { x: 100, y: 300, width: 200, height: 200 } }],
              [{ ref: 'btn-next', text: 'Berikutnya', coordinates: { x: 900, y: 1800, width: 120, height: 80 } }],
              [
                { ref: 'cap-input', text: 'Tulis keterangan', coordinates: { x: 100, y: 400, width: 800, height: 200 } },
                { ref: 'btn-publish', text: 'Posting', coordinates: { x: 800, y: 1850, width: 200, height: 90 } },
              ],
              [{ ref: 'btn-publish', text: 'Posting', coordinates: { x: 800, y: 1850, width: 200, height: 90 } }],
              [{ ref: 'banner-ok', text: 'Berhasil terunggah', coordinates: { x: 100, y: 100, width: 600, height: 60 } }],
            ]
            return {
              content: [{ type: 'text', text: JSON.stringify(screens[Math.min(step, screens.length - 1)]) }],
            }
          }
          return { content: [{ type: 'text', text: 'ok' }] }
        } finally {
          busy = false
        }
      },
    }

    const transport = createSerializedMobileToolTransport(fakeMcp)
    const driver = createDefaultMobileMcpUploadDriver(transport, { stepDelayMs: 0 })

    const makeJob = (
      serial: string,
      platform: 'tiktok' | 'instagram',
      username: string,
    ): ClaimedMobileUploadJob => ({
      stageId: `stage-${serial}`,
      queueId: `queue-${serial}`,
      contentId: `content-${serial}`,
      contentCode: '001-R',
      workspaceId: 'ws-1',
      deviceId: `dev-${serial}`,
      deviceName: `HP ${serial}`,
      deviceSerial: serial,
      slotNumber: 1,
      accountId: `acc-${serial}`,
      expectedUsername: username,
      platform,
      caption: 'Caption promo',
      productNames: ['Serum Glow'],
      scheduledAt: '2099-12-05T10:00:00+07:00',
      claimToken: 'x'.repeat(43),
      fence: 1,
      leaseExpiresAt: '2099-12-05T10:03:00+07:00',
    })

    const makeStaged = (serial: string) => ({
      jobId: `stage-${serial}`,
      queueId: `queue-${serial}`,
      deviceSerial: serial,
      localDir: `/tmp/${serial}`,
      remoteDir: `/sdcard/DCIM/LivouUpload/stage-${serial}`,
      items: [
        {
          index: 0,
          objectKey: 'contents/001-R/clip.mp4',
          kind: 'video' as const,
          fileName: '01_item.mp4',
          localPath: `/tmp/${serial}/01_item.mp4`,
          remotePath: `/sdcard/DCIM/LivouUpload/stage-${serial}/01_item.mp4`,
          bytes: 1024,
          sha256: 'a'.repeat(64),
        },
      ],
      cleanup: async () => {},
    })

    const [resA, resB] = await Promise.all([
      driver(makeJob('HP-A', 'tiktok', 'sliceoflivou'), makeStaged('HP-A')),
      driver(makeJob('HP-B', 'instagram', 'brandbeta'), makeStaged('HP-B')),
    ])

    expect(resA).toEqual(
      expect.objectContaining({
        outcome: 'published',
        publishedUrl: 'https://www.tiktok.com/@sliceoflivou',
      }),
    )
    expect(resB).toEqual(
      expect.objectContaining({
        outcome: 'published',
        publishedUrl: 'https://www.instagram.com/brandbeta/',
      }),
    )
    expect(launchedPackages.get('HP-A')).toBe('com.ss.android.ugc.trill')
    expect(launchedPackages.get('HP-B')).toBe('com.instagram.android')
  })

  it('classifies post-publish tap transport error as uncertain and pre-publish missing app as failed', async () => {
    const missingAppDriver = createDefaultMobileMcpUploadDriver(
      async (_serial, tool) => {
        if (tool === 'mobile_list_apps') {
          return { content: [{ type: 'text', text: JSON.stringify(['com.other.app']) }] }
        }
        return { content: [{ type: 'text', text: 'ok' }] }
      },
      { stepDelayMs: 0 },
    )

    const baseJob: ClaimedMobileUploadJob = {
      stageId: 'stage-err',
      queueId: 'queue-err',
      contentId: 'content-err',
      contentCode: '009-R',
      workspaceId: 'ws-1',
      deviceId: 'dev-1',
      deviceName: 'HP Test',
      deviceSerial: 'HP-ERR',
      slotNumber: 1,
      accountId: 'acc-1',
      expectedUsername: 'sliceoflivou',
      platform: 'shopee',
      caption: '',
      productNames: [],
      scheduledAt: '2099-12-05T10:00:00+07:00',
      claimToken: 'y'.repeat(43),
      fence: 1,
      leaseExpiresAt: '2099-12-05T10:03:00+07:00',
    }
    const baseStaged = {
      jobId: 'stage-err',
      queueId: 'queue-err',
      deviceSerial: 'HP-ERR',
      localDir: '/tmp/err',
      remoteDir: '/sdcard/DCIM/LivouUpload/stage-err',
      items: [
        {
          index: 0,
          objectKey: 'contents/009-R/clip.mp4',
          kind: 'video' as const,
          fileName: '01_item.mp4',
          localPath: '/tmp/err/01_item.mp4',
          remotePath: '/sdcard/DCIM/LivouUpload/stage-err/01_item.mp4',
          bytes: 512,
          sha256: 'b'.repeat(64),
        },
      ],
      cleanup: async () => {},
    }

    const missingResult = await missingAppDriver(baseJob, baseStaged)
    expect(missingResult).toEqual(
      expect.objectContaining({ outcome: 'failed', failureCode: 'app_not_installed' }),
    )

    let screenIdx = 0
    const postTapCrashDriver = createDefaultMobileMcpUploadDriver(
      async (_serial, tool, args) => {
        if (tool === 'mobile_list_apps') {
          return { content: [{ type: 'text', text: JSON.stringify(['com.shopee.id']) }] }
        }
        if (tool === 'mobile_list_elements_on_screen') {
          screenIdx += 1
          if (screenIdx === 1) {
            return {
              content: [{ type: 'text', text: JSON.stringify([{ ref: 'c1', text: 'Create' }]) }],
            }
          }
          if (screenIdx === 2) {
            return {
              content: [{ type: 'text', text: JSON.stringify([{ ref: 'm1', text: '01_item.mp4' }]) }],
            }
          }
          return {
            content: [{ type: 'text', text: JSON.stringify([{ ref: 'p1', text: 'Terbitkan' }]) }],
          }
        }
        if (tool === 'mobile_click_on_screen_at_coordinates' && args.ref === 'p1') {
          throw new Error('USB cable disconnected during publish tap')
        }
        return { content: [{ type: 'text', text: 'ok' }] }
      },
      { stepDelayMs: 0 },
    )

    const crashResult = await postTapCrashDriver(baseJob, baseStaged)
    expect(crashResult).toEqual(
      expect.objectContaining({ outcome: 'uncertain', failureCode: 'publish_outcome_uncertain' }),
    )
  })
})

describe('workspaceInventoryClient.heartbeatDevices', () => {
  it('deduplicates and reports multiple Android phones in one internal heartbeat', async () => {
    const bridgeId = 'M'.repeat(21)
    const token = `wbridge_${bridgeId}_${'n'.repeat(43)}`
    const send = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ ok: true }))
    const client = createWorkspaceInventoryClient(
      'https://affiliate.livougroup.com',
      bridgeId,
      send,
      'internal',
    )

    await client.heartbeatDevices(token, [
      { id: 'HP-1', name: 'Samsung A55', state: 'online' },
      { id: 'HP-2', name: 'Redmi Note 13', state: 'offline' },
      { id: 'HP-1', name: 'Duplicate Ignored', state: 'online' },
    ])

    expect(send).toHaveBeenCalledOnce()
    expect(JSON.parse(String(send.mock.calls[0][1]?.body))).toEqual({
      action: 'heartbeat',
      devices: [
        { serial: 'HP-1', name: 'Samsung A55', state: 'device' },
        { serial: 'HP-2', name: 'Redmi Note 13', state: 'offline' },
      ],
    })
  })
})
