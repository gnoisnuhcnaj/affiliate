import { createHash } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { eq } from 'drizzle-orm'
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
  workspaceBridges,
  workspaceDevices,
  workspaces,
} from '@/db/schema'
import { createMobileMediaStager, type AdbCommandRunner } from '@/connector/core/mobile-media-transfer'
import {
  createDefaultMobileMcpUploadDriver,
  detectScreenshotMimeFromBytes,
} from '@/connector/core/mobile-platform-uploader'
import {
  createMobileUploadJobsClient,
  createMultiDeviceUploadScheduler,
} from '@/connector/core/mobile-upload-scheduler'
import { ensureQueueRowForPlatform } from '@/lib/api-auto-schedule'
import { readMediaInventory } from '@/lib/media-storage-audit'
import {
  buildFailureAlertKey,
  collectIssueContentIds,
  diffUnseenFailureAlerts,
  type UploadFailureAlertItem,
} from '@/lib/mobile-upload-alert-types'
import { listActiveUploadFailureAlerts } from '@/lib/mobile-upload-alerts'
import { handleMobileUploadMediaRequest } from '@/lib/mobile-upload-media'
import {
  completeMobileUploadJob,
  handleMobileUploadJobsRequest,
  pollDueMobileUploadJobs,
} from '@/lib/mobile-upload-runner'
import { listStages } from '@/lib/publication-stages'
import { dispatchQueueMain } from '@/lib/provider-dispatch'
import type { MediaStreamObject } from '@/lib/r2'
import { assignAccountIdentityToDevice } from '@/lib/workspaces/device-account-slots'
import { createTestDb } from './helpers/test-db'

type TestDb = Awaited<ReturnType<typeof createTestDb>>

