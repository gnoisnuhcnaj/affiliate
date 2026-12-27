import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import {
  accounts,
  autoSchedulePublications,
  autoScheduleQueue,
  autoScheduleStages,
  contentProducts,
  contents,
  creatorPortalProfiles,
  creators,
  iamApplications,
  iamOrganizations,
  productAffiliateLinks,
  products,
  teamMembers,
  unggahanMetrics,
  unggahanProducts,
  unggahans,
  workspaceBridges,
  workspaceDevices,
  workspaces,
} from '@/db/schema'
import { getConnectorBridgeRuntimeMap } from '@/lib/connector-bridge-status'
import { checkAndApplyConnectorUpdate } from '@/connector/core/connector-auto-updater'
import {
  createDefaultMobileMcpUploadDriver,
  createDefaultMobileMetricsReader,
  detectScreenLocked,
  diagnosePlatformScreenElements,
  extractPostMetricsFromElements,
  extractProfileGridViewsForCaption,
  parseCompactMetricCount,
  runPlatformDryRunCalibration,
  type MobileToolInvoker,
} from '@/connector/core/mobile-platform-uploader'
import { createMultiDeviceUploadScheduler, type MobileUploadJobsClient } from '@/connector/core/mobile-upload-scheduler'
import { handleInternalConnectorUpdateRequest } from '@/lib/connector-auto-update-server'
import { registerCreatorSpaceContent, stageCreatorSpaceMedia } from '@/lib/creator-space-content-import'
import { createSubmission, reviewSubmission } from '@/lib/creator-space-submissions'
import { completeMobileMetricsSync, pollDueMobileMetricsSync } from '@/lib/mobile-upload-runner'
import { getMobileWeeklyPlannerData } from '@/lib/mobile-weekly-planner'
import { listPendingTikTokCartItems } from '@/lib/tiktok-cart-scheduling'
import { assignAccountIdentityToDevice } from '@/lib/workspaces/device-account-slots'
import { proxy } from '@/proxy'
import { createTestDb } from './helpers/test-db'

