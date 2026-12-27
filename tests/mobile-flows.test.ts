import { createHash } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMobileFlowRunner } from '@/connector/core/mobile-flow-engine'
import {
  createMobileUploadJobsClient,
  createMultiDeviceUploadScheduler,
} from '@/connector/core/mobile-upload-scheduler'
import type { MobileFlowStep } from '@/connector/protocol/mobile-flow'
import type { DbConnection } from '@/db'
import {
  accounts,
  contents,
  iamApplications,
  iamOrganizations,
  mobileFlowRuns,
  tiktokCartJobs,
  unggahanMetrics,
  unggahans,
  workspaceBridges,
  workspaceDevices,
  workspaces,
} from '@/db/schema'
import { BROKEN_AFTER_FAILURES, pollDueFlowRuns } from '@/lib/mobile-flow-runs'
import {
  activateFlow,
  deactivateFlow,
  LEARNING_IDLE_MS,
  listBrokenFlows,
  listDeviceFlows,
  queueFlowTest,
  reportLearningStep,
  saveCalibratedFlow,
  startFlowCalibration,
  type FlowScope,
} from '@/lib/mobile-flows'
import { handleMobileUploadJobsRequest, pollDueMobileMetricsSync } from '@/lib/mobile-upload-runner'
import { assignAccountIdentityToDevice } from '@/lib/workspaces/device-account-slots'
import { createFakePhone, type FakeScreen } from './helpers/fake-phone'
import { createTestDb } from './helpers/test-db'

const WS = 'ws-flow'
const NOW = Date.parse('2099-12-10T03:00:00.000Z')
const HOUR = 60 * 60_000
const ORIGIN = 'https://affiliate.example.test'
const BRIDGE = 'G'.repeat(21)
const TOKEN = `wbridge_${BRIDGE}_${'t'.repeat(43)}`
const LINK = 'https://id.shp.ee/post1'
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString('base64')

const SCOPE: FlowScope = { workspaceId: WS, deviceId: 'hp-a', platform: 'shopee', kind: 'read_metrics' }
const STEPS: MobileFlowStep[] = [
  { id: 'buka-postingan', title: 'Buka postingan', action: { do: 'open_post' } },
  { id: 'baca-tayangan', title: 'Baca jumlah tayangan', action: { do: 'read', metric: 'views', target: ['tayangan'] } },
]
const GOOD_SCREEN: FakeScreen = [{ text: '1.234 tayangan' }]
const CHANGED_SCREEN: FakeScreen = [{ text: 'Dilihat 1.300' }]

let db: DbConnection
let clock = NOW

async function addPhone(id: string, serial: string, username: string, posts: string[]) {
  await db.insert(workspaceDevices).values({
    id, workspaceId: WS, bridgeId: BRIDGE, serial, name: `HP ${id}`, state: 'device',
    lastSeenAt: new Date(NOW).toISOString(),
  })
  await db.insert(accounts).values({ id: `acc-${id}`, platform: 'shopee', username })
  await assignAccountIdentityToDevice(db, WS, { deviceId: id, identityUsername: username, slotNumber: 1 })
  for (const [index, link] of posts.entries()) {
    await db.insert(contents).values({
      id: `c-${id}-${index}`, workspaceId: WS, contentCode: `${id}-${index}`, jenis: 'reel', filename: '',
    })
    await db.insert(unggahans).values({
      id: `u-${id}-${index}`, contentId: `c-${id}-${index}`, platform: 'shopee', socialAccountId: `acc-${id}`,
      linkUpload: link, caption: 'Lip tint velvet tahan seharian',
      uploadedAt: new Date(NOW - 24 * HOUR - index * HOUR).toISOString(),
    })
  }
}

beforeEach(async () => {
  clock = NOW
  db = (await createTestDb()) as unknown as DbConnection
  await db.insert(iamOrganizations).values({ id: 'org-flow', name: 'Org' })
  await db.insert(iamApplications).values({ id: 'app-flow', name: 'App' })
  await db.insert(workspaces).values({ id: WS, organizationId: 'org-flow', applicationId: 'app-flow', name: 'Kantor', active: true })
  await db.insert(workspaceBridges).values({
    id: BRIDGE, workspaceId: WS, name: 'PC Kantor', hostId: 'host-flow',
    credentialHash: createHash('sha256').update(TOKEN).digest('hex'),
  })
  await addPhone('hp-a', 'SERIALA', 'sliceoflivou', [LINK])
})

