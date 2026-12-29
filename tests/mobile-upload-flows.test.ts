import { createHash } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMobileFlowRunner, createUploadFlowPreparer } from '@/connector/core/mobile-flow-engine'
import { createDefaultMobileMcpUploadDriver } from '@/connector/core/mobile-platform-uploader'
import {
  createMobileUploadJobsClient,
  createMultiDeviceUploadScheduler,
} from '@/connector/core/mobile-upload-scheduler'
import type { StagedJobMedia } from '@/connector/core/mobile-media-transfer'
import { canFlowUpload, MOBILE_FLOW_TARGETS, mobileFlowStepsSchemas, type MobileFlowStep } from '@/connector/protocol/mobile-flow'
import type { ClaimedMobileUploadJob } from '@/connector/protocol/mobile-upload-jobs'
import type { DbConnection } from '@/db'
import {
  accounts,
  autoSchedulePublications,
  autoScheduleStages,
  contentProducts,
  contents,
  contentSlides,
  iamApplications,
  iamOrganizations,
  mobileFlowRuns,
  productAffiliateLinks,
  products,
  workspaceBridges,
  workspaceDevices,
  workspaces,
} from '@/db/schema'
import { ensureQueueRowForPlatform } from '@/lib/api-auto-schedule'
import {
  activateFlow,
  applyFlowFix,
  getFlowRun,
  listBrokenFlows,
  listProvenUploads,
  listDeviceFlows,
  reportLearningStep,
  saveCalibratedFlow,
  startFlowCalibration,
  tryAllFlows,
  tryFlow,
  type FlowScope,
} from '@/lib/mobile-flows'
import { suggestedSteps, withKnownTargets, withOptionalSteps } from '@/lib/mobile-flow-starter'
import { handleMobileUploadMediaRequest } from '@/lib/mobile-upload-media'
import { handleMobileUploadJobsRequest } from '@/lib/mobile-upload-runner'
import { listLastPhoneJobs } from '@/lib/phone-jobs'
import { mediaKindFor } from '@/lib/photos'
import { dispatchQueueMain } from '@/lib/provider-dispatch'
import { assignAccountIdentityToDevice } from '@/lib/workspaces/device-account-slots'
import { createFakePhone, type FakeScreen } from './helpers/fake-phone'
import { createTestDb } from './helpers/test-db'

const WS = 'ws-up'
const NOW = Date.parse('2099-12-10T03:00:00.000Z')
const HOUR = 60 * 60_000
const ORIGIN = 'https://affiliate.example.test'
const BRIDGE = 'H'.repeat(21)
const TOKEN = `wbridge_${BRIDGE}_${'u'.repeat(43)}`
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString('base64')
const CAPTION = 'Lip tint tahan seharian'
const ID = 'com.shopee.id.dfpluginshopee16:id'
const SCOPE: FlowScope = { workspaceId: WS, deviceId: 'hp-a', platform: 'shopee', kind: 'upload_post' }

/** Written for an app layout the built-in steps do not know. */
const STEPS: MobileFlowStep[] = [
  { id: 'mulai', title: 'Buka menu video', action: { do: 'tap', target: ['exact:Rekam Cerita Toko'] } },
  { id: 'video', title: 'Pilih video', action: { do: 'pick_media' } },
  { id: 'produk', title: 'Buka produk', each: 'product', action: { do: 'tap', target: ['Tambah Produk'] } },
  { id: 'cari', title: 'Cari produk', each: 'product', action: { do: 'type_product', target: ['edittext'] } },
  { id: 'pilih', title: 'Pilih produk', each: 'product', action: { do: 'tap_product', target: ['exact:Tambah'] } },
  { id: 'caption', title: 'Isi caption', action: { do: 'type_caption', target: [`${ID}/et_caption`] } },
  { id: 'posting', title: 'Siap posting', action: { do: 'publish', target: [`${ID}/btn_post`] } },
]

const composer = (caption: string): FakeScreen => [
  { text: 'Tambah Produk', at: [540, 700] },
  { text: caption, id: `${ID}/et_caption`, type: 'EditText', at: [540, 300] },
  { text: 'Posting', id: `${ID}/btn_post`, at: [540, 2200] },
]

