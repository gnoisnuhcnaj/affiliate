import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { runInNewContext } from 'node:vm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import {
  accounts,
  iamApplications,
  iamOrganizations,
  workspaceBridges,
  workspaceDevices,
  workspaces,
} from '@/db/schema'
import { createInventoryCredentialStore } from '@/connector/core/inventory-credential-store'
import {
  parseBatteryPercent,
  parseFreeStorageMb,
  parseScreenLocked,
  probeAndroidDeviceTelemetry,
  sweepOrphanRemoteUploadDirs,
  wakeAndPrepareAndroidDevice,
} from '@/connector/core/mobile-device-health'
import type { AdbCommandRunner } from '@/connector/core/mobile-media-transfer'
import {
  createDefaultMobileMcpUploadDriver,
  extractUrlFromText,
} from '@/connector/core/mobile-platform-uploader'
import {
  createMobileUploadJobsClient,
  createMultiDeviceUploadScheduler,
} from '@/connector/core/mobile-upload-scheduler'
import type { ClaimedMobileUploadJob } from '@/connector/protocol/mobile-upload-jobs'
import { handleMobileUploadJobsRequest } from '@/lib/mobile-upload-runner'
import {
  assignAccountIdentityToDevice,
  listWorkspaceDeviceAccountSlots,
} from '@/lib/workspaces/device-account-slots'
import { createTestDb } from './helpers/test-db'
import { withOwnProfile } from './helpers/fake-phone'

const SAMPLE_PNG_BASE64 = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
).toString('base64')

const tempRoots: string[] = []
afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function makeJob(overrides: Partial<ClaimedMobileUploadJob> = {}): ClaimedMobileUploadJob {
  return {
    jobKind: 'content_upload',
    stageId: 'stage-c1',
    queueId: 'queue-c1',
    contentId: 'content-c1',
    contentCode: '401-R',
    workspaceId: 'ws-1',
    deviceId: 'dev-1',
    deviceName: 'HP Kantor 1',
    deviceSerial: 'HP-AUTONOMY-01',
    slotNumber: 2,
    accountId: 'acc-xyz',
    expectedUsername: 'xyz',
    platform: 'instagram',
    caption: 'Promo otomatis',
    productNames: ['Serum Glow'],
    scheduledAt: '2026-12-05T10:00:00+07:00',
    claimToken: 'a'.repeat(43),
    fence: 1,
    leaseExpiresAt: '2026-12-05T10:03:00+07:00',
    ...overrides,
  }
}

function makeStaged() {
  return {
    jobId: 'stage-c1',
    queueId: 'queue-c1',
    deviceSerial: 'HP-AUTONOMY-01',
    localDir: '/tmp/c1',
    remoteDir: '/sdcard/DCIM/LivouUpload/stage-c1',
    items: [
      {
        index: 0,
        objectKey: 'contents/401-R/clip.mp4',
        kind: 'video' as const,
        fileName: '01_clip.mp4',
        localPath: '/tmp/c1/01_clip.mp4',
        remotePath: '/sdcard/DCIM/LivouUpload/stage-c1/01_clip.mp4',
        bytes: 2048,
        sha256: 'b'.repeat(64),
      },
    ],
    cleanup: async () => {},
  }
}