/** One real connector tick: HTTP client, scheduler and flow engine, with a pretend phone. */
async function connectorTick(screen: FakeScreen, serial = 'SERIALA') {
  const stored: string[] = []
  const phone = createFakePhone({ screens: { post: screen }, routes: { [`url:${LINK}`]: 'post' } })
  const scheduler = createMultiDeviceUploadScheduler({
    jobsClient: createMobileUploadJobsClient({
      origin: ORIGIN,
      credential: TOKEN,
      fetch: (url, init) =>
        handleMobileUploadJobsRequest(new Request(url as string, init), {
          db,
          now: () => clock,
          storageReady: () => true,
          storeScreenshot: async (key) => void stored.push(key),
        }),
    }),
    mediaStager: { stageJobMediaToDevice: vi.fn(), cleanupJobMedia: vi.fn() },
    listDevices: async () => [{ id: serial, name: 'HP', state: 'online' }],
    uploadDriver: vi.fn(),
    flowRunner: createMobileFlowRunner(phone.invoke, {
      stepDelayMs: 0,
      findTimeoutMs: 0,
      captureFailureScreenshot: async () => ({ base64: PNG, mimeType: 'image/png' }),
    }),
  })
  await scheduler.runTick()
  await scheduler.waitForIdle()
  return { phone, stored }
}

async function shopeeFlow(deviceId = 'hp-a') {
  const flows = await listDeviceFlows(db, WS, deviceId, clock)
  return flows.find((flow) => flow.kind === 'read_metrics')!
}

async function calibrate(steps = STEPS) {
  const { runId } = await startFlowCalibration(db, SCOPE, 'Claude', clock)
  return saveCalibratedFlow(db, WS, { runId, steps, actor: 'Claude' }, clock)
}

async function goLive() {
  const saved = await calibrate()
  await connectorTick(GOOD_SCREEN)
  await activateFlow(db, WS, saved.flowId, 'Rina', clock)
  return saved
}