function shopeePhone(startButton = 'Rekam Cerita Toko') {
  return createFakePhone({
    screens: {
      app: [{ text: startButton, at: [540, 900] }],
      gallery: [{ id: 'com.shopee.id:id/iv_picture', at: [540, 900] }],
      composer: composer(''),
      picker: [
        { text: 'Cari produk', type: 'EditText', at: [540, 200] },
        { text: 'Livou Lip Tint Velvet', at: [300, 900] },
        { text: 'Tambah', id: 'tambah', at: [900, 920] },
      ],
      filled: composer(CAPTION),
      posted: [{ text: 'Video berhasil diposting' }],
    },
    routes: {
      launch: 'app',
      [`tap:${startButton}`]: 'gallery',
      'tap:com.shopee.id:id/iv_picture': 'composer',
      'tap:Tambah Produk': 'picker',
      'tap:tambah': 'composer',
      [`type:${CAPTION}`]: 'filled',
      [`tap:${ID}/btn_post`]: 'posted',
    },
  })
}

let db: DbConnection
let clock = NOW

async function addVideo(id: string, scheduledAt?: string) {
  await db.insert(contents).values({
    id, workspaceId: WS, contentCode: id, jenis: 'reel', filename: `contents/${id}/${id}_cover.jpg`,
    videoFilename: `contents/${id}/${id}_01_a.mp4`, accountUsername: 'sliceoflivou',
  })
  await db.insert(contentProducts).values({
    id: `cp-${id}`, workspaceId: WS, contentId: id, productId: 'prod', position: 1, productName: 'Lip Tint Velvet',
    brand: 'Livou', shopeeLink: 'https://shopee.co.id/product/1/1', affiliateLink: 'https://s.shopee.co.id/a',
  })
  await db.insert(autoSchedulePublications).values({ id: `pub-${id}`, contentId: id, caption: CAPTION })
  if (!scheduledAt) return
  const queueId = await ensureQueueRowForPlatform(db, id, 'shopee')
  const sent = await dispatchQueueMain(db, queueId!, 1, scheduledAt)
  if (!sent.ok) throw new Error(sent.error)
}

beforeEach(async () => {
  clock = NOW
  db = (await createTestDb()) as unknown as DbConnection
  await db.insert(iamOrganizations).values({ id: 'org', name: 'Org' })
  await db.insert(iamApplications).values({ id: 'app', name: 'App' })
  await db.insert(workspaces).values({ id: WS, organizationId: 'org', applicationId: 'app', name: 'Kantor', active: true })
  await db.insert(workspaceBridges).values({
    id: BRIDGE, workspaceId: WS, name: 'PC Kantor', hostId: 'host',
    credentialHash: createHash('sha256').update(TOKEN).digest('hex'),
  })
  await db.insert(workspaceDevices).values({
    id: 'hp-a', workspaceId: WS, bridgeId: BRIDGE, serial: 'SERIALA', name: 'HP A', state: 'device',
    lastSeenAt: new Date(NOW).toISOString(),
  })
  await db.insert(accounts).values({ id: 'acc', platform: 'shopee', username: 'sliceoflivou' })
  await assignAccountIdentityToDevice(db, WS, { deviceId: 'hp-a', identityUsername: 'sliceoflivou', slotNumber: 1 })
  await db.insert(products).values({
    id: 'prod', workspaceId: WS, brand: 'Livou', name: 'Lip Tint Velvet', photoFilename: 'p.jpg',
    shopeeLink: 'https://shopee.co.id/product/1/1', picName: 'Admin',
  })
  await db.insert(productAffiliateLinks).values({
    id: 'link', productId: 'prod', affiliateAccountId: 'acc', platform: 'shopee', link: 'https://s.shopee.co.id/a',
  })
  await addVideo('001-R')
})