describe('Paket C — Auto-Switch Profile, Pop-up Guard, Humanized Micro-Jitter, & Share -> Copy Link', () => {
  it('auto-switches from Slot 1 (@sliceoflivou) to Slot 2 (@xyz), dismisses blocking pop-up, captures real permalink via Share -> Copy Link, and presses HOME', async () => {
    const toolLog: Array<{ tool: string; args: Record<string, unknown> }> = []
    let screenIdx = 0
    const screens = [
      // 1. Blocking "Not now" promo popup on launch
      [{ ref: 'btn-not-now', text: 'Not now', coordinates: { x: 200, y: 1200, width: 300, height: 80 } }],
      // 2. App home showing Slot 1 (@sliceoflivou) active -> triggers profile switch to @xyz
      [
        { ref: 'handle-current', identifier: 'profile_handle', text: '@sliceoflivou', coordinates: { x: 100, y: 100, width: 300, height: 60 } },
        { ref: 'btn-create', text: 'Create', coordinates: { x: 500, y: 1800, width: 100, height: 100 } },
      ],
      // 3. Account switcher sheet listing Slot 1 & Slot 2
      [
        { ref: 'opt-slot1', text: '@sliceoflivou', coordinates: { x: 100, y: 800, width: 600, height: 90 } },
        { ref: 'opt-slot2', text: '@xyz', coordinates: { x: 100, y: 920, width: 600, height: 90 } },
      ],
      // 4. Switched to @xyz! Create button visible
      [
        { ref: 'handle-xyz', identifier: 'profile_handle', text: '@xyz', coordinates: { x: 100, y: 100, width: 300, height: 60 } },
        { ref: 'btn-create', text: 'Create', coordinates: { x: 500, y: 1800, width: 100, height: 100 } },
      ],
      // 5. Media picker
      [{ ref: 'media-01', text: '01_clip.mp4', coordinates: { x: 100, y: 300, width: 200, height: 200 } }],
      // 6. Next step
      [{ ref: 'btn-next', text: 'Berikutnya', coordinates: { x: 900, y: 1800, width: 120, height: 80 } }],
      // 7. Caption + Publish
      [
        { ref: 'cap-box', text: 'Tulis keterangan', coordinates: { x: 100, y: 400, width: 800, height: 200 } },
        { ref: 'btn-post', text: 'Posting', coordinates: { x: 800, y: 1850, width: 200, height: 90 } },
      ],
      // 8. After typing caption -> Publish
      [{ ref: 'btn-post', text: 'Posting', coordinates: { x: 800, y: 1850, width: 200, height: 90 } }],
      // 9. Post confirmed screen with Share button
      [
        { ref: 'banner-ok', text: 'Berhasil terunggah', coordinates: { x: 100, y: 100, width: 600, height: 60 } },
        { ref: 'btn-share', text: 'Bagikan', coordinates: { x: 850, y: 1600, width: 120, height: 80 } },
      ],
      // 10. Share sheet with Copy Link
      [{ ref: 'btn-copy', text: 'Salin tautan', coordinates: { x: 300, y: 1500, width: 240, height: 80 } }],
    ]

    const driver = createDefaultMobileMcpUploadDriver(
      async (_serial, tool, args) => {
        toolLog.push({ tool, args })
        if (tool === 'mobile_list_apps') {
          return { content: [{ type: 'text', text: JSON.stringify(['com.instagram.android']) }] }
        }
        if (tool === 'mobile_list_elements_on_screen') {
          const payload = screens[Math.min(screenIdx, screens.length - 1)]!
          screenIdx += 1
          return { content: [{ type: 'text', text: JSON.stringify(payload) }] }
        }
        return { content: [{ type: 'text', text: 'ok' }] }
      },
      {
        stepDelayMs: 0,
        readDeviceClipboard: async () => 'https://www.instagram.com/reel/C9xyzRealPermalink/?igsh=123',
      },
    )

    const result = await driver(makeJob(), makeStaged())
    expect(result).toEqual(
      expect.objectContaining({
        outcome: 'published',
        publishedUrl: 'https://www.instagram.com/reel/C9xyzRealPermalink/?igsh=123',
      }),
    )

    // Verify popup dismissed, Slot 2 selected, Copy Link tapped (via coordinate centers), and HOME pressed at the end.
    const tappedArgs = toolLog
      .filter((entry) => entry.tool === 'mobile_click_on_screen_at_coordinates')
      .map((entry) => entry.args)
    expect(tappedArgs).toContainEqual({ x: 350, y: 1240 }) // btn-not-now
    expect(tappedArgs).toContainEqual({ x: 250, y: 130 }) // handle-current
    expect(tappedArgs).toContainEqual({ x: 400, y: 965 }) // opt-slot2
    expect(tappedArgs).toContainEqual({ x: 910, y: 1640 }) // btn-share
    expect(tappedArgs).toContainEqual({ x: 420, y: 1540 }) // btn-copy
    expect(
      toolLog.some(
        (entry) => entry.tool === 'mobile_press_button' && entry.args.button === 'HOME',
      ),
    ).toBe(true)
  })

  it('fails pre-publish with account_switch_failed and captures screenshot when Slot 2 is missing from switcher', async () => {
    let screenIdx = 0
    const screens = [
      [
        { ref: 'handle-current', identifier: 'profile_handle', text: '@sliceoflivou' },
        { ref: 'btn-create', text: 'Create' },
      ],
      // Switcher sheet only has Slot 1; @xyz is not logged in!
      [{ ref: 'opt-slot1', text: '@sliceoflivou' }],
    ]

    const driver = createDefaultMobileMcpUploadDriver(
      async (_serial, tool) => {
        if (tool === 'mobile_list_apps') {
          return { content: [{ type: 'text', text: JSON.stringify(['com.instagram.android']) }] }
        }
        if (tool === 'mobile_list_elements_on_screen') {
          const payload = screens[Math.min(screenIdx, screens.length - 1)]!
          screenIdx += 1
          return { content: [{ type: 'text', text: JSON.stringify(payload) }] }
        }
        if (tool === 'mobile_take_screenshot') {
          return { content: [{ type: 'image', data: SAMPLE_PNG_BASE64, mimeType: 'image/png' }] }
        }
        return { content: [{ type: 'text', text: 'ok' }] }
      },
      { stepDelayMs: 0 },
    )

    const result = await driver(makeJob(), makeStaged())
    expect(result.outcome).toBe('failed')
    if (result.outcome !== 'published') {
      expect(result.failureCode).toBe('account_switch_failed')
      expect(result.failureMessage).toMatch(/@xyz/)
      expect(result.failureScreenshot?.mimeType).toBe('image/png')
    }
  })

  it('applies bounded coordinate micro-jitter when tapping by coordinates with stepDelayMs > 0 and extracts URLs cleanly', async () => {
    expect(
      extractUrlFromText('Cek video ini: https://vt.tiktok.com/ZS2abc123/.', 'tiktok'),
    ).toBe('https://vt.tiktok.com/ZS2abc123/')

    const tapCoords: Array<{ x?: number; y?: number }> = []
    let screenIdx = 0
    const screens = [
      [{ text: 'Create', coordinates: { x: 400, y: 1700, width: 200, height: 100 } }],
      [{ text: '01_clip.mp4', coordinates: { x: 100, y: 300, width: 200, height: 200 } }],
      [{ text: 'Posting', coordinates: { x: 700, y: 1800, width: 200, height: 100 } }],
      [{ text: 'Berhasil terunggah', coordinates: { x: 100, y: 100, width: 400, height: 60 } }],
    ]

    const driver = createDefaultMobileMcpUploadDriver(
      withOwnProfile(async (_serial, tool, args) => {
        if (tool === 'mobile_list_apps') {
          return { content: [{ type: 'text', text: JSON.stringify(['com.instagram.android']) }] }
        }
        if (tool === 'mobile_launch_app') screenIdx = 0
        if (tool === 'mobile_list_elements_on_screen') {
          const payload = screens[Math.min(screenIdx, screens.length - 1)]!
          screenIdx += 1
          return { content: [{ type: 'text', text: JSON.stringify(payload) }] }
        }
        if (tool === 'mobile_click_on_screen_at_coordinates') {
          tapCoords.push({ x: args.x as number, y: args.y as number })
        }
        return { content: [{ type: 'text', text: 'ok' }] }
      }, 'xyz'),
      { stepDelayMs: 1, stepJitterMs: 1, random: () => 0.99 },
    )

    const result = await driver(makeJob({ caption: '' }), makeStaged())
    expect(result.outcome).toBe('published')
    // Center of Create box (400+100=500, 1700+50=1750) shifted by bounded +4px jitter (504, 1754)
    expect(tapCoords[0]).toEqual({ x: 504, y: 1754 })
  })
})