const tempDirs: string[] = []
afterEach(async () => {
  vi.restoreAllMocks()
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

// Minimal valid 1x1 PNG file bytes.
const SAMPLE_PNG_BYTES = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
)
const SAMPLE_PNG_BASE64 = SAMPLE_PNG_BYTES.toString('base64')

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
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

function createFakeAdb(): AdbCommandRunner {
  const remoteSizes = new Map<string, number>()
  return async (args) => {
    const serial = args[1]
    if (args[2] === 'get-state') return { stdout: 'device\n', stderr: '' }
    if (args[2] === 'push') {
      const { stat } = await import('node:fs/promises')
      const info = await stat(args[3])
      remoteSizes.set(`${serial}:${args[4]}`, info.size)
      return { stdout: '1 file pushed.\n', stderr: '' }
    }
    if (args[2] === 'shell' && args[3] === 'stat' && args[4] === '-c' && args[5] === '%s') {
      const size = remoteSizes.get(`${serial}:${args[6]}`)
      return { stdout: size !== undefined ? `${size}\n` : '', stderr: '' }
    }
    return { stdout: '', stderr: '' }
  }
}

async function seedPhoneWorkspace(db: TestDb) {
  const nowIso = '2099-12-05T02:00:00.000Z'
  const orgId = 'org-alert-1'
  const appId = 'app-alert-1'
  const workspaceId = 'ws-alert-1'
  const bridgeId = 'F'.repeat(21)
  const token = `wbridge_${bridgeId}_${'k'.repeat(43)}`
  const serial = 'PHONE-ALERT-01'

  await db.insert(iamOrganizations).values({ id: orgId, name: 'Livou Alert Org' })
  await db.insert(iamApplications).values({ id: appId, name: 'Livou App' })
  await db.insert(workspaces).values({
    id: workspaceId,
    organizationId: orgId,
    applicationId: appId,
    name: 'Livou Alert Office',
    active: true,
  })
  await db.insert(workspaceBridges).values({
    id: bridgeId,
    workspaceId,
    name: 'Windows Office PC',
    hostId: 'host-alert-pc',
    credentialHash: sha256(token),
    lastSeenAt: nowIso,
  })
  await db.insert(workspaceDevices).values({
    id: 'dev-alert-a',
    workspaceId,
    bridgeId,
    serial,
    name: 'Samsung A55 Kantor',
    state: 'device',
    lastSeenAt: nowIso,
  })
  await db.insert(products).values({
    id: 'prod-alert-1',
    workspaceId,
    brand: 'Livou',
    name: 'Lip Tint Velvet',
    photoFilename: 'products/liptint.jpg',
    shopeeLink: 'https://shopee.co.id/product/9/1',
    picName: 'Admin',
  })
  await db.insert(accounts).values([
    { id: 'acc-tiktok', platform: 'tiktok', username: 'sliceoflivou' },
    { id: 'acc-ig', platform: 'instagram', username: 'sliceoflivou' },
    { id: 'acc-shopee', platform: 'shopee', username: 'sliceoflivou' },
  ])
  await db.insert(productAffiliateLinks).values([
    {
      id: 'pal-tiktok',
      productId: 'prod-alert-1',
      affiliateAccountId: 'acc-tiktok',
      platform: 'tiktok',
      link: 'https://vt.tiktok.com/aff-lip',
    },
    {
      id: 'pal-shopee',
      productId: 'prod-alert-1',
      affiliateAccountId: 'acc-shopee',
      platform: 'shopee',
      link: 'https://s.shopee.co.id/aff-lip',
    },
  ])
  await assignAccountIdentityToDevice(db, workspaceId, {
    deviceId: 'dev-alert-a',
    identityUsername: 'sliceoflivou',
    slotNumber: 1,
  })

  async function schedule(input: {
    contentId: string
    contentCode: string
    mediaKey: string
    platform: 'tiktok' | 'instagram'
    scheduledAt: string
  }) {
    const isReel = input.mediaKey.endsWith('.mp4')
    await db.insert(contents).values({
      id: input.contentId,
      workspaceId,
      contentCode: input.contentCode,
      jenis: isReel ? 'reel' : 'single_photo',
      filename: isReel ? input.mediaKey.replace(/\.mp4$/, '_cover.jpg') : input.mediaKey,
      ...(isReel ? { videoFilename: input.mediaKey } : {}),
      accountUsername: 'sliceoflivou',
    })
    await db.insert(contentProducts).values({
      id: `cp-${input.contentId}`,
      workspaceId,
      contentId: input.contentId,
      productId: 'prod-alert-1',
      position: 1,
      productName: 'Lip Tint Velvet',
      brand: 'Livou',
      shopeeLink: 'https://shopee.co.id/product/9/1',
      affiliateLink: 'https://shopee.co.id/product/9/1',
    })
    await db.insert(autoSchedulePublications).values({
      id: `pub-${input.contentId}`,
      contentId: input.contentId,
      caption: 'Promo spesial hari ini',
      commentText: '',
      commentBlocks: [],
      revision: 1,
    })
    const queueId = await ensureQueueRowForPlatform(db, input.contentId, input.platform)
    if (!queueId) throw new Error('Expected queueId')
    const dispatched = await dispatchQueueMain(db, queueId, 1, input.scheduledAt)
    if (!dispatched.ok) throw new Error(dispatched.error)
    const [stage] = await db
      .select({ id: autoScheduleStages.id })
      .from(autoScheduleStages)
      .where(eq(autoScheduleStages.queueId, queueId))
      .limit(1)
    return { queueId, stageId: stage.id }
  }

  return {
    workspaceId,
    bridgeId,
    token,
    serial,
    scope: { workspaceId, bridgeId, generation: 1 },
    schedule,
  }
}

describe('Fase 5: failure phone screenshot persistence, storage audit, and alert feed', () => {
  it('captures PNG screenshot on login_required failure, stores it under agent/screenshots/, audits it, exposes alert feed, and clears on retry success', async () => {
    const db = await createTestDb()
    const env = await seedPhoneWorkspace(db)
    const stagingRoot = await mkdtemp(path.join(tmpdir(), 'livou-alert-stage-'))
    tempDirs.push(stagingRoot)

    const scheduled = await env.schedule({
      contentId: 'c-login-fail',
      contentCode: '051-S',
      mediaKey: 'contents/051-S/051-S_01_cover.jpg',
      platform: 'instagram',
      scheduledAt: '2099-12-05T10:00:00+07:00',
    })

    const storedScreenshots = new Map<string, { bytes: Uint8Array; contentType: string }>()
    const mediaMap = new Map([
      ['contents/051-S/051-S_01_cover.jpg', { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), contentType: 'image/jpeg' }],
    ])
    let clockMs = Date.parse('2099-12-05T10:05:00+07:00')

    const routedFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      const parsed = new URL(url)
      const request = new Request(url, init)
      if (parsed.pathname === '/api/internal-mobile-upload/jobs') {
        return handleMobileUploadJobsRequest(request, {
          db,
          now: () => clockMs,
          storageReady: () => true,
          storeScreenshot: async (key, bytes, contentType) => {
            storedScreenshots.set(key, { bytes, contentType })
          },
        })
      }
      if (parsed.pathname === '/api/internal-mobile-upload/media') {
        return handleMobileUploadMediaRequest(request, {
          db,
          storageConfigured: () => true,
          readStream: async (key) => {
            const hit = mediaMap.get(key)
            return hit ? bytesStream(hit.bytes, hit.contentType) : null
          },
        })
      }
      return new Response('Not found', { status: 404 })
    }

    const driver = createDefaultMobileMcpUploadDriver(
      async (_serial, tool) => {
        if (tool === 'mobile_list_apps') {
          return { content: [{ type: 'text', text: JSON.stringify(['com.instagram.android']) }] }
        }
        if (tool === 'mobile_list_elements_on_screen') {
          return {
            content: [{ type: 'text', text: JSON.stringify([{ ref: 'btn-login', text: 'Log in' }]) }],
          }
        }
        if (tool === 'mobile_take_screenshot') {
          return {
            content: [{ type: 'image', data: SAMPLE_PNG_BASE64, mimeType: 'image/png' }],
          }
        }
        return { content: [{ type: 'text', text: 'ok' }] }
      },
      { stepDelayMs: 0 },
    )

    const origin = 'https://affiliate.livougroup.com'
    const scheduler = createMultiDeviceUploadScheduler({
      jobsClient: createMobileUploadJobsClient({ origin, credential: env.token, fetch: routedFetch }),
      mediaStager: createMobileMediaStager({
        origin,
        credential: env.token,
        stagingRoot,
        runAdb: createFakeAdb(),
        fetch: routedFetch,
      }),
      renewIntervalMs: 0,
      listDevices: async () => [{ id: env.serial, name: 'Samsung A55 Kantor', state: 'online' }],
      uploadDriver: driver,
    })

    await scheduler.runTick()
    await scheduler.waitForIdle()

    // 1. Screenshot stored in R2 under agent/screenshots/<id>.png with valid PNG bytes.
    expect(storedScreenshots.size).toBe(1)
    const [storedKey, storedObject] = [...storedScreenshots.entries()][0]!
    expect(storedKey).toMatch(/^agent\/screenshots\/[A-Za-z0-9_-]+\.png$/)
    expect(storedObject.contentType).toBe('image/png')
    expect(detectScreenshotMimeFromBytes(storedObject.bytes)).toBe('image/png')

    // 2. StageRecord exposes providerId + failureScreenshotKey + deviceSlotNumber without extra queries.
    const stages = await listStages(db, [scheduled.queueId])
    expect(stages[0]?.status).toBe('failed')
    expect(stages[0]?.providerId).toBe('mobile-mcp')
    expect(stages[0]?.failureCode).toBe('login_required')
    expect(stages[0]?.failureScreenshotKey).toBe(storedKey)
    expect(stages[0]?.deviceSlotNumber).toBe(1)

    // 3. Storage audit inventory recognizes the mobile failure screenshot key.
    const inventory = await readMediaInventory(db)
    expect(inventory.objects.some((item) => item.key === storedKey && item.valid)).toBe(true)

    // 4. Active alert feed lists this failed stage with HP name, slot, and screenshot key.
    const alerts = await listActiveUploadFailureAlerts(db)
    expect(alerts.totalCount).toBe(1)
    expect(alerts.contentIds).toEqual(['c-login-fail'])
    expect(alerts.items[0]).toMatchObject({
      stageId: scheduled.stageId,
      queueId: scheduled.queueId,
      contentId: 'c-login-fail',
      contentCode: '051-S',
      platform: 'instagram',
      accountUsername: 'sliceoflivou',
      status: 'failed',
      providerId: 'mobile-mcp',
      deviceName: 'Samsung A55 Kantor',
      deviceSlotNumber: 1,
      failureCode: 'login_required',
      failureScreenshotKey: storedKey,
    })

    // 5. Rescheduling & succeeding clears both the failure alert and lastFailureScreenshotKey.
    clockMs = Date.parse('2099-12-05T10:30:00+07:00')
    const rescheduled = await dispatchQueueMain(db, scheduled.queueId, 1, '2099-12-05T10:25:00+07:00')
    expect(rescheduled.ok).toBe(true)
    const claimedRetry = await pollDueMobileUploadJobs(db, env.scope, [env.serial], clockMs)
    expect(claimedRetry).toHaveLength(1)
    const completed = await completeMobileUploadJob(
      db,
      env.scope,
      {
        stageId: claimedRetry[0]!.stageId,
        deviceSerial: env.serial,
        fence: claimedRetry[0]!.fence,
        claimToken: claimedRetry[0]!.claimToken,
        outcome: 'published',
        publishedUrl: 'https://www.instagram.com/sliceoflivou/',
      },
      clockMs + 1_000,
    )
    expect(completed.status).toBe('completed')
    expect(completed.failureScreenshotKey).toBeNull()
    const alertsAfterSuccess = await listActiveUploadFailureAlerts(db)
    expect(alertsAfterSuccess.totalCount).toBe(0)
    expect(alertsAfterSuccess.items).toEqual([])
  })

  it('rejects malformed non-image failureScreenshotBase64 with HTTP 400 and writes nothing to storage', async () => {
    const db = await createTestDb()
    const env = await seedPhoneWorkspace(db)
    await env.schedule({
      contentId: 'c-bad-shot',
      contentCode: '052-S',
      mediaKey: 'contents/052-S/052-S_01_cover.jpg',
      platform: 'instagram',
      scheduledAt: '2099-12-05T10:00:00+07:00',
    })

    const nowMs = Date.parse('2099-12-05T10:05:00+07:00')
    const claimed = await pollDueMobileUploadJobs(db, env.scope, [env.serial], nowMs)
    expect(claimed).toHaveLength(1)

    const storeSpy = vi.fn(async () => {})
    const response = await handleMobileUploadJobsRequest(
      new Request('https://affiliate.livougroup.com/api/internal-mobile-upload/jobs', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${env.token}`,
        },
        body: JSON.stringify({
          action: 'complete_job',
          stageId: claimed[0]!.stageId,
          deviceSerial: env.serial,
          fence: claimed[0]!.fence,
          claimToken: claimed[0]!.claimToken,
          outcome: 'failed',
          failureCode: 'login_required',
          failureMessage: 'Belum login',
          failureScreenshotBase64: Buffer.from('not-a-valid-image-header-bytes').toString('base64'),
          failureScreenshotMimeType: 'image/png',
        }),
      }),
      { db, now: () => nowMs + 1_000, storageReady: () => true, storeScreenshot: storeSpy },
    )

    expect(response.status).toBe(400)
    expect(storeSpy).not.toHaveBeenCalled()
  })
})

describe('pure failure alert diffing and issue content collection', () => {
  const sampleItem = (id: string, attemptNumber = 1, status: 'failed' | 'unknown' = 'failed'): UploadFailureAlertItem => ({
    alertKey: buildFailureAlertKey({
      stageId: `stage-${id}`,
      attemptNumber,
      status,
      updatedAt: `2099-12-05T10:0${attemptNumber}:00.000Z`,
    }),
    stageId: `stage-${id}`,
    queueId: `queue-${id}`,
    contentId: `content-${id}`,
    contentCode: `00${id}-S`,
    platform: 'tiktok',
    accountUsername: 'sliceoflivou',
    status,
    attemptNumber,
    providerId: 'mobile-mcp',
    deviceName: 'HP A',
    deviceSlotNumber: 1,
    failureCode: 'login_required',
    failureMessage: 'Aplikasi tiktok belum login',
    failureScreenshotKey: 'agent/screenshots/shot1.png',
    failedAt: `2099-12-05T10:0${attemptNumber}:00.000Z`,
  })

  it('suppresses historical toasts on initial baseline load and emits only newly arrived alerts afterwards', () => {
    const oldItem = sampleItem('1', 1, 'failed')
    const baseline = diffUnseenFailureAlerts(new Set(), [oldItem], true)
    expect(baseline.toNotify).toEqual([])
    expect(baseline.nextSeen.has(oldItem.alertKey)).toBe(true)

    const samePoll = diffUnseenFailureAlerts(baseline.nextSeen, [oldItem], false)
    expect(samePoll.toNotify).toEqual([])
    expect(samePoll.changed).toBe(false)

    const newItem = sampleItem('2', 1, 'unknown')
    const nextPoll = diffUnseenFailureAlerts(samePoll.nextSeen, [oldItem, newItem], false)
    expect(nextPoll.toNotify).toEqual([newItem])
    expect(nextPoll.changed).toBe(true)
  })

  it('collects contentIds with failed or unknown rows using row-to-content mapping', () => {
    const byRowId = new Map([
      ['q1', 'c1'],
      ['q2', 'c2'],
      ['q3', 'c3'],
    ])
    const issues = collectIssueContentIds(
      [
        { id: 'q1', overall: { tone: 'done' } },
        { id: 'q2', overall: { tone: 'failed' } },
        { id: 'q3', overall: { tone: 'unknown' } },
      ],
      byRowId,
    )
    expect([...issues].sort()).toEqual(['c2', 'c3'])
  })
})