/** One tick of the real connector code against a pretend phone. */
async function tick(phone = shopeePhone(), serial = 'SERIALA', permissionWaitMs = 5000, unreachable?: string) {
  const staged: string[] = []
  const cleaned: string[] = []
  const screenshots: string[] = []
  const jobsClient = createMobileUploadJobsClient({
    origin: ORIGIN,
    credential: TOKEN,
    fetch: async (url, init) =>
      unreachable && String(init?.body).includes(unreachable) ? new Response('sebentar', { status: 502 }) : handleMobileUploadJobsRequest(new Request(url as string, init), {
        db,
        now: () => clock,
        storageReady: () => true,
        storeScreenshot: async (key) => void screenshots.push(key),
      }),
  })
  const captureFailureScreenshot = async () => ({ base64: PNG, mimeType: 'image/png' as const })
  const scheduler = createMultiDeviceUploadScheduler({
    jobsClient,
    renewIntervalMs: 0,
    completeRetryDelaysMs: [1],
    mediaStager: {
      async stageJobMediaToDevice({ jobId, queueId, expectedSerial }) {
        // The same authorised request the real stager starts with.
        const response = await handleMobileUploadMediaRequest(
          new Request(`${ORIGIN}/api/internal-mobile-upload/media?queueId=${queueId}`, {
            headers: { Authorization: `Bearer ${TOKEN}` },
          }),
          { db },
        )
        if (!response.ok) throw new Error(`Media ditolak (${response.status})`)
        const manifest = (await response.json()) as { items: { fileName: string; objectKey: string }[] }
        staged.push(jobId)
        return {
          jobId, queueId, deviceSerial: expectedSerial, localDir: '', remoteDir: '',
          items: manifest.items.map((item, index) => ({
            index, objectKey: item.objectKey, kind: mediaKindFor(item.objectKey), fileName: item.fileName,
            localPath: '', remotePath: '', bytes: 1, sha256: '',
          })),
          cleanup: async () => void cleaned.push(jobId),
        }
      },
      cleanupJobMedia: async ({ jobId }) => void cleaned.push(jobId),
    },
    listDevices: async () => [{ id: serial, name: 'HP', state: 'online' }],
    uploadDriver: createDefaultMobileMcpUploadDriver(phone.invoke, {
      stepDelayMs: 0,
      captureFailureScreenshot,
      prepareUploadWithFlow: createUploadFlowPreparer(phone.invoke, {
        stepDelayMs: 0,
        findTimeoutMs: 0,
        permissionWaitMs,
        captureFailureScreenshot,
      }),
    }),
    flowRunner: createMobileFlowRunner(phone.invoke, { stepDelayMs: 0, findTimeoutMs: 0 }),
  })
  await scheduler.runTick()
  await scheduler.waitForIdle()
  // Outcome of a live flow is reported on the side; give it a moment to land.
  await vi.waitFor(async () => {
    const open = await db.select().from(mobileFlowRuns).where(eq(mobileFlowRuns.status, 'running'))
    expect(open.filter((run) => run.mode !== 'learn')).toEqual([])
  })
  return { phone, staged, cleaned, screenshots }
}

const uploadFlow = async () =>
  (await listDeviceFlows(db, WS, 'hp-a', clock)).find((flow) => flow.kind === 'upload_post')!

async function learnAndTest() {
  const { runId } = await startFlowCalibration(db, SCOPE, 'Claude', clock)
  await tick()
  const saved = await saveCalibratedFlow(db, WS, { runId, steps: STEPS, actor: 'Claude' }, clock)
  return { runId, saved, test: await tick() }
}

const PUBLISH = `${ID}/btn_post`

describe('teaching a phone to upload', () => {
  it('puts an example video on the phone before the agent starts, and takes it off afterwards', async () => {
    const started = await startFlowCalibration(db, SCOPE, 'Claude', clock)
    expect(started.sampleUpload).toMatchObject({
      contentCode: '001-R', caption: CAPTION, productNames: ['Livou Lip Tint Velvet'], expectedUsername: 'sliceoflivou',
    })
    expect((await uploadFlow()).run).toMatchObject({ status: 'running', mediaReady: false })

    const { staged, phone } = await tick()
    expect(staged).toEqual([started.runId])
    // Copying the video must not touch the screen the agent is about to use.
    expect(phone.calls).toEqual([])
    expect((await uploadFlow()).run).toMatchObject({ mediaReady: true, post: { contentCode: '001-R' } })

    await reportLearningStep(db, WS, { runId: started.runId, stop: 'Belum ketemu tombolnya' }, clock)
    expect((await tick()).cleaned).toEqual([started.runId])
  })

  it('rehearses the saved steps up to the publish button and never presses it', async () => {
    const { runId, saved, test } = await learnAndTest()
    expect(test.cleaned[0]).toBe(runId)
    expect(test.phone.tapped).toContain('tambah')
    expect(test.phone.tapped).not.toContain(PUBLISH)
    expect(test.phone.tools()).toContain('mobile_terminate_app')

    const { run, versions } = await uploadFlow()
    // The last screen is what a person checks before trusting the flow with a real post.
    expect(run).toMatchObject({ mode: 'test', status: 'passed', screenshotKey: test.screenshots[0] })
    expect(run?.steps.map((step) => step.status)).toEqual(STEPS.map(() => 'ok'))
    expect(versions[0]).toMatchObject({ id: saved.flowId, status: 'draft' })
    expect(versions[0].testedAt).toBeTruthy()
  })

  it('serves example media only while a claim is held', async () => {
    const { runId } = await startFlowCalibration(db, SCOPE, 'Claude', clock)
    const ask = () =>
      handleMobileUploadMediaRequest(
        new Request(`${ORIGIN}/api/internal-mobile-upload/media?queueId=${runId}`, {
          headers: { Authorization: `Bearer ${TOKEN}` },
        }),
        { db },
      )
    expect((await ask()).status).toBe(404)
    await tick()
    expect((await ask()).status).toBe(404)
  })
})