describe('Paket D — Auto-Wake, Lockscreen/Storage Guard, Orphan Sweep, Telemetry Persistence, & Multi-HP Pairing', () => {
  it('parses battery/storage/lockscreen outputs, swipes non-PIN lockscreen, blocks PIN-locked or low-storage phones, and sweeps orphan dirs', async () => {
    expect(parseBatteryPercent('Current Battery Service state:\n  level: 84\n  scale: 100\n')).toBe(84)
    expect(
      parseFreeStorageMb(
        'Filesystem 1K-blocks Used Available Use% Mounted on\n/dev/block/dm-5 115343360 80000000 35343360 70% /data\n',
      ),
    ).toBe(34515)
    expect(parseScreenLocked('  mShowingLockscreen=true\n')).toBe(true)
    expect(parseScreenLocked('  mShowingLockscreen=false\n')).toBe(false)

    // 1. Swipe-unlockable phone wakes up, swipes away lockscreen, and succeeds.
    let swiped = false
    const commands: string[][] = []
    const swipeAdb: AdbCommandRunner = async (args) => {
      commands.push([...args])
      if (args.includes('swipe')) {
        swiped = true
        return { stdout: '', stderr: '' }
      }
      if (args.includes('battery')) return { stdout: '  level: 72\n  scale: 100\n', stderr: '' }
      if (args.includes('df')) {
        return {
          stdout: 'Filesystem 1K-blocks Used Available Use% Mounted on\n/dev/dm 5000000 1000000 4000000 20% /data\n',
          stderr: '',
        }
      }
      if (args.includes('policy')) {
        return { stdout: swiped ? 'mShowingLockscreen=false\n' : 'mShowingLockscreen=true\n', stderr: '' }
      }
      return { stdout: '', stderr: '' }
    }
    const unlocked = await wakeAndPrepareAndroidDevice(swipeAdb, 'HP-SWIPE-01')
    expect(unlocked.ok).toBe(true)
    expect(commands.some((c) => c.includes('224'))).toBe(true)
    expect(commands.some((c) => c.includes('swipe'))).toBe(true)
    expect(unlocked.telemetry.screenLocked).toBe(false)

    // 2. PIN-locked phone stays locked after swipe -> returns device_pin_locked.
    const pinAdb: AdbCommandRunner = async (args) => {
      if (args.includes('policy')) return { stdout: 'mShowingLockscreen=true\n', stderr: '' }
      if (args.includes('battery')) return { stdout: '  level: 50\n', stderr: '' }
      if (args.includes('df')) {
        return { stdout: '/dev/dm 5000000 1000000 4000000 20% /data\n', stderr: '' }
      }
      return { stdout: '', stderr: '' }
    }
    const pinRes = await wakeAndPrepareAndroidDevice(pinAdb, 'HP-PIN-01')
    expect(pinRes.ok).toBe(false)
    if (!pinRes.ok) expect(pinRes.failureCode).toBe('device_pin_locked')

    // 3. Low storage (< 250 MB) blocks content uploads, but checkStorage: false allows tiktok_cart.
    const lowStorageAdb: AdbCommandRunner = async (args) => {
      if (args.includes('policy')) return { stdout: 'mShowingLockscreen=false\n', stderr: '' }
      if (args.includes('df')) {
        return { stdout: '/dev/dm 5000000 4900000 102400 98% /data\n', stderr: '' } // 100 MB
      }
      return { stdout: '', stderr: '' }
    }
    const lowUpload = await wakeAndPrepareAndroidDevice(lowStorageAdb, 'HP-LOW-01', { checkStorage: true })
    expect(lowUpload.ok).toBe(false)
    if (!lowUpload.ok) expect(lowUpload.failureCode).toBe('device_storage_low')

    const lowCart = await wakeAndPrepareAndroidDevice(lowStorageAdb, 'HP-LOW-01', { checkStorage: false })
    expect(lowCart.ok).toBe(true)

    // 4. Orphan sweep deletes /sdcard/DCIM/LivouUpload and purges MediaStore.
    const sweepCmds: string[][] = []
    await sweepOrphanRemoteUploadDirs(async (args) => {
      sweepCmds.push([...args])
      return { stdout: '', stderr: '' }
    }, 'HP-SWEEP-01')
    expect(sweepCmds.some((c) => c.includes('rm') && c.includes('/sdcard/DCIM/LivouUpload'))).toBe(true)
    expect(sweepCmds.some((c) => c.includes('content') && c.includes('delete'))).toBe(true)
  })

  it('persists HP battery/storage/lockscreen telemetry via poll_due_jobs and surfaces it in listWorkspaceDeviceAccountSlots', async () => {
    const db = await createTestDb()
    const workspaceId = 'ws-tel-1'
    const bridgeId = 'T'.repeat(21)
    const token = `wbridge_${bridgeId}_${'q'.repeat(43)}`
    const serial = 'HP-TEL-01'
    const nowMs = Date.parse('2026-12-05T10:00:00+07:00')

    await db.insert(iamOrganizations).values({ id: 'org-t1', name: 'Org Tel' })
    await db.insert(iamApplications).values({ id: 'app-t1', name: 'App Tel' })
    await db.insert(workspaces).values({
      id: workspaceId,
      organizationId: 'org-t1',
      applicationId: 'app-t1',
      name: 'Telemetry WS',
      active: true,
    })
    await db.insert(workspaceBridges).values({
      id: bridgeId,
      workspaceId,
      name: 'Windows PC Tel',
      hostId: 'host-tel-1',
      credentialHash: sha256(token),
      lastSeenAt: new Date(nowMs).toISOString(),
    })
    await db.insert(workspaceDevices).values({
      id: 'dev-tel-1',
      workspaceId,
      bridgeId,
      serial,
      name: 'Redmi Note 13',
      state: 'device',
      lastSeenAt: new Date(nowMs).toISOString(),
    })
    await db.insert(accounts).values({
      id: 'acc-tel-1',
      platform: 'tiktok',
      username: 'sliceoflivou',
    })
    await assignAccountIdentityToDevice(db, workspaceId, {
      deviceId: 'dev-tel-1',
      identityUsername: 'sliceoflivou',
      slotNumber: 1,
    })

    const fakeAdb: AdbCommandRunner = async (args) => {
      if (args.includes('battery')) return { stdout: '  level: 19\n  scale: 100\n', stderr: '' }
      if (args.includes('df')) {
        return { stdout: '/dev/dm 5000000 3000000 2097152 60% /data\n', stderr: '' } // 2048 MB
      }
      if (args.includes('policy')) return { stdout: '  mShowingLockscreen=false\n', stderr: '' }
      return { stdout: '', stderr: '' }
    }

    const routedFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      return handleMobileUploadJobsRequest(new Request(url, init), { db, now: () => nowMs })
    }

    const scheduler = createMultiDeviceUploadScheduler({
      jobsClient: createMobileUploadJobsClient({
        origin: 'https://affiliate.livougroup.com',
        credential: token,
        fetch: routedFetch,
      }),
      mediaStager: {
        stageJobMediaToDevice: vi.fn(),
        cleanupJobMedia: vi.fn(),
      },
      listDevices: async () => [{ id: serial, name: 'Redmi Note 13', state: 'online' }],
      collectDeviceTelemetry: (serials) =>
        Promise.all(serials.map((s) => probeAndroidDeviceTelemetry(fakeAdb, s))),
      uploadDriver: vi.fn(),
    })

    await scheduler.runTick()
    await scheduler.waitForIdle()

    const slotsView = await listWorkspaceDeviceAccountSlots(db, workspaceId)
    expect(slotsView.deviceHealthByDevice?.['dev-tel-1']).toMatchObject({
      deviceId: 'dev-tel-1',
      batteryPercent: 19,
      freeStorageMb: 2048,
      screenLocked: false,
    })
    expect(slotsView.deviceHealthByDevice?.['dev-tel-1']?.telemetryUpdatedAt).toBe(
      new Date(nowMs).toISOString(),
    )
  })

  it('allows pairing in apps/device-connector/main.mjs when 3 Android phones are plugged in simultaneously without unplugging cables', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'multi-hp-pair-'))
    tempRoots.push(root)
    const source = await readFile(new URL('../apps/device-connector/main.mjs', import.meta.url), 'utf8')
    const origin = 'https://example.test'
    const bridgeId = 'm'.repeat(21)
    const token = `wbridge_${bridgeId}_${'n'.repeat(43)}`
    const adbExecutable = 'C:\\tools\\adb.exe'
    const phones = [
      { id: 'ANDROID-1', name: 'Samsung A55', state: 'online' },
      { id: 'ANDROID-2', name: 'Redmi Note 13', state: 'online' },
      { id: 'ANDROID-3', name: 'Poco X6', state: 'online' },
    ]
    const safeStorage = {
      isEncryptionAvailable: vi.fn(() => true),
      encryptString: (text: string) => Buffer.from(Buffer.from(text).map((b) => b ^ 127)),
      decryptString: (bytes: Buffer) => Buffer.from(bytes.map((b) => b ^ 127)).toString('utf8'),
    }
    const client = { pair: vi.fn(async () => ({ token })), heartbeat: vi.fn(async () => {}) }
    const mcp = { listDevices: vi.fn(async () => phones) }
    const reporter = {
      runOnce: vi.fn(async () => {
        await client.heartbeat()
        return { status: 'Terhubung', delay: 10000 }
      }),
    }
    // First dialog: pick index 1 (ANDROID-2 / Redmi Note 13); second dialog: confirm Hubungkan (response: 1).
    const showMessageBox = vi
      .fn<(opts: { title?: string; buttons?: string[] }) => Promise<{ response: number }>>()
      .mockResolvedValueOnce({ response: 1 })
      .mockResolvedValueOnce({ response: 1 })
    const dialog = {
      showOpenDialog: vi.fn(async () => ({ canceled: false, filePaths: ['pairing.json'] })),
      showMessageBox,
    }
    const boundedFile = vi.fn(async (filename: string) =>
      filename === 'pairing.json'
        ? Buffer.from(JSON.stringify({ origin, bridgeId, code: `wpair_${'c'.repeat(32)}` }))
        : Buffer.from([0x4d, 0x5a]),
    )
    const context = {
      path: path.win32,
      process: { execPath: 'C:\\app\\connector.exe', argv: ['connector.exe'] },
      createHash,
      root,
      safeStorage,
      createInventoryCredentialStore,
      z,
      fetch,
      customerStatus: false,
      linked: false,
      internalInventoryMode: true,
      adbExecutable,
      active: undefined,
      runner: undefined,
      stopping: false,
      operationBusy: false,
      nativeControlMode: true,
      nativeRunner: undefined,
      nativeMcp: undefined,
      nativeAbort: undefined,
      nativeTimer: undefined,
      nativeStatus: undefined,
      sessionAbort: new AbortController(),
      status: '',
      timer: undefined,
      mcp,
      inventoryPairingSchema: z.strictObject({
        origin: z.string().url(),
        bridgeId: z.string(),
        code: z.string(),
      }),
      dialog,
      boundedFile,
      validateOrigin: (value: string) => value,
      createWorkspaceInventoryClient: vi.fn(() => client),
      createWorkspaceInventoryReporter: vi.fn(() => reporter),
      connectMobileMcp: vi.fn(async () => {}),
      stop: vi.fn(async () => {}),
      setTimeout: vi.fn(),
      tick: vi.fn(),
      tray: { setToolTip: vi.fn(), setContextMenu: vi.fn() },
      Menu: { buildFromTemplate: vi.fn() },
      guarded: (fn: unknown) => fn,
      selectAdb: vi.fn(async () => true),
      startNativeControl: vi.fn(async () => {}),
      stopNativeControl: vi.fn(async () => {}),
      checkConnectorUpdateManual: vi.fn(async () => {}),
      diagnoseAdb: vi.fn(async () => {}),
      app: {
        getVersion: () => '0.1.2',
        quit: vi.fn(),
        isPackaged: true,
        getLoginItemSettings: vi.fn(() => ({ launchItems: [] })),
        setLoginItemSettings: vi.fn(),
      },
    }

    const inventoryFunctions = source.slice(
      source.indexOf('const loginOptions ='),
      source.indexOf('async function nativeDeviceInventory('),
    )
    const trayFunction = source.slice(
      source.indexOf('function updateTray()'),
      source.indexOf("app.on('window-all-closed'"),
    )
    const api = runInNewContext(
      `${inventoryFunctions}\n${trayFunction}\n({ reportInventory })`,
      context,
    ) as { reportInventory(): Promise<void> }

    await api.reportInventory()

    expect(showMessageBox).toHaveBeenCalledTimes(2)
    expect(showMessageBox.mock.calls[0]?.[0]?.title).toMatch(/Pilih HP utama/i)
    expect(showMessageBox.mock.calls[0]?.[0]?.buttons).toEqual([
      'Samsung A55 (ANDROID-1)',
      'Redmi Note 13 (ANDROID-2)',
      'Poco X6 (ANDROID-3)',
      'Batal',
    ])
    const saved = await createInventoryCredentialStore(root, safeStorage).load()
    expect(saved?.selectedSerial).toBe('ANDROID-2')
    expect(client.pair).toHaveBeenCalledOnce()
  })
})