describe('calibrating a flow', () => {
  it('shows each step while the agent learns, then tests the saved version on the phone', async () => {
    const started = await startFlowCalibration(db, SCOPE, 'Claude', clock)
    expect(started).toMatchObject({ basedOn: 'suggestion', brokenStep: null, samplePost: { linkUpload: LINK } })

    await reportLearningStep(db, WS, {
      runId: started.runId,
      step: { id: 'buka-postingan', status: 'running', message: 'Membuka video contoh' },
    }, clock)
    await reportLearningStep(db, WS, {
      runId: started.runId,
      step: { id: 'geser', title: 'Geser ke bawah', status: 'ok' },
    }, clock)
    const learning = (await shopeeFlow()).run
    expect(learning).toMatchObject({ mode: 'learn', status: 'running' })
    expect(learning?.steps[0]).toMatchObject({ status: 'running', message: 'Membuka video contoh' })
    expect(learning?.steps.at(-1)).toMatchObject({ title: 'Geser ke bawah', status: 'ok' })

    const saved = await saveCalibratedFlow(db, WS, { runId: started.runId, steps: STEPS, actor: 'Claude' }, clock)
    expect(saved.version).toBe(1)
    expect((await shopeeFlow()).run).toMatchObject({ mode: 'test', status: 'queued' })
    // Not proven yet, so nobody can switch it on.
    await expect(activateFlow(db, WS, saved.flowId, 'Rina', clock)).rejects.toThrow(/belum lolos uji/)

    await connectorTick(GOOD_SCREEN)
    const tested = await shopeeFlow()
    expect(tested.run).toMatchObject({
      mode: 'test', status: 'passed', metrics: { views: 1234 }, post: { contentCode: 'hp-a-0', link: LINK },
    })
    expect(tested.run?.steps.map((step) => step.status)).toEqual(['ok', 'ok'])
    // A test only proves the flow; numbers reach the dashboard after the user switches it on.
    expect(await db.select().from(unggahanMetrics)).toHaveLength(0)

    await activateFlow(db, WS, saved.flowId, 'Rina', clock)
    expect((await shopeeFlow()).versions[0]).toMatchObject({ status: 'active', activatedBy: 'Rina' })
  })

  it('stores what the phone showed when a test fails, and starts the repair at that step', async () => {
    await calibrate()
    const { stored } = await connectorTick(CHANGED_SCREEN)
    const failed = await shopeeFlow()
    expect(failed.run).toMatchObject({ mode: 'test', status: 'failed', screenshotKey: stored[0] })
    expect(failed.run?.steps[1]).toMatchObject({ id: 'baca-tayangan', status: 'failed' })

    const repair = await startFlowCalibration(db, SCOPE, 'Claude', clock + 1000)
    expect(repair).toMatchObject({ basedOn: 'this_phone', brokenStep: { id: 'baca-tayangan' } })
    const run = (await shopeeFlow()).run
    expect(run?.steps.map((step) => step.status)).toEqual(['waiting', 'failed'])
  })

  it('refuses unsafe steps with a message that names the step', async () => {
    const { runId } = await startFlowCalibration(db, SCOPE, 'Claude', clock)
    const unsafe = [STEPS[0], { id: 'x', title: 'X', action: { do: 'tap', target: ['Ikuti'] } }, STEPS[1]]
    await expect(saveCalibratedFlow(db, WS, { runId, steps: unsafe, actor: 'Claude' }, clock)).rejects.toThrow(
      'Langkah 2: Alur baca performa tidak boleh menekan tombol "ikuti"',
    )
  })

  it('waits for a nearby upload instead of touching a phone that is about to post', async () => {
    await db.insert(tiktokCartJobs).values({
      id: 'cart-1', workspaceId: WS, deviceId: 'hp-a', deviceSerial: 'SERIALA', slotNumber: 1, unggahanId: 'u-hp-a-0',
      contentId: 'c-hp-a-0', accountId: 'acc-hp-a', status: 'scheduled',
      scheduledAt: new Date(NOW + 5 * 60_000).toISOString(),
    } as typeof tiktokCartJobs.$inferInsert)
    await expect(startFlowCalibration(db, SCOPE, 'Claude', clock)).rejects.toThrow('pukul 10.05 WIB')
  })

  it('marks a silent agent as stalled and a newer session replaces the old one', async () => {
    const first = await startFlowCalibration(db, SCOPE, 'Claude', clock)
    clock = NOW + LEARNING_IDLE_MS + 1
    expect((await shopeeFlow()).run?.status).toBe('stalled')
    await startFlowCalibration(db, SCOPE, 'Claude', clock)
    await expect(
      reportLearningStep(db, WS, { runId: first.runId, step: { id: 'x', status: 'ok' } }, clock),
    ).rejects.toThrow(/diganti sesi baru/)
  })

  it('lends a working flow to another phone, which still needs its own test', async () => {
    await goLive()
    await addPhone('hp-b', 'SERIALB', 'livoudaily', [LINK])
    const borrowed = await startFlowCalibration(db, { ...SCOPE, deviceId: 'hp-b' }, 'Claude', clock)
    expect(borrowed.basedOn).toBe('other_phone')
    // Same steps, but each also knows what the built-in list calls the same control.
    expect(borrowed.steps.map((step) => [step.id, step.action.do])).toEqual(STEPS.map((step) => [step.id, step.action.do]))
    expect((await shopeeFlow('hp-b')).versions).toEqual([])
  })
})