describe('a phone nobody calibrated before', () => {
  const NEW: FlowScope = { ...SCOPE, deviceId: 'hp-b' }
  beforeEach(async () => {
    await db.insert(workspaceDevices).values({
      id: 'hp-b', workspaceId: WS, bridgeId: BRIDGE, serial: 'SERIALB', name: 'HP Baru', state: 'device',
      lastSeenAt: new Date(NOW).toISOString(),
    })
  })
  const newFlow = async () =>
    (await listDeviceFlows(db, WS, 'hp-b', clock)).find((flow) => flow.platform === 'shopee' && flow.kind === 'upload_post')!

  it('passes by itself with the steps of another phone, without any AI, account or video of its own', async () => {
    await learnAndTest()
    // Never switched on over there; having passed the test is what counts.
    expect((await uploadFlow()).versions[0].status).toBe('draft')
    expect(await listProvenUploads(db, WS)).toEqual([{ deviceId: 'hp-a', platform: 'shopee' }])

    expect(await tryFlow(db, NEW, { actor: 'Rina' }, clock)).toMatchObject({ version: 1, basedOn: 'other_phone' })
    const phone = shopeePhone()
    const { staged } = await tick(phone, 'SERIALB')
    expect(staged).toHaveLength(1)
    const { run, versions } = await newFlow()
    expect(run?.message).toBeNull()
    expect(run).toMatchObject({ mode: 'test', status: 'passed', post: { contentCode: '001-R' } })
    expect(versions[0]).toMatchObject({ createdBy: 'Rina', note: 'Langkah dari HP lain yang sudah lolos uji' })
    expect(phone.tapped).not.toContain(PUBLISH)
    expect(await listProvenUploads(db, WS)).toHaveLength(2)
  })

  it('needs one corrected step when the app looks different there, and teaches it to the next phone', async () => {
    await learnAndTest()
    const { runId } = await tryFlow(db, NEW, { actor: 'Claude' }, clock)
    await tick(shopeePhone('Mulai Rekam'), 'SERIALB')
    const failed = await getFlowRun(db, WS, runId, clock)
    expect(failed).toMatchObject({ status: 'failed', failedStep: { step: { id: 'mulai' } } })
    // The control to use is right there, so nobody has to walk through the app to find it.
    expect(failed.failureScreen).toContain('text="Mulai Rekam"')

    clock += 1000
    await tryFlow(
      db, NEW,
      { actor: 'Claude', fix: { steps: [{ id: 'mulai', title: 'Buka menu video', action: { do: 'tap', target: ['exact:Mulai Rekam'] } }], remove: [] } },
      clock,
    )
    await tick(shopeePhone('Mulai Rekam'), 'SERIALB')
    const { run, versions } = await newFlow()
    expect(run).toMatchObject({ mode: 'test', status: 'passed' })
    expect(versions[0].steps.map((step) => step.id)).toEqual(STEPS.map((step) => step.id))

    await db.insert(workspaceDevices).values({
      id: 'hp-c', workspaceId: WS, bridgeId: BRIDGE, serial: 'SERIALC', name: 'HP C', state: 'device', lastSeenAt: new Date(NOW).toISOString(),
    })
    const third = await startFlowCalibration(db, { ...SCOPE, deviceId: 'hp-c' }, 'Claude', clock)
    expect(third.steps[0].action).toMatchObject({ target: ['exact:Mulai Rekam', 'exact:Rekam Cerita Toko'] })
  })

  describe('when Android asks for a permission', () => {
    /** The question covers the app until somebody answers it on the phone. */
    function askingPhone(answeredAfterLooks: number) {
      const phone = shopeePhone()
      const { invoke } = phone
      let looks = 0
      return Object.assign(phone, {
        invoke: (async (serial, tool, args, signal) => {
          const covered = phone.current === 'gallery' && looks < answeredAfterLooks
          if (!covered || tool !== 'mobile_list_elements_on_screen') return invoke(serial, tool, args, signal)
          looks += 1
          const dialog = createFakePhone({
            start: 'ask',
            screens: {
              ask: [
                { text: 'Izinkan Shopee mengakses foto?', id: 'com.android.permissioncontroller:id/permission_message' },
                { text: 'Izinkan semua', id: 'com.android.permissioncontroller:id/permission_allow_all_button', type: 'Button' },
                { text: 'Jangan izinkan', id: 'com.android.permissioncontroller:id/permission_deny_button', type: 'Button' },
              ],
            },
          })
          return dialog.invoke(serial, tool, args, signal)
        }) as typeof invoke,
      })
    }

    it('waits for the owner and then goes on by itself, without ever answering', async () => {
      await learnAndTest()
      await tryFlow(db, NEW, { actor: 'Rina' }, clock)
      const phone = askingPhone(3)
      await tick(phone, 'SERIALB')
      expect((await newFlow()).run?.status).toBe('passed')
      expect(phone.tapped.join()).not.toContain('permission')
    })

    it('says what to answer when nobody does, and does not blame the steps', async () => {
      await learnAndTest()
      const { runId } = await tryFlow(db, NEW, { actor: 'Rina' }, clock)
      const phone = askingPhone(Infinity)
      await tick(phone, 'SERIALB', 0)
      const run = await getFlowRun(db, WS, runId, clock)
      expect(run.status).toBe('failed')
      expect(run.message).toBe('HP menunggu jawaban Anda: "Izinkan Shopee mengakses foto?" Jawab di layar HP, lalu coba lagi')
      expect(run.failureScreen).toBeNull()
      expect(phone.tapped.join()).not.toContain('permission')
    })
  })

  it('blames the phone, not the steps, when nobody is signed in', async () => {
    const { runId } = await tryFlow(db, NEW, { actor: 'Rina' }, clock)
    const phone = createFakePhone({ screens: { app: [{ text: 'Masuk' }, { text: 'Daftar' }] }, routes: { launch: 'app' } })
    await tick(phone, 'SERIALB')
    const run = await getFlowRun(db, WS, runId, clock)
    expect(run.status).toBe('failed')
    expect(run.failureScreen).toBeNull()
    expect(run.message).toContain('belum login')
    expect(run.message).not.toContain('@')
  })

  it('tries every app with one press and says which ones cannot be tried yet', async () => {
    await db.delete(contentProducts)
    expect(await tryAllFlows(db, WS, 'hp-b', 'Rina', clock)).toEqual({
      started: ['tiktok', 'instagram', 'facebook'],
      skipped: ['shopee'],
    })
    // Pressing again while it is waiting changes nothing.
    expect((await tryAllFlows(db, WS, 'hp-b', 'Rina', clock)).started).toEqual([])
    await expect(tryFlow(db, { ...NEW, deviceId: 'tidak-ada' }, { actor: 'Rina' }, clock)).rejects.toThrow('HP tidak ditemukan')
  })

  it('keeps the own targets in front and inserts an extra step before the one that failed', () => {
    const tap = (id: string, ...target: string[]): MobileFlowStep => ({ id, title: id, action: { do: 'tap', target } })
    expect(withKnownTargets([tap('a', '1', '2'), tap('b', 'x')], [[tap('a', '2', '3')], [tap('a', '4', '5', '6', '7')]])).toEqual([
      tap('a', '1', '2', '3', '4', '5', '6'),
      tap('b', 'x'),
    ])
    const maybe = (id: string): MobileFlowStep => ({ ...tap(id, 'x'), optional: true })
    // Steps only some phones need travel along; required ones that were missing here do not.
    expect(withOptionalSteps([tap('a', '1'), tap('c', '3')], [maybe('a'), maybe('b'), tap('wajib', '9'), tap('c', '3')])).toEqual([
      { ...tap('a', '1'), optional: true }, maybe('b'), tap('c', '3'),
    ])
    const steps = [tap('a', '1'), tap('b', '2'), tap('c', '3')]
    expect(applyFlowFix(steps, { steps: [tap('popup', 'x'), tap('c', '9')], remove: ['a'] }, 'c').map((step) => step.id)).toEqual(['b', 'popup', 'c'])
    expect(() => applyFlowFix(steps, { steps: [tap('popup', 'x')], remove: [] }, null)).toThrow(/setelah ada langkah yang gagal/)
    // Everything known can go into one try, wherever it belongs.
    const fixed = applyFlowFix(steps, { steps: [{ ...tap('jauh', 'y'), after: 'a' }, tap('popup', 'x')], remove: [] }, 'c')
    expect(fixed.map((step) => step.id)).toEqual(['a', 'jauh', 'b', 'popup', 'c'])
    expect(fixed[1]).toEqual(tap('jauh', 'y'))
    expect(() => applyFlowFix(steps, { steps: [{ ...tap('jauh', 'y'), after: 'z' }], remove: [] }, 'c')).toThrow(/"z" tidak ada/)
  })
})