const tempDirs: string[] = []
afterEach(async () => {
  vi.unstubAllEnvs()
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

function sha256(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex')
}

async function seedDeviceWorkspace(db: Awaited<ReturnType<typeof createTestDb>>, nowIso: string) {
  const orgId = nanoid()
  const appId = nanoid()
  const workspaceId = nanoid()
  const bridgeId = 'b'.repeat(21)
  const credential = `wbridge_${bridgeId}_${'k'.repeat(43)}`
  const deviceId = nanoid()
  const deviceSerial = 'RRCT602T43R'

  await db.insert(iamOrganizations).values({ id: orgId, name: 'Livou Org' })
  await db.insert(iamApplications).values({ id: appId, name: 'Affiliate App' })
  await db.insert(workspaces).values({
    id: workspaceId,
    organizationId: orgId,
    applicationId: appId,
    name: 'Livou Workspace',
    active: true,
  })
  await db.insert(workspaceBridges).values({
    id: bridgeId,
    workspaceId,
    name: 'PC Kantor Galaxy',
    hostId: 'host-galaxy',
    generation: 1,
    credentialHash: sha256(credential),
  })
  await db.insert(workspaceDevices).values({
    id: deviceId,
    workspaceId,
    bridgeId,
    serial: deviceSerial,
    name: 'S22 milik Abang',
    state: 'device',
    batteryPercent: 85,
    freeStorageMb: 4096,
    screenLocked: false,
    lastSeenAt: nowIso,
  })

  return {
    workspaceId,
    bridgeId,
    credential,
    deviceId,
    deviceSerial,
    scope: { workspaceId, bridgeId, bridgeName: 'PC Kantor Galaxy', generation: 1 },
  }
}

describe('Nomor 5 — Jalur Cepat Creator Space -> Siap Jadwal (1 Alur)', () => {
  it('registers approved Creator Space submission directly into Ready state for Weekly Planner', async () => {
    const db = await createTestDb()
    const now = Date.parse('2026-12-05T03:00:00.000Z')
    const nowIso = new Date(now).toISOString()
    const env = await seedDeviceWorkspace(db, nowIso)

    const picId = nanoid()
    await db.insert(teamMembers).values({
      id: picId,
      name: 'Admin Livou',
      type: 'human',
      role: 'admin',
      status: 'active',
    })
    const creatorId = nanoid()
    const profileId = nanoid()
    await db.insert(creators).values({
      id: creatorId,
      name: 'Creator Freelance A',
      nameKey: 'creator-freelance-a',
      employmentStatus: 'freelance',
      dateJoin: '2026-10-01',
    })
    await db.insert(creatorPortalProfiles).values({
      id: profileId,
      creatorId,
      username: 'creator_a',
      passwordHash: 'synthetic',
    })
    const productId = nanoid()
    await db.insert(products).values({
      id: productId,
      brand: 'Livou',
      name: 'Serum Glow C',
      photoFilename: 'products/p1/cover.jpg',
      shopeeLink: 'https://shopee.co.id/product/1/2',
      picName: 'Admin Livou',
    })
    const affAccId = nanoid()
    const ttAccId = nanoid()
    const igAccId = nanoid()
    await db.insert(accounts).values([
      { id: affAccId, platform: 'shopee', username: 'sliceoflivou', status: 'active' },
      { id: ttAccId, platform: 'tiktok', username: '@sliceoflivou', status: 'active', tiktokCartStatus: 'ready' },
      { id: igAccId, platform: 'instagram', username: 'sliceoflivou', status: 'active' },
    ])
    await db.insert(productAffiliateLinks).values({
      id: nanoid(),
      productId,
      platform: 'shopee',
      affiliateAccountId: affAccId,
      link: 'https://s.shopee.co.id/glow-c',
    })
    await assignAccountIdentityToDevice(db, env.workspaceId, {
      deviceId: env.deviceId,
      identityUsername: 'sliceoflivou',
    })

    const submission = await createSubmission(db, profileId, {
      title: 'Video Serum',
      brand: 'Livou',
      completedOn: '2026-12-05',
      driveUrl: 'https://drive.google.com/file/d/FILE_ID_FAST_001/view',
    })
    await reviewSubmission(db, submission.id, {
      expectedRevision: 1,
      decision: 'approved',
      reason: '',
      reviewerId: null,
      reviewerName: 'Admin Livou',
    })
    const staged = await stageCreatorSpaceMedia(db, submission.id, 2, {
      download: async () => ({
        filename: '/fake/video.mp4',
        size: 2048,
        mime: 'video/mp4',
        extension: 'mp4',
        kind: 'video' as const,
        cleanup: async () => {},
      }),
      upload: async () => {},
      storageReady: () => true,
    })
    expect(staged.status).toBe('ready')
    if (staged.status !== 'ready') throw new Error('Expected staged ready')

    const copied = new Set<string>()
    const result = await registerCreatorSpaceContent(
      db,
      submission.id,
      {
        attemptId: staged.attemptId,
        expectedRevision: 2,
        productIds: [productId],
        picMemberId: picId,
        creationMethod: 'self_shoot',
        tagIds: [],
        accountUsername: '@sliceoflivou',
        caption: 'Review jujur Serum Glow C untuk kulit cerah!',
        preparePublication: true,
      },
      {
        copy: vi.fn(async (_src: string, dst: string) => {
          copied.add(dst)
        }),
        identity: vi.fn(async (key: string) =>
          key.startsWith('staging/') || copied.has(key)
            ? { size: 2048, contentType: 'video/mp4', etag: 'e1' }
            : null,
        ),
      },
    )

    expect(result.alreadyRegistered).toBe(false)
    expect(result.readyForSchedule).toBe(true)

    const [createdContent] = await db
      .select()
      .from(contents)
      .where(eq(contents.id, result.contentId))
    expect(createdContent?.accountUsername).toBe('sliceoflivou')

    const [pubDraft] = await db
      .select()
      .from(autoSchedulePublications)
      .where(eq(autoSchedulePublications.contentId, result.contentId))
    expect(pubDraft?.caption).toBe('Review jujur Serum Glow C untuk kulit cerah!')

    const queueRows = await db
      .select()
      .from(autoScheduleQueue)
      .where(eq(autoScheduleQueue.contentId, result.contentId))
    expect(queueRows.length).toBeGreaterThanOrEqual(2)

    const planner = await getMobileWeeklyPlannerData(db, { now })
    const candidate = planner.candidates.find((c) => c.contentId === result.contentId)
    expect(candidate).toMatchObject({
      accountUsername: 'sliceoflivou',
      deviceId: env.deviceId,
      captionReady: true,
      missingLinkCount: 0,
      ready: true,
      notReadyReason: null,
    })
  })

  it('rejects unknown or archived accountUsername fail-closed', async () => {
    const db = await createTestDb()
    const picId = nanoid()
    await db.insert(teamMembers).values({
      id: picId,
      name: 'Admin',
      type: 'human',
      role: 'admin',
      status: 'active',
    })
    const creatorId = nanoid()
    const profileId = nanoid()
    await db.insert(creators).values({
      id: creatorId,
      name: 'Cr',
      nameKey: 'cr-test',
      employmentStatus: 'freelance',
      dateJoin: '2026-10-01',
    })
    await db.insert(creatorPortalProfiles).values({
      id: profileId,
      creatorId,
      username: 'cr_test',
      passwordHash: 'synthetic',
    })
    const productId = nanoid()
    await db.insert(products).values({
      id: productId,
      brand: 'Livou',
      name: 'Toner',
      photoFilename: 'products/p2/cover.jpg',
      shopeeLink: 'https://shopee.co.id/product/2/3',
      picName: 'Admin',
    })
    const submission = await createSubmission(db, profileId, {
      brand: 'Livou',
      driveUrl: 'https://drive.google.com/file/d/FILE_ID_FAST_002/view',
    })
    await reviewSubmission(db, submission.id, {
      expectedRevision: 1,
      decision: 'approved',
      reason: '',
      reviewerId: null,
      reviewerName: 'Admin',
    })
    const staged = await stageCreatorSpaceMedia(db, submission.id, 2, {
      download: async () => ({
        filename: '/fake/photo.jpg',
        size: 1024,
        mime: 'image/jpeg',
        extension: 'jpg',
        kind: 'photo' as const,
        cleanup: async () => {},
      }),
      upload: async () => {},
      storageReady: () => true,
    })
    if (staged.status !== 'ready') throw new Error('Expected staged ready')

    await expect(
      registerCreatorSpaceContent(db, submission.id, {
        attemptId: staged.attemptId,
        expectedRevision: 2,
        productIds: [productId],
        picMemberId: picId,
        creationMethod: 'self_shoot',
        accountUsername: 'akun_tidak_ada',
      }),
    ).rejects.toThrow(/Akun Konten tidak ditemukan/)
  })
})

describe('Nomor 2 — Auto-Sync Views & Metrik langsung dari HP', () => {
  it('parses Indonesian & English compact metric counters accurately', () => {
    expect(parseCompactMetricCount('850')).toBe(850)
    expect(parseCompactMetricCount('1.234')).toBe(1234)
    expect(parseCompactMetricCount('1,234')).toBe(1234)
    expect(parseCompactMetricCount('1,2rb')).toBe(1200)
    expect(parseCompactMetricCount('1.5 ribu')).toBe(1500)
    expect(parseCompactMetricCount('2.4K')).toBe(2400)
    expect(parseCompactMetricCount('1,5jt')).toBe(1_500_000)
    expect(parseCompactMetricCount('2.5M')).toBe(2_500_000)
    expect(parseCompactMetricCount('')).toBeNull()
  })

  it('extracts views & engagement from screen tree and falls back to TikTok profile grid without destructive taps', async () => {
    const parsedMetrics = extractPostMetricsFromElements(
      [
        { type: 'TextView', text: '1,4rb tayangan', label: '', identifier: 'com.ss.android.ugc.trill:id/view_count' },
        { type: 'TextView', text: '215', label: '215 suka', identifier: 'com.ss.android.ugc.trill:id/digg_count' },
        { type: 'TextView', text: '19 komentar', label: '', identifier: 'com.ss.android.ugc.trill:id/comment_count' },
      ],
      'tiktok',
    )
    expect(parsedMetrics).toEqual({ views: 1400, likes: 215, comments: 19 })

    expect(
      extractProfileGridViewsForCaption(
        [
          { type: 'View', text: '', label: 'Video Review jujur Serum Glow C 2,3rb tayangan', identifier: 'tile' },
        ],
        'Review jujur Serum Glow C',
      ),
    ).toBe(2300)

    const calledTools: string[] = []
    const invoker: MobileToolInvoker = async (_serial, toolName, args) => {
      calledTools.push(toolName)
      if (toolName === 'mobile_list_apps') {
        return { content: [{ type: 'text' as const, text: JSON.stringify({ apps: ['com.ss.android.ugc.trill'] }) }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        const isGrid = calledTools.filter((t) => t === 'mobile_list_elements_on_screen').length >= 2
        const elements = isGrid
          ? [{ type: 'View', text: '', label: 'Review jujur Serum 1,8rb tayangan', identifier: 'grid_item' }]
          : [{ type: 'TextView', text: '95 suka', label: '', identifier: 'com.ss.android.ugc.trill:id/digg_count' }]
        return { content: [{ type: 'text' as const, text: JSON.stringify(elements) }] }
      }
      if (toolName === 'mobile_open_url' && typeof args.url === 'string') {
        return { content: [{ type: 'text' as const, text: 'ok' }] }
      }
      return { content: [{ type: 'text' as const, text: 'ok' }] }
    }

    const reader = createDefaultMobileMetricsReader(invoker, { stepDelayMs: 0 })
    const read = await reader({
      unggahanId: 'u-1',
      deviceId: 'dev-1',
      deviceName: 'S22 milik Abang',
      deviceSerial: 'RRCT602T43R',
      slotNumber: 1,
      platform: 'tiktok',
      expectedUsername: 'sliceoflivou',
      linkUpload: 'https://www.tiktok.com/@sliceoflivou/video/7400001',
      captionSnippet: 'Review jujur Serum Glow C',
    })

    expect(read).toEqual({ ok: true, metrics: { likes: 95, views: 1800 } })
    expect(calledTools).not.toContain('mobile_type_keys')
    expect(calledTools).toContain('mobile_press_button')
  })

  it('polls idle phones, skips devices with upcoming jobs, records snapshots preserving commerce metrics, and flips H+1 viral video to Matang Organik', async () => {
    const db = await createTestDb()
    const now = Date.parse('2026-12-05T10:00:00.000Z')
    const nowIso = new Date(now).toISOString()
    const yesterdayIso = new Date(now - 24 * 60 * 60_000).toISOString()
    const env = await seedDeviceWorkspace(db, nowIso)

    const accId = nanoid()
    await db.insert(accounts).values({
      id: accId,
      platform: 'tiktok',
      username: 'sliceoflivou',
      status: 'active',
      tiktokCartStatus: 'ready',
    })
    await assignAccountIdentityToDevice(db, env.workspaceId, {
      deviceId: env.deviceId,
      identityUsername: 'sliceoflivou',
    })

    const productId = nanoid()
    await db.insert(products).values({
      id: productId,
      brand: 'Livou',
      name: 'Serum Glow C',
      photoFilename: 'products/p1/cover.jpg',
      shopeeLink: 'https://shopee.co.id/product/1/2',
      picName: 'Admin',
    })
    const contentId = nanoid()
    await db.insert(contents).values({
      id: contentId,
      filename: '',
      videoFilename: 'contents/001-R/v.mp4',
      jenis: 'reel',
      contentCode: '001-R',
      accountUsername: 'sliceoflivou',
      picName: 'Admin',
    })
    await db.insert(contentProducts).values({
      id: nanoid(),
      contentId,
      productId,
      brand: 'Livou',
      productName: 'Serum Glow C',
      shopeeLink: 'https://shopee.co.id/product/1/2',
      affiliateLink: 'https://s.shopee.co.id/glow-c',
      position: 1,
    })

    const unggahanId = nanoid()
    await db.insert(unggahans).values({
      id: unggahanId,
      contentId,
      platform: 'tiktok',
      socialAccountId: accId,
      linkUpload: 'https://www.tiktok.com/@sliceoflivou/video/7400001',
      uploadedAt: yesterdayIso,
      caption: 'Review jujur Serum Glow C',
      cartConfirmed: false,
      method: 'auto',
      latestMetrics: { sales: 5, klikEtalase: 42 },
    })
    await db.insert(unggahanProducts).values({
      id: nanoid(),
      unggahanId,
      productId,
    })

    const beforeCart = await listPendingTikTokCartItems(db, now)
    expect(beforeCart[0]?.organicMaturity).toBe('warming')

    const polled = await pollDueMobileMetricsSync(db, env.scope, [env.deviceSerial], now)
    expect(polled).toHaveLength(1)
    expect(polled[0]).toMatchObject({
      unggahanId,
      deviceSerial: env.deviceSerial,
      platform: 'tiktok',
      expectedUsername: 'sliceoflivou',
    })

    const completed = await completeMobileMetricsSync(
      db,
      env.scope,
      {
        deviceSerial: env.deviceSerial,
        results: [{ unggahanId, ok: true, metrics: { views: 1500, likes: 120 } }],
      },
      now + 5_000,
    )
    expect(completed).toEqual({ ok: true, updatedCount: 1 })

    const [updatedRow] = await db.select().from(unggahans).where(eq(unggahans.id, unggahanId))
    expect(updatedRow?.latestMetrics).toEqual({ sales: 5, klikEtalase: 42, views: 1500, likes: 120 })
    expect(updatedRow?.lastSyncStatus).toBe('success')
    expect(updatedRow?.refreshStatus).toBe('idle')
    const snapshots = await db.select().from(unggahanMetrics).where(eq(unggahanMetrics.unggahanId, unggahanId))
    expect(snapshots).toHaveLength(1)

    const afterCart = await listPendingTikTokCartItems(db, now + 10_000)
    expect(afterCart[0]).toMatchObject({
      unggahanId,
      views: 1500,
      organicMaturity: 'mature',
      organicMaturityReason: 'views_reached',
    })

    const queueId = nanoid()
    await db.insert(autoScheduleQueue).values({
      id: queueId,
      contentId,
      platform: 'instagram',
      accountId: accId,
      caption: 'Draft caption',
      scheduledFor: new Date(now + 5 * 60_000).toISOString(),
      status: 'pending',
    })
    await db.insert(autoScheduleStages).values({
      id: nanoid(),
      queueId,
      kind: 'main',
      method: 'auto',
      status: 'scheduled',
      providerId: 'mobile-mcp',
      providerAccountId: env.deviceId,
      scheduledAt: new Date(now + 5 * 60_000).toISOString(),
    })
    await db.update(unggahans).set({ refreshStatus: 'queued', lastSyncAttemptAt: null }).where(eq(unggahans.id, unggahanId))
    const blockedPoll = await pollDueMobileMetricsSync(db, env.scope, [env.deviceSerial], now)
    expect(blockedPoll).toEqual([])
  })

  it('runs idle metrics sync inside MultiDeviceUploadScheduler when no upload jobs are claimed', async () => {
    const completeMetricsSync = vi.fn(async () => ({ ok: true as const, updatedCount: 1 }))
    const pollDueMetricsSync = vi.fn(async () => [
      {
        unggahanId: 'u-idle-1',
        deviceId: 'dev-1',
        deviceName: 'S22',
        deviceSerial: 'RRCT602T43R',
        slotNumber: 1 as const,
        platform: 'tiktok' as const,
        expectedUsername: 'sliceoflivou',
        linkUpload: 'https://www.tiktok.com/@sliceoflivou/video/7400099',
      },
    ])
    const jobsClient: MobileUploadJobsClient = {
      pollDueJobs: vi.fn(async () => []),
      checkpointJob: vi.fn(async () => ({ ok: true as const, leaseExpiresAt: '2026-12-05T11:00:00Z' })),
      completeJob: vi.fn(async () => ({ ok: true as const, status: 'completed' as const })),
      pollDueMetricsSync,
      completeMetricsSync,
    }
    const metricsReader = vi.fn(async () => ({ ok: true, metrics: { views: 2200, likes: 180 } }))
    const scheduler = createMultiDeviceUploadScheduler({
      jobsClient,
      mediaStager: {
        stageJobMediaToDevice: vi.fn(),
        cleanupJobMedia: vi.fn(),
      },
      listDevices: async () => [{ id: 'RRCT602T43R', name: 'S22', state: 'online' }],
      uploadDriver: vi.fn(),
      metricsReader,
      metricsSyncIntervalMs: 1_000,
      now: () => 5_000,
    })

    await scheduler.runTick()
    await scheduler.waitForIdle()

    expect(pollDueMetricsSync).toHaveBeenCalledWith(['RRCT602T43R'], undefined)
    expect(metricsReader).toHaveBeenCalledTimes(1)
    expect(completeMetricsSync).toHaveBeenCalledWith(
      {
        deviceSerial: 'RRCT602T43R',
        results: [{ unggahanId: 'u-idle-1', ok: true, metrics: { views: 2200, likes: 180 } }],
      },
      undefined,
    )
  })
})

describe('Nomor 3 — Auto-Update Windows Connector Otomatis', () => {
  it('opens only exact /api/internal-connector-update in proxy and blocks subpaths with 401', async () => {
    vi.stubEnv('SESSION_SECRET', 'synthetic-session-secret')
    const exact = await proxy(
      new NextRequest('https://affiliate.livougroup.com/api/internal-connector-update?mode=meta'),
    )
    expect(exact.status).toBe(200)
    const subpath = await proxy(
      new NextRequest('https://affiliate.livougroup.com/api/internal-connector-update/extra'),
    )
    expect(subpath.status).toBe(401)
  })

  it('authenticates /api/internal-connector-update with bridge token and applies verified idle update atomically', async () => {
    vi.stubEnv('SESSION_SECRET', 'synthetic-session-secret')
    const db = await createTestDb()
    const env = await seedDeviceWorkspace(db, '2026-12-05T10:00:00.000Z')
    const dir = await mkdtemp(path.join(tmpdir(), 'connector-update-test-'))
    tempDirs.push(dir)

    const releaseDir = path.join(dir, 'server-release')
    const localInstallDir = path.join(dir, 'local-install')
    const stateDir = path.join(dir, 'state')
    await mkdir(releaseDir, { recursive: true })
    await mkdir(localInstallDir, { recursive: true })
    await mkdir(stateDir, { recursive: true })

    const mcpEntryHash = '72c7a22f881cf4bdecbdb54e1a421fbf531207b4fc38be684bf5173f91d81af5'
    const oldBundle = Buffer.from('// old connector bundle v1\nmodule.exports = 1;\n', 'utf8')
    const newBundle = Buffer.from('// new connector bundle v2\nmodule.exports = 2;\n', 'utf8')
    const newHash = sha256(newBundle)

    await writeFile(path.join(releaseDir, 'main.cjs'), newBundle)
    await writeFile(
      path.join(releaseDir, 'release-manifest.json'),
      JSON.stringify({
        channel: 'internal-native-control',
        appVersion: '0.1.2',
        bundleSha256: newHash,
        bundleBytes: newBundle.byteLength,
        mobileMcpVersion: '1.0.17',
        mobileMcpEntrySha256: mcpEntryHash,
      }),
    )

    const localBundlePath = path.join(localInstallDir, 'main.cjs')
    const localRuntimeManifestPath = path.join(localInstallDir, 'runtime-manifest.json')
    const stateFilePath = path.join(stateDir, 'connector-update-state.json')
    await writeFile(localBundlePath, oldBundle)
    await writeFile(
      localRuntimeManifestPath,
      JSON.stringify({ version: '1.0.17', entrySha256: mcpEntryHash }),
    )

    const unauthRes = await handleInternalConnectorUpdateRequest(
      new Request('https://affiliate.livougroup.com/api/internal-connector-update?mode=meta'),
      { db, releaseDir },
    )
    expect(unauthRes.status).toBe(401)

    const serverFetch: typeof fetch = async (input, init) => {
      const reqUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const proxyRes = await proxy(
        new NextRequest(reqUrl, { method: init?.method ?? 'GET', headers: init?.headers }),
      )
      expect(proxyRes.status).toBe(200)
      const req = new Request(reqUrl, { method: init?.method ?? 'GET', headers: init?.headers })
      return handleInternalConnectorUpdateRequest(req, { db, releaseDir })
    }

    const deferred = await checkAndApplyConnectorUpdate({
      origin: 'https://affiliate.livougroup.com',
      credential: env.credential,
      bundlePath: localBundlePath,
      runtimeManifestPath: localRuntimeManifestPath,
      stateFilePath,
      isIdle: () => false,
      prepareForSwap: vi.fn(async () => true),
      relaunch: vi.fn(),
      fetch: serverFetch,
    })
    expect(deferred).toEqual({ status: 'deferred_busy' })
    expect(await readFile(localBundlePath, 'utf8')).toBe(oldBundle.toString('utf8'))
    // The website learns the running version here too, so it is right without any phone attached.
    const reportedVersions = async () => Object.values(await getConnectorBridgeRuntimeMap(db)).map((entry) => entry.bundleSha256)
    expect(await reportedVersions()).toEqual([sha256(oldBundle)])

    const corruptedFetch: typeof fetch = async (input, init) => {
      const reqUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (reqUrl.includes('mode=bundle')) {
        return new Response(Buffer.from('// tampered payload of same length!!!!\n', 'utf8'), {
          status: 200,
          headers: { 'Content-Type': 'application/octet-stream' },
        })
      }
      return serverFetch(input, init)
    }
    await expect(
      checkAndApplyConnectorUpdate({
        origin: 'https://affiliate.livougroup.com',
        credential: env.credential,
        bundlePath: localBundlePath,
        runtimeManifestPath: localRuntimeManifestPath,
        stateFilePath,
        isIdle: () => true,
        prepareForSwap: vi.fn(async () => true),
        relaunch: vi.fn(),
        fetch: corruptedFetch,
      }),
    ).rejects.toThrow(/Ukuran bundel|SHA-256/)

    const prepareForSwap = vi.fn(async () => true)
    const relaunch = vi.fn()
    const applied = await checkAndApplyConnectorUpdate({
      origin: 'https://affiliate.livougroup.com',
      credential: env.credential,
      bundlePath: localBundlePath,
      runtimeManifestPath: localRuntimeManifestPath,
      stateFilePath,
      isIdle: () => true,
      prepareForSwap,
      relaunch,
      fetch: serverFetch,
      now: () => 1_700_000_000_000,
    })
    expect(applied.status).toBe('applied')
    expect(prepareForSwap).toHaveBeenCalledOnce()
    expect(relaunch).toHaveBeenCalledOnce()
    expect(await readFile(localBundlePath, 'utf8')).toBe(newBundle.toString('utf8'))
    expect(await readFile(`${localBundlePath}.bak`, 'utf8')).toBe(oldBundle.toString('utf8'))

    const secondCheck = await checkAndApplyConnectorUpdate({
      origin: 'https://affiliate.livougroup.com',
      credential: env.credential,
      bundlePath: localBundlePath,
      runtimeManifestPath: localRuntimeManifestPath,
      stateFilePath,
      isIdle: () => true,
      prepareForSwap: vi.fn(async () => true),
      relaunch: vi.fn(),
      fetch: serverFetch,
    })
    expect(secondCheck).toEqual({ status: 'up_to_date', bundleSha256: newHash })
    expect(await reportedVersions()).toEqual([newHash])

    await writeFile(
      localRuntimeManifestPath,
      JSON.stringify({ version: '1.0.16', entrySha256: '0'.repeat(64) }),
    )
    const mismatch = await checkAndApplyConnectorUpdate({
      origin: 'https://affiliate.livougroup.com',
      credential: env.credential,
      bundlePath: localBundlePath,
      runtimeManifestPath: localRuntimeManifestPath,
      stateFilePath,
      isIdle: () => true,
      prepareForSwap: vi.fn(async () => true),
      relaunch: vi.fn(),
      fetch: serverFetch,
    })
    expect(mismatch).toEqual({
      status: 'incompatible_runtime',
      expectedMcpVersion: '1.0.16',
      remoteMcpVersion: '1.0.17',
    })
  })
})

describe('Nomor 1 — Mesin Kalibrasi Dry-Run Layar Asli (Non-Destruktif)', () => {
  it('diagnoses installed apps, selector roles, and metrics without tapping any publish/write controls', async () => {
    const toolsCalled: string[] = []
    const invoker: MobileToolInvoker = async (_serial, toolName) => {
      toolsCalled.push(toolName)
      if (toolName === 'mobile_list_apps') {
        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify({ apps: ['com.ss.android.ugc.trill', 'com.shopee.id'] }),
            },
          ],
        }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify([
                { type: 'Button', text: 'Create', label: 'Buat', identifier: 'create', x: 540, y: 2100 },
                { type: 'TextView', text: '@sliceoflivou', label: '', identifier: 'com.ss.android.ugc.trill:id/title' },
                { type: 'TextView', text: '1,2rb tayangan', label: '', identifier: 'view_count' },
              ]),
            },
          ],
        }
      }
      return { content: [{ type: 'text' as const, text: 'ok' }] }
    }

    const report = await runPlatformDryRunCalibration(invoker, {
      serial: 'RRCT602T43R',
      platforms: ['tiktok', 'shopee', 'instagram'],
      expectedUsername: 'sliceoflivou',
      stepDelayMs: 0,
    })

    expect(report.serial).toBe('RRCT602T43R')
    expect(report.platforms).toHaveLength(3)
    expect(report.platforms[0]).toMatchObject({
      platform: 'tiktok',
      installedPackage: 'com.ss.android.ugc.trill',
      launched: true,
      loginWallDetected: false,
      mismatchedHandle: null,
      detectedMetrics: { views: 1200 },
    })
    expect(report.platforms[0]?.matchedRoles?.create).toBe(true)
    expect(report.platforms[2]).toMatchObject({
      platform: 'instagram',
      installedPackage: null,
      launched: false,
    })
    expect(toolsCalled).not.toContain('mobile_click_on_screen_at_coordinates')
    expect(toolsCalled).not.toContain('mobile_type_keys')
    expect(toolsCalled.at(-1)).toBe('mobile_press_button')
  })

  it('calibrates real Android 16 S22 trees: detects AOD lockscreen, ignores TikTok promote banner in favor of view_entrance_text, and matches Indonesian TikTok/Facebook controls', async () => {
    // 1. Samsung Always-On Display / Keyguard detection & fail-fast
    const aodTree = [
      {
        ref: '@e1',
        type: 'android.widget.FrameLayout',
        text: '',
        label: '',
        identifier: 'com.android.systemui:id/keyguard_root_view',
        x: 540,
        y: 1170,
      },
      {
        ref: '@e2',
        type: 'android.widget.TextView',
        text: '74%',
        label: 'Pengisian daya baterai, 74 persen',
        identifier: 'com.samsung.android.app.aodservice:id/common_battery_text',
        x: 600,
        y: 1980,
      },
    ]
    expect(detectScreenLocked(aodTree)).toBe(true)

    const aodDriver = createDefaultMobileMcpUploadDriver(
      async (_serial, toolName) => {
        if (toolName === 'mobile_list_apps') {
          return {
            content: [{ type: 'text' as const, text: 'Found these apps on device: TikTok (com.ss.android.ugc.trill)' }],
          }
        }
        if (toolName === 'mobile_list_elements_on_screen') {
          return { content: [{ type: 'text' as const, text: JSON.stringify(aodTree) }] }
        }
        return { content: [{ type: 'text' as const, text: 'ok' }] }
      },
      { stepDelayMs: 0, stepJitterMs: 0 },
    )
    const lockedRes = await aodDriver(
      {
        jobKind: 'content_upload',
        stageId: 'st-aod-1',
        queueId: 'q-aod-1',
        contentId: 'c-aod-1',
        contentCode: '001-R',
        workspaceId: 'ws-aod-1',
        deviceId: 'dev-1',
        deviceName: 'S22 Demo',
        deviceSerial: 'RRCT602T43R',
        slotNumber: 1,
        accountId: 'acc-1',
        expectedUsername: 'akun_demo',
        platform: 'tiktok',
        caption: 'Test',
        commentText: '',
        productNames: [],
        scheduledAt: '2099-01-01T00:00:00.000Z',
        claimToken: 'c'.repeat(43),
        fence: 1,
        leaseExpiresAt: '2099-01-01T00:00:00.000Z',
      },
      {
        jobId: 'job-aod-1',
        queueId: 'q-aod-1',
        deviceSerial: 'RRCT602T43R',
        localDir: '/tmp/job-aod-1',
        remoteDir: '/sdcard/DCIM/LivouUpload/job-aod-1',
        items: [
          {
            index: 0,
            objectKey: 'contents/c1/video.mp4',
            fileName: '01_item.mp4',
            kind: 'video',
            localPath: '/tmp/job-aod-1/01_item.mp4',
            remotePath: '/sdcard/DCIM/LivouUpload/job-aod-1/01_item.mp4',
            bytes: 1024,
            sha256: 'a'.repeat(64),
          },
        ],
        cleanup: async () => {},
      },
    )
    expect(lockedRes).toMatchObject({ outcome: 'failed', failureCode: 'device_screen_locked' })

    // 2. Real TikTok own-post overlay: must read `218 penayangan` from `view_entrance_text` and NEVER `10705` from Promote banner
    const tiktokPostMetrics = extractPostMetricsFromElements(
      [
        {
          type: 'TextView',
          text: 'Video Anda disukai—bagikan lebih luas hari ini. Belanjakan Rp40.073, raih 10.705 tayangan',
          label: '',
          identifier: '',
        },
        {
          type: 'Button',
          text: '',
          label: 'Sukai video. 210 suka',
          identifier: 'com.ss.android.ugc.trill:id/gfl',
        },
        {
          type: 'Button',
          text: '',
          label: 'Baca atau tambahkan komentar. 22 komentar',
          identifier: 'com.ss.android.ugc.trill:id/ex0',
        },
        {
          type: 'Button',
          text: '',
          label: 'Bagikan video. 13 kali dibagikan',
          identifier: 'com.ss.android.ugc.trill:id/gfl',
        },
        {
          type: 'TextView',
          text: '218 penayangan',
          label: '',
          identifier: 'com.ss.android.ugc.trill:id/view_entrance_text',
        },
      ],
      'tiktok',
    )
    expect(tiktokPostMetrics).toEqual({ views: 218, likes: 210, comments: 22, shares: 13 })

    // 3. Real TikTok profile with obfuscated `:id/taw` handle & `:id/teq` switcher + real Facebook Indonesian labels
    const tikTokProfileText = [
      '@e41 Button text="Nama Demo" id="com.ss.android.ugc.trill:id/teq" at=36,289 size=317x84',
      '@e42 Button text="@akun_lain" id="com.ss.android.ugc.trill:id/taw" at=36,379 size=197x45',
      '@e55 Button label="Buat Story" at=931,508 size=149x137',
      '@e104 Button label="Buat" id="com.ss.android.ugc.trill:id/osa" at=432,2049 size=216x147',
      '@e108 FrameLayout label="Profil" id="com.ss.android.ugc.trill:id/osg" at=864,2049 size=216x147',
    ].join('\n')
    const tikTokDiag = diagnosePlatformScreenElements(tikTokProfileText, 'tiktok')
    expect(tikTokDiag.matchedRoles.create).toBe(true)
    expect(tikTokDiag.matchedRoles.profileTab).toBe(true)
    expect(tikTokDiag.matchedRoles.accountSwitcher).toBe(true)

    const dryRunMismatch = await runPlatformDryRunCalibration(
      async (_serial, toolName) => {
        if (toolName === 'mobile_list_apps') {
          return { content: [{ type: 'text' as const, text: 'TikTok (com.ss.android.ugc.trill)' }] }
        }
        if (toolName === 'mobile_list_elements_on_screen') {
          return { content: [{ type: 'text' as const, text: tikTokProfileText }] }
        }
        return { content: [{ type: 'text' as const, text: 'ok' }] }
      },
      { serial: 'RRCT602T43R', platforms: ['tiktok'], expectedUsername: 'akun_target', stepDelayMs: 0 },
    )
    expect(dryRunMismatch.platforms[0]?.mismatchedHandle).toBe('akun_lain')
    expect(dryRunMismatch.platforms[0]?.screenLockedDetected).toBe(false)

    // 4. Real Facebook home & profile Indonesian accessibility labels
    const fbScreen = JSON.stringify([
      { ref: '@e20', type: 'android.widget.Button', text: '', label: 'Buka profil', x: 96, y: 177 },
      { ref: '@e22', type: 'android.widget.Button', text: 'Apa yang Anda pikirkan?', label: 'Apa yang Anda pikirkan?', x: 540, y: 177 },
      { ref: '@e23', type: 'android.view.ViewGroup', text: '', label: 'Pilih foto atau video untuk postingan Anda', x: 990, y: 177 },
      { ref: '@e33', type: 'android.widget.Button', text: '', label: 'Buka pengalih profil', x: 996, y: 1107 },
    ])
    const fbDiag = diagnosePlatformScreenElements(fbScreen, 'facebook')
    expect(fbDiag.matchedRoles.create).toBe(true)
    expect(fbDiag.matchedRoles.gallery).toBe(true)
    expect(fbDiag.matchedRoles.profileTab).toBe(true)
    expect(fbDiag.matchedRoles.accountSwitcher).toBe(true)
  })
})