describe('running a live flow', () => {
  it('reads on schedule without an agent and records the numbers', async () => {
    await goLive()
    await connectorTick(GOOD_SCREEN)
    const [post] = await db.select().from(unggahans).where(eq(unggahans.id, 'u-hp-a-0'))
    expect(post).toMatchObject({ latestMetrics: { views: 1234 }, lastSyncStatus: 'success', refreshStatus: 'idle' })
    // Nothing is due again until the reading gets old.
    expect((await pollDueFlowRuns(db, { workspaceId: WS, bridgeId: BRIDGE, generation: 1 }, ['SERIALA'], clock)).runs).toEqual([])
    clock += 7 * HOUR
    const { phone } = await connectorTick([{ text: '1.500 tayangan' }])
    expect(phone.tools()).toContain('mobile_open_url')
    expect(await db.select().from(unggahanMetrics)).toHaveLength(2)
    // Good readings are kept as metric history, not as run rows.
    expect(await db.select().from(mobileFlowRuns).where(eq(mobileFlowRuns.mode, 'live'))).toEqual([])
  })

  it('stops and points at the broken step after the same mismatch repeats, then recovers', async () => {
    const live = await goLive()
    for (let attempt = 1; attempt <= BROKEN_AFTER_FAILURES; attempt += 1) {
      expect(await listBrokenFlows(db, WS)).toEqual([])
      clock += 7 * HOUR
      await connectorTick(CHANGED_SCREEN)
    }
    expect(await listBrokenFlows(db, WS)).toEqual([{ deviceId: 'hp-a', platform: 'shopee', kind: 'read_metrics' }])
    const broken = await shopeeFlow()
    expect(broken.versions[0].broken).toMatchObject({ stepId: 'baca-tayangan' })
    expect(broken.run).toMatchObject({ mode: 'live', status: 'failed' })

    clock += 7 * HOUR
    const idle = await connectorTick(CHANGED_SCREEN)
    expect(idle.phone.calls).toEqual([])

    const fixed: MobileFlowStep[] = [
      STEPS[0],
      { ...STEPS[1], action: { do: 'read', metric: 'views', target: ['dilihat'] } },
    ]
    const repaired = await calibrate(fixed)
    expect(repaired.version).toBe(2)
    await connectorTick(CHANGED_SCREEN)
    await activateFlow(db, WS, repaired.flowId, 'Rina', clock)
    expect(await listBrokenFlows(db, WS)).toEqual([])
    expect((await shopeeFlow()).versions.map((version) => version.status)).toEqual(['active', 'archived'])
    // The old version broke on this screen, so going back to it needs a fresh test first.
    await expect(activateFlow(db, WS, live.flowId, 'Rina', clock)).rejects.toThrow(/belum lolos uji/)
  })

  it('does not blame the flow for one post that was taken down', async () => {
    await goLive()
    await addPhone('hp-c', 'SERIALC', 'livoubeauty', [LINK, 'https://id.shp.ee/hilang'])
    const { runId } = await startFlowCalibration(db, { ...SCOPE, deviceId: 'hp-c' }, 'Claude', clock)
    const saved = await saveCalibratedFlow(db, WS, { runId, steps: STEPS, actor: 'Claude' }, clock)
    await connectorTick(GOOD_SCREEN, 'SERIALC')
    await activateFlow(db, WS, saved.flowId, 'Rina', clock)
    for (let round = 0; round < 4; round += 1) {
      await connectorTick(GOOD_SCREEN, 'SERIALC')
      clock += 3 * HOUR
    }
    const failures = await db.select().from(mobileFlowRuns).where(eq(mobileFlowRuns.mode, 'live'))
    expect(new Set(failures.map((run) => run.unggahanId))).toEqual(new Set(['u-hp-c-1']))
    expect(failures.length).toBeGreaterThanOrEqual(BROKEN_AFTER_FAILURES)
    expect(await listBrokenFlows(db, WS)).toEqual([])
  })

  it('does not count phone trouble as a broken step', async () => {
    await goLive()
    for (let attempt = 0; attempt < BROKEN_AFTER_FAILURES + 1; attempt += 1) {
      clock += 7 * HOUR
      await connectorTick([{ text: '09.41', id: 'com.android.systemui:id/keyguard_clock' }])
    }
    expect(await listBrokenFlows(db, WS)).toEqual([])
    const [post] = await db.select().from(unggahans).where(eq(unggahans.id, 'u-hp-a-0'))
    expect(post).toMatchObject({ lastSyncStatus: 'failed', lastSyncError: 'Layar HP terkunci' })
  })

  it('goes back to an earlier version and can be switched off', async () => {
    const first = await goLive()
    const second = await calibrate()
    await connectorTick(GOOD_SCREEN)
    await activateFlow(db, WS, second.flowId, 'Rina', clock)
    await activateFlow(db, WS, first.flowId, 'Rina', clock)
    expect((await shopeeFlow()).versions.map(({ version, status }) => [version, status])).toEqual([
      [2, 'archived'],
      [1, 'active'],
    ])
    await deactivateFlow(db, WS, first.flowId, clock)
    clock += 7 * HOUR
    expect((await connectorTick(GOOD_SCREEN)).phone.calls).toEqual([])
  })

  it('leaves a phone alone while an agent is learning on it', async () => {
    await goLive()
    await db.insert(accounts).values({ id: 'acc-tt', platform: 'tiktok', username: 'sliceoflivou' })
    await db.insert(unggahans).values({
      id: 'u-tt', contentId: 'c-hp-a-0', platform: 'tiktok', socialAccountId: 'acc-tt',
      linkUpload: 'https://www.tiktok.com/@sliceoflivou/video/1', uploadedAt: new Date(NOW - HOUR).toISOString(),
    })
    const scope = { workspaceId: WS, bridgeId: BRIDGE, generation: 1 }
    await startFlowCalibration(db, SCOPE, 'Claude', clock)
    expect((await pollDueFlowRuns(db, scope, ['SERIALA'], clock)).runs).toEqual([])
    expect(await pollDueMobileMetricsSync(db, scope, ['SERIALA'], clock)).toEqual([])
    clock += LEARNING_IDLE_MS + 1
    expect(await pollDueMobileMetricsSync(db, scope, ['SERIALA'], clock)).toHaveLength(1)
  })

  it('keeps reading older posts once a day until the 30-day comparison is in', async () => {
    const daysAgo = (days: number) => new Date(NOW - days * 24 * HOUR).toISOString()
    await db.insert(accounts).values({ id: 'acc-tt', platform: 'tiktok', username: 'sliceoflivou' })
    await db.insert(unggahans).values({
      id: 'u-tt', contentId: 'c-hp-a-0', platform: 'tiktok', socialAccountId: 'acc-tt', cartConfirmed: true,
      linkUpload: 'https://www.tiktok.com/@sliceoflivou/video/1', uploadedAt: daysAgo(20), latestMeasuredAt: daysAgo(0.5),
    })
    const due = async (change: Partial<typeof unggahans.$inferInsert>) => {
      // Start every case with nothing waiting; a claimed reading stays queued until it reports back.
      const idle = { lastSyncAttemptAt: null, lastSyncStatus: null, refreshStatus: 'idle' }
      await db.update(unggahans).set({ ...idle, ...change }).where(eq(unggahans.id, 'u-tt'))
      return pollDueMobileMetricsSync(db, { workspaceId: WS, bridgeId: BRIDGE, generation: 1 }, ['SERIALA'], NOW)
    }
    expect(await due({})).toEqual([])
    expect(await due({ latestMeasuredAt: daysAgo(1.1) })).toHaveLength(1)
    expect(await due({ latestMeasuredAt: daysAgo(1.1), uploadedAt: daysAgo(40) })).toEqual([])
  })

  it('drops the result of a claim that is no longer valid and closes tests that went silent', async () => {
    const saved = await calibrate()
    const scope = { workspaceId: WS, bridgeId: BRIDGE, generation: 1 }
    const [claimed] = (await pollDueFlowRuns(db, scope, ['SERIALA'], clock)).runs
    expect(claimed).toMatchObject({ mode: 'test', post: { linkUpload: LINK } })
    await expect(queueFlowTest(db, WS, saved.flowId, 'Rina', clock)).rejects.toThrow(/masih ada/i)

    const client = createMobileUploadJobsClient({
      origin: ORIGIN, credential: TOKEN,
      fetch: (url, init) => handleMobileUploadJobsRequest(new Request(url as string, init), { db, now: () => clock }),
    })
    await expect(
      client.completeFlowRun?.({
        runId: claimed.runId, deviceSerial: 'SERIALA', claimToken: 'z'.repeat(43), ok: true, steps: [],
        metrics: { views: 9 }, stepFault: false,
      }),
    ).rejects.toThrow(/HTTP 409/)

    clock += 6 * 60_000
    await pollDueFlowRuns(db, scope, ['SERIALA'], clock)
    expect((await shopeeFlow()).run).toMatchObject({ status: 'failed', message: expect.stringMatching(/terputus/) })
  })
})