describe('a rehearsal', () => {
  const STAGED = (kind: 'video' | 'photo') =>
    ({ items: [{ index: 0, objectKey: 'x', kind, fileName: 'x.mp4', localPath: '', remotePath: '', bytes: 1, sha256: '' }] }) as unknown as StagedJobMedia
  const JOB = {
    platform: 'shopee', deviceSerial: 'SERIALA', deviceName: 'HP A', expectedUsername: 'sliceoflivou',
    caption: CAPTION, productNames: ['Lip Tint Velvet'],
  } as unknown as ClaimedMobileUploadJob

  it.each([
    ['a photo', 'photo' as const, true, STEPS],
    ['a driver without the flow engine', 'video' as const, false, STEPS],
    ['steps that no longer match', 'video' as const, true, STEPS.map((step) => (step.id === 'mulai' ? { ...step, action: { do: 'tap' as const, target: ['exact:Hilang'] } } : step))],
  ])('never publishes with %s, although the built-in steps would work', async (_name, kind, withEngine, steps) => {
    const phone = shopeePhone('Buat Video')
    const driver = createDefaultMobileMcpUploadDriver(phone.invoke, {
      stepDelayMs: 0,
      captureFailureScreenshot: async () => undefined,
      ...(withEngine
        ? { prepareUploadWithFlow: createUploadFlowPreparer(phone.invoke, { stepDelayMs: 0, findTimeoutMs: 0 }) }
        : {}),
    })
    expect(await driver(JOB, STAGED(kind), undefined, { steps, rehearsal: true })).toMatchObject({ outcome: 'failed' })
    expect(phone.tapped).not.toContain(PUBLISH)
    // Without a rehearsal the same phone does publish, so the check above means something.
    if (kind === 'video') {
      expect(await driver(JOB, STAGED(kind))).toMatchObject({ outcome: 'published' })
      expect(phone.tapped).toContain(PUBLISH)
    }
  })
})

describe('platforms without a cart', () => {
  it('start from steps that already follow the rules, and only Shopee has to attach products', () => {
    for (const { platform, kind } of MOBILE_FLOW_TARGETS) {
      const steps = suggestedSteps({ platform, kind })
      expect(mobileFlowStepsSchemas[kind].safeParse(steps).error?.issues ?? []).toEqual([])
      if (kind === 'upload_post') expect(canFlowUpload(platform, steps)).toBe(true)
    }
    expect(canFlowUpload('shopee', suggestedSteps({ platform: 'tiktok', kind: 'upload_post' }))).toBe(false)
  })

  it('publish with taught steps on Instagram and never claim a cart that does not exist', async () => {
    const IG = 'com.instagram.android:id'
    const phone = createFakePhone({
      packages: ['com.instagram.android'],
      screens: {
        app: [{ text: 'Rekam momen', at: [540, 900] }],
        gallery: [{ id: `${IG}/gallery_grid_item_thumbnail`, label: 'Video 1', at: [540, 900] }],
        composer: [{ text: '', id: `${IG}/caption_input_text_view`, type: 'EditText', at: [540, 300] }, { text: 'Bagikan', id: `${IG}/share_button`, at: [540, 2200] }],
        filled: [{ text: CAPTION, id: `${IG}/caption_input_text_view`, type: 'EditText', at: [540, 300] }, { text: 'Bagikan', id: `${IG}/share_button`, at: [540, 2200] }],
        feed: [{ id: `${IG}/feed_tab`, label: 'Beranda' }, { text: 'Reel berhasil dibagikan' }],
      },
      routes: {
        launch: 'app', 'tap:Rekam momen': 'gallery', [`tap:${IG}/gallery_grid_item_thumbnail`]: 'composer',
        [`type:${CAPTION}`]: 'filled', [`tap:${IG}/share_button`]: 'feed',
      },
    })
    const driver = createDefaultMobileMcpUploadDriver(phone.invoke, {
      stepDelayMs: 0,
      captureFailureScreenshot: async () => undefined,
      prepareUploadWithFlow: createUploadFlowPreparer(phone.invoke, { stepDelayMs: 0, findTimeoutMs: 0 }),
    })
    const result = await driver(
      { platform: 'instagram', deviceSerial: 'SERIALA', deviceName: 'HP A', expectedUsername: 'sliceoflivou', caption: CAPTION, productNames: ['Lip Tint Velvet'] } as unknown as ClaimedMobileUploadJob,
      { items: [{ index: 0, objectKey: 'x', kind: 'video', fileName: 'x.mp4', localPath: '', remotePath: '', bytes: 1, sha256: '' }] } as unknown as StagedJobMedia,
      undefined,
      {
        steps: [
          { id: 'mulai', title: 'Buka kamera', action: { do: 'tap', target: ['exact:Rekam momen'] } },
          { id: 'video', title: 'Pilih video', action: { do: 'pick_media' } },
          { id: 'caption', title: 'Isi caption', action: { do: 'type_caption', target: [`${IG}/caption_input_text_view`] } },
          { id: 'bagikan', title: 'Siap', action: { do: 'publish', target: [`${IG}/share_button`] } },
        ],
      },
    )
    expect(result).toMatchObject({ outcome: 'published' })
    expect(result).not.toHaveProperty('cartAttached')
    expect(phone.tapped.filter((item) => item === `${IG}/share_button`)).toHaveLength(1)
  })
})

describe('uploading with a taught flow', () => {
  async function goLive() {
    const { saved } = await learnAndTest()
    await activateFlow(db, WS, saved.flowId, 'Rina', clock)
    return saved
  }
  const stageOf = async () => (await db.select().from(autoScheduleStages))[0]

  it('publishes a scheduled video with the taught steps, without an agent', async () => {
    await goLive()
    await addVideo('002-R', new Date(NOW + HOUR).toISOString())
    clock = NOW + HOUR + 60_000
    const { phone } = await tick()
    expect(phone.tapped.filter((item) => item === PUBLISH)).toHaveLength(1)
    expect(await stageOf()).toMatchObject({ status: 'completed' })
    expect((await uploadFlow()).versions[0].lastSuccessAt).toBeTruthy()
    // The website may now say "Terakhir berhasil" for this phone, based on a real upload.
    expect(await listLastPhoneJobs(db, WS)).toMatchObject([
      { deviceId: 'hp-a', platform: 'shopee', jobKind: 'content_upload', outcome: 'published' },
    ])
  })

  it('stops when the layout changes instead of taking the newest video of the gallery, until it matches again', async () => {
    await goLive()
    for (const [index, code] of ['002-R', '003-R', '004-R'].entries()) {
      const at = clock + 2 * HOUR
      await addVideo(code, new Date(at).toISOString())
      clock = at + 60_000
      // The taught button is gone; this one the built-in steps know.
      const { phone } = await tick(shopeePhone('Buat Video'))
      expect(phone.tapped).toEqual([])
      expect((await db.select().from(autoScheduleStages))[index]).toMatchObject({ status: 'failed' })
      expect(await listBrokenFlows(db, WS)).toHaveLength(index === 0 ? 0 : 1)
    }
    expect((await uploadFlow()).versions[0].broken).toMatchObject({ stepId: 'mulai' })

    const at = clock + 2 * HOUR
    await addVideo('005-R', new Date(at).toISOString())
    clock = at + 60_000
    const { phone } = await tick()
    expect(phone.tapped.filter((item) => item === PUBLISH)).toHaveLength(1)
    expect(await listBrokenFlows(db, WS)).toEqual([])
  })

  it('publishes nothing while the website cannot say which steps to use', async () => {
    await goLive()
    await addVideo('002-R', new Date(NOW + HOUR).toISOString())
    clock = NOW + HOUR + 60_000
    const { phone } = await tick(shopeePhone('Buat Video'), 'SERIALA', 5000, 'get_upload_flow')
    expect(phone.tapped).toEqual([])
    expect(await stageOf()).toMatchObject({ status: 'failed' })
  })

  it('uses the built-in steps on a phone nobody calibrated', async () => {
    await addVideo('002-R', new Date(NOW + HOUR).toISOString())
    clock = NOW + HOUR + 60_000
    const { phone } = await tick(shopeePhone('Buat Video'))
    expect(phone.tapped).toContain(PUBLISH)
    expect(await db.select().from(mobileFlowRuns)).toEqual([])
  })
})

describe('a carousel by phone', () => {
  const TT = 'com.ss.android.ugc.trill:id'
  const PHOTO_SCOPE: FlowScope = { workspaceId: WS, deviceId: 'hp-a', platform: 'tiktok', kind: 'upload_photos' }
  const PHOTO_STEPS: MobileFlowStep[] = [
    { id: 'buat', title: 'Buat', action: { do: 'tap', target: ['exact:Buat'] } },
    { id: 'album', title: 'Pilih album', action: { do: 'tap', target: ['exact:{album}'] } },
    { id: 'foto', title: 'Pilih foto', action: { do: 'pick_photos', target: [`${TT}/bulat`] } },
    { id: 'lanjut', title: 'Lanjut', action: { do: 'tap', target: ['Berikutnya'] } },
    { id: 'caption', title: 'Isi caption', action: { do: 'type_caption', target: ['edittext'] } },
    { id: 'posting', title: 'Siap posting', action: { do: 'publish', target: ['exact:Posting'] } },
  ]
  const tiktok = () =>
    createFakePhone({
      packages: ['com.ss.android.ugc.trill'],
      screens: {
        app: [{ text: 'Buat' }],
        albums: [{ text: 'Camera' }, { text: 'sliceoflivou' }],
        gallery: [
          { id: `${TT}/bulat`, at: [100, 500] },
          { id: `${TT}/bulat`, at: [400, 500] },
          { id: `${TT}/bulat`, at: [700, 500] },
          { text: 'Berikutnya (3)', at: [900, 2200] },
        ],
        form: [{ type: 'EditText', at: [540, 300] }, { text: 'Posting', at: [540, 2200] }],
        filled: [{ type: 'EditText', text: CAPTION, at: [540, 300] }, { text: 'Posting', at: [540, 2200] }],
        posted: [{ text: 'Video berhasil diposting' }],
      },
      routes: { launch: 'app', 'tap:Buat': 'albums', 'tap:sliceoflivou': 'gallery', 'tap:Berikutnya (3)': 'form', [`type:${CAPTION}`]: 'filled', 'tap:Posting': 'posted' },
    })

  async function addCarousel(id: string, lastSlide = 'jpg') {
    await db.insert(contents).values({
      id, workspaceId: WS, contentCode: id, jenis: 'carousel', filename: `contents/${id}/${id}_01_a.jpg`, accountUsername: 'sliceoflivou',
    })
    await db.insert(contentSlides).values([
      { id: `${id}-2`, workspaceId: WS, contentId: id, position: 2, filename: `contents/${id}/${id}_02_b.jpg` },
      { id: `${id}-3`, workspaceId: WS, contentId: id, position: 3, filename: `contents/${id}/${id}_03_c.${lastSlide}` },
    ])
    await db.insert(contentProducts).values({
      id: `cp-${id}`, workspaceId: WS, contentId: id, productId: 'prod', position: 1, productName: 'Lip Tint Velvet',
      brand: 'Livou', shopeeLink: 'https://shopee.co.id/product/1/1', affiliateLink: 'https://s.shopee.co.id/a',
    })
    await db.insert(autoSchedulePublications).values({ id: `pub-${id}`, contentId: id, caption: CAPTION })
  }
  const schedule = async (id: string) =>
    dispatchQueueMain(db, (await ensureQueueRowForPlatform(db, id, 'tiktok'))!, 1, new Date(clock + HOUR).toISOString())

  beforeEach(async () => {
    await db.insert(accounts).values({ id: 'acc-tt', platform: 'tiktok', username: 'sliceoflivou' })
  })

  it('needs photo steps that passed on this phone, and then goes out with every slide', async () => {
    await expect(tryFlow(db, PHOTO_SCOPE, { actor: 'Rina' }, clock)).rejects.toThrow(/Belum ada foto/)
    await addCarousel('009-C', 'mp4')
    await expect(tryFlow(db, PHOTO_SCOPE, { actor: 'Rina' }, clock)).rejects.toThrow(/Belum ada foto/)

    await addCarousel('002-C')
    expect(await schedule('002-C')).toMatchObject({ ok: false, error: expect.stringMatching(/kalibrasi dulu/) })
    const { runId } = await startFlowCalibration(db, PHOTO_SCOPE, 'Claude', clock)
    await tick(tiktok())
    const saved = await saveCalibratedFlow(db, WS, { runId, steps: PHOTO_STEPS, actor: 'Claude' }, clock)
    const practice = await tick(tiktok())
    expect(practice.phone.tapped).not.toContain('Posting')
    expect(practice.phone.tapped.filter((item) => item === `${TT}/bulat`)).toHaveLength(3)
    // Photos and videos are proven apart.
    expect(await listProvenUploads(db, WS)).toEqual([])

    await activateFlow(db, WS, saved.flowId, 'Rina', clock)
    expect(await schedule('009-C')).toMatchObject({ ok: false, error: expect.stringMatching(/berisi video/) })
    expect(await schedule('002-C')).toMatchObject({ ok: true })
    clock += HOUR + 60_000
    const { phone } = await tick(tiktok())
    const stages = await db.select().from(autoScheduleStages)
    expect(stages.filter((stage) => stage.status === 'completed')).toHaveLength(1)
    expect(phone.tapped.filter((item) => item === 'Posting')).toHaveLength(1)
  })
})
