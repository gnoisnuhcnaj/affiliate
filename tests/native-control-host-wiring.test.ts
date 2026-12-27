import path from 'node:path'
import { lstat, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { runInNewContext } from 'node:vm'
import { afterEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { listOnlinePhysicalAdbSerials } from '@/connector/core/diagnostics'
import { NativeLinkError } from '@/connector/core/native-connector-client'
import { createInventoryCredentialStore } from '@/connector/core/inventory-credential-store'

const roots: string[] = []
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))) })
const origin = 'https://example.test'
const bridgeId = 'a'.repeat(21)
const token = `wbridge_${bridgeId}_${'b'.repeat(43)}`
const adbExecutable = 'C:\\tools\\adb.exe'
const selectedSerial = 'ANDROID-A'

/** Runs the real native-control host functions from main.mjs with Electron/MCP/network stubbed.
 * The status-only inventory functions are covered by inventory-host.test.ts and are not re-run here.
 */
async function host(options: {
  saved?: boolean
  startFailure?: Error
  approvedAdbHash?: string
  fingerprint?: string
  firstHeartbeatFailure?: Error
  autoUploadFailure?: Error
  tickFailure?: Error
  uploadingSerials?: string[]
} = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'native-control-host-'))
  roots.push(root)
  const source = await readFile(new URL('../apps/device-connector/main.mjs', import.meta.url), 'utf8')
  const safeStorage = {
    isEncryptionAvailable: vi.fn(() => true),
    encryptString: (text: string) => Buffer.from(Buffer.from(text).map(byte => byte ^ 127)),
    decryptString: (bytes: Buffer) => Buffer.from(bytes.map(byte => byte ^ 127)).toString('utf8'),
  }
  if (options.saved !== false) await createInventoryCredentialStore(root, safeStorage).save({ version: 1, origin, bridgeId, token, selectedSerial, adbExecutable, ...(options.approvedAdbHash ? { autoResumeAdbHash: options.approvedAdbHash } : {}) })
  const events: string[] = []
  const showMessageBox = vi.fn<(options: { title?: string; message?: string; buttons?: string[] }) => Promise<{ response: number }>>(async () => ({ response: 1 }))
  const dialog = { showOpenDialog: vi.fn(async () => ({ canceled: true, filePaths: [] })), showMessageBox }
  const boundedFile = vi.fn(async () => Buffer.from([0x4d, 0x5a]))
  const exec = vi.fn(async () => ({ stdout: 'device\n' }))
  const adbFingerprint = vi.fn(async () => options.fingerprint ?? 'f'.repeat(64))
  const native = {
    connect: vi.fn(async () => { events.push('connect') }),
    close: vi.fn(async () => { events.push('close') }),
    callTool: vi.fn(async () => ({ content: [{ type: 'text', text: JSON.stringify({ devices: [{ id: selectedSerial, platform: 'android', type: 'real', state: 'online' }] }) }] })),
  }
  const sharedNativeWrapper = {
    ...native,
    __shared: true,
  }
  const createSharedNativeMcp = vi.fn(() => {
    events.push('shared-wrap')
    return sharedNativeWrapper
  })
  const attachAutoUploadToSharedMcp = vi.fn(async () => {
    events.push('attach-auto-upload')
    if (options.autoUploadFailure) throw options.autoUploadFailure
  })
  const nativeRunner = {
    start: vi.fn(async () => { events.push('start'); if (options.startFailure) throw options.startFailure; return { workspaceId: 'workspace-a', bridgeId, generation: 1, sessionId: 'session-a', catalogDigest: 'a'.repeat(64), expiresAt: new Date(Date.now() + 24 * 60 * 60_000).toISOString() } }),
    runOnce: vi.fn(async () => { events.push('native-tick'); if (options.tickFailure) throw options.tickFailure; return { status: 'idle' as const, delay: 1000 } }),
  }
  const createNativeControlRunner = vi.fn((_input: Record<string, unknown>) => nativeRunner)
  const createNativeControlAuthorizer = vi.fn((input: unknown) => { events.push('authorizer'); return input })
  const createNativeHostLock = vi.fn(() => vi.fn())
  const createNativeControlClient = vi.fn(() => ({ registerCatalog: vi.fn() }))
  const readback = { connect: vi.fn(async () => { events.push('status-connect') }), close: vi.fn(async () => { events.push('status-close') }) }
  const reporter = { runOnce: vi.fn(async () => { events.push('status-report'); if (options.firstHeartbeatFailure) throw options.firstHeartbeatFailure; return { status: 'Terhubung', delay: 10000 } }) }
  const setTimeout = vi.fn()
  const NativeMobileMcp = vi.fn(function () { return native })
  const MobileMcpReadOnly = vi.fn(function () { return readback })
  const FileCommandStore = vi.fn(function () { return {} })
  const mobileMcpOptions = vi.fn(async (cwd?: string) => ({ nodeExecutable: 'node', serverScript: 'server', cwd: cwd ?? root }))
  const createWorkspaceInventoryReporter = vi.fn(() => reporter)
  const context = {
    path, process, z, root, safeStorage, dialog, boundedFile, exec, setTimeout, clearTimeout, AbortController, fetch,
    mkdir, lstat,
    nativeControlMode: true, active: undefined as unknown, stopping: false, nativeRunner: undefined as unknown, nativeMcp: undefined as unknown, runner: undefined as unknown, adbExecutable: undefined as unknown,
    status: '', nativeAbort: undefined, nativeStatus: undefined, nativeTimer: undefined,
    validateOrigin: (value: string) => value,
    createInventoryCredentialStore,
    listOnlinePhysicalAdbSerials,
    mobileMcpOptions,
    NativeMobileMcp,
    MobileMcpReadOnly,
    createSharedNativeMcp,
    attachAutoUploadToSharedMcp,
    createWorkspaceInventoryClient: vi.fn(() => ({})),
    createWorkspaceInventoryReporter,
    createNativeControlClient, createNativeControlRunner, createNativeControlAuthorizer, createNativeHostLock,
    FileCommandStore, adbFingerprint,
    connectorDiagnostic: (error: Error) => ({ message: error.message, retryable: false }),
    stop: vi.fn(async (_waitForActive?: boolean) => { events.push('stop') }),
    NativeLinkError, waitForPreviousCommand: vi.fn(async () => false),
    autoUploadScheduler: { activeSerials: () => options.uploadingSerials ?? [] },
    updateTray: vi.fn(),
    statusOf: () => context.status,
    events,
  }
  const verifyAdbSlice = source.slice(source.indexOf('async function verifySavedAdb('), source.indexOf('async function changeAutoResume('))
  const nativeSlice = source.slice(source.indexOf('async function nativeDeviceInventory('), source.indexOf('async function stopNativeControl('))
  const api = runInNewContext(`${verifyAdbSlice}\n${nativeSlice}\n({ startNativeControl })`, context) as { startNativeControl(): Promise<void> }
  /** Runs the timer that asks the website for work again. */
  const nextTick = async () => {
    const before = events.length
    const timer = setTimeout.mock.calls.filter(([, delay]) => delay === 5000).at(-1)
    if (!timer) throw new Error('No retry scheduled')
    ;(timer[0] as () => void)()
    await vi.waitFor(() => expect(events.length).toBeGreaterThan(before))
    await new Promise(resolve => setImmediate(resolve))
  }
  return { ...api, nextTick, context, root, safeStorage, dialog, boundedFile, exec, native, sharedNativeWrapper, createSharedNativeMcp, attachAutoUploadToSharedMcp, nativeRunner, mobileMcpOptions, createWorkspaceInventoryReporter, createNativeControlRunner, createNativeControlClient, createNativeControlAuthorizer, createNativeHostLock, readback, reporter, setTimeout, adbFingerprint, events }
}

it('reuses the saved status pairing, prepares agent-workspace, and starts native control + co-hosted auto upload with zero modal popups', async () => {
  const h = await host()
  await h.startNativeControl()
  expect(h.events.slice(0, 4)).toEqual(['connect', 'shared-wrap', 'authorizer', 'start'])
  expect(h.createNativeControlClient).toHaveBeenCalledWith({ endpoint: `${origin}/api/internal-native`, credential: token })
  const expectedWorkspace = path.join(h.root, 'agent-workspace')
  expect(h.mobileMcpOptions).toHaveBeenCalledWith(expectedWorkspace)
  expect(h.createNativeControlAuthorizer).toHaveBeenCalledWith(expect.objectContaining({
    listOnlineDevices: expect.any(Function),
    cwd: expectedWorkspace,
    platform: expect.stringMatching(/win32|posix/),
  }))
  expect(h.createNativeControlRunner).toHaveBeenCalledWith(expect.objectContaining({
    transport: h.sharedNativeWrapper,
  }))
  expect(h.createNativeControlRunner.mock.calls[0]?.[0]).not.toHaveProperty('selectedSerial')
  expect(h.createWorkspaceInventoryReporter).toHaveBeenCalledWith(expect.objectContaining({
    allDevices: true,
    token,
  }))
  expect(h.attachAutoUploadToSharedMcp).toHaveBeenCalledWith(
    h.sharedNativeWrapper,
    expect.objectContaining({ selectedSerial, token }),
    origin,
    expectedWorkspace,
    expect.any(AbortSignal),
  )
  expect(h.dialog.showMessageBox).not.toHaveBeenCalled()
  expect(h.events).toContain('status-connect')
  expect(h.events).toContain('status-report')
  expect(h.events).toContain('attach-auto-upload')
  expect(h.context.status).toContain('Kontrol Agent & Auto Upload aktif')
  expect(h.boundedFile).toHaveBeenCalled()
  expect(h.context.nativeRunner).toBe(h.nativeRunner)
})

it('keeps native control active when co-hosted auto-upload attachment hits a transient error', async () => {
  const h = await host({ autoUploadFailure: new Error('upload endpoint temporarily offline') })
  await h.startNativeControl()
  expect(h.events).toContain('start')
  expect(h.events).toContain('status-report')
  expect(h.events).toContain('attach-auto-upload')
  expect(h.context.nativeRunner).toBe(h.nativeRunner)
  expect(h.dialog.showMessageBox).not.toHaveBeenCalled()
})

it('refuses native control without an existing status pairing instead of creating a new one', async () => {
  const h = await host({ saved: false })
  await h.startNativeControl()
  expect(h.events).not.toContain('connect')
  expect(h.createNativeControlClient).not.toHaveBeenCalled()
  expect(h.dialog.showMessageBox).toHaveBeenCalledOnce()
  expect(h.dialog.showMessageBox.mock.calls[0][0].message).toMatch(/Hubungkan ke website/)
})

it('closes the native transport and never starts status heartbeat when registration fails', async () => {
  const h = await host({ startFailure: new Error('catalog changed') })
  await expect(h.startNativeControl()).rejects.toThrow('catalog changed')
  expect(h.events).toContain('close')
  expect(h.events).not.toContain('status-connect')
  expect(h.context.nativeMcp).toBeUndefined()
  expect(h.context.nativeRunner).toBeUndefined()
})

it('starts multi-device native control for any newly plugged physical Android without re-pairing and rejects when no physical Android is online', async () => {
  const pluggedDifferent = await host()
  pluggedDifferent.native.callTool.mockResolvedValueOnce({
    content: [{ type: 'text', text: JSON.stringify({ devices: [{ id: 'GALAXY-A30-NEW', platform: 'android', type: 'real', state: 'online' }] }) }],
  })
  await pluggedDifferent.startNativeControl()
  expect(pluggedDifferent.events).toContain('start')
  expect(pluggedDifferent.events).toContain('status-report')
  expect(pluggedDifferent.dialog.showMessageBox).not.toHaveBeenCalled()

  const noPhysical = await host()
  noPhysical.native.callTool.mockResolvedValueOnce({
    content: [{ type: 'text', text: JSON.stringify({ devices: [{ id: 'emulator-5554', platform: 'android', type: 'emulator', state: 'online' }] }) }],
  })
  await expect(noPhysical.startNativeControl()).rejects.toThrow(/tidak tersedia/)
  expect(noPhysical.dialog.showMessageBox).not.toHaveBeenCalled()
  expect(noPhysical.events).toContain('close')
})

it('does not start a second native session while one is active', async () => {
  const h = await host()
  await h.startNativeControl()
  h.context.nativeRunner = h.nativeRunner
  h.context.nativeMcp = h.native
  const before = h.dialog.showMessageBox.mock.calls.length
  await h.startNativeControl()
  expect(h.dialog.showMessageBox.mock.calls.length).toBe(before)
  expect(h.createNativeControlRunner).toHaveBeenCalledOnce()
})

it('rejects a changed ADB binary against the saved approval before any native execution', async () => {
  const approved = 'a'.repeat(64)
  const h = await host({ approvedAdbHash: approved, fingerprint: 'b'.repeat(64) })
  await expect(h.startNativeControl()).rejects.toThrow(/ADB berubah/)
  expect(h.adbFingerprint).toHaveBeenCalledWith(adbExecutable)
  expect(h.exec).not.toHaveBeenCalled()
  expect(h.events).not.toContain('connect')
  expect(h.dialog.showMessageBox).not.toHaveBeenCalled()
  expect(h.createNativeControlRunner).not.toHaveBeenCalled()
  expect(h.events).not.toContain('status-connect')
})

it('starts when the saved ADB approval still matches the current binary', async () => {
  const approved = 'a'.repeat(64)
  const h = await host({ approvedAdbHash: approved, fingerprint: approved })
  await h.startNativeControl()
  expect(h.adbFingerprint).toHaveBeenCalledWith(adbExecutable)
  expect(h.createNativeControlRunner).toHaveBeenCalledOnce()
  expect(h.events).toContain('start')
})

it('does not fingerprint an unapproved ADB, keeping the previous status-only behavior', async () => {
  const h = await host()
  await h.startNativeControl()
  expect(h.adbFingerprint).not.toHaveBeenCalled()
  expect(h.createNativeControlRunner).toHaveBeenCalledOnce()
})

it('awaits the first status heartbeat before reporting control started', async () => {
  const h = await host()
  await h.startNativeControl()
  expect(h.reporter.runOnce).toHaveBeenCalledOnce()
  expect(h.events.indexOf('status-report')).toBeLessThan(h.events.length)
  expect(h.setTimeout).toHaveBeenCalledOnce()
  expect(h.setTimeout).toHaveBeenCalledWith(expect.any(Function), 10000)
})

it('rolls back a start when the first status heartbeat fails and schedules no timer', async () => {
  const h = await host({ firstHeartbeatFailure: new Error('status unavailable') })
  await expect(h.startNativeControl()).rejects.toThrow('status unavailable')
  expect(h.setTimeout).not.toHaveBeenCalled()
  expect(h.context.nativeStatus).toBeUndefined()
  expect(h.context.nativeRunner).toBeUndefined()
  expect(h.events).toContain('status-close')
  expect(h.events).toContain('close')
  expect(h.context.nativeMcp).toBeUndefined()
})

it('keeps uploads alive while the website restarts and rebuilds the connection only when it stays away', async () => {
  const f = await host({ tickFailure: new NativeLinkError('HTTP 503') })
  await f.startNativeControl()
  await vi.waitFor(() => expect(f.context.statusOf()).toContain('Menunggu website'))
  for (let miss = 2; miss <= 6; miss++) await f.nextTick()
  expect(f.context.stop).not.toHaveBeenCalled()
  await f.nextTick()
  expect(f.context.stop).toHaveBeenCalledExactlyOnceWith(false)

  const busy = await host({ tickFailure: new NativeLinkError('HTTP 503'), uploadingSerials: [selectedSerial] })
  await busy.startNativeControl()
  await vi.waitFor(() => expect(busy.context.statusOf()).toContain('Menunggu website'))
  for (let miss = 2; miss <= 9; miss++) await busy.nextTick()
  expect(busy.context.stop).not.toHaveBeenCalled()
})

it('lets a running upload finish when an unconfirmed command forces a new connection', async () => {
  const f = await host({ tickFailure: new Error('outcome unknown'), uploadingSerials: [selectedSerial] })
  await f.startNativeControl()
  await vi.waitFor(() => expect(f.context.stop).toHaveBeenCalledExactlyOnceWith(true))
})

it('does not start while the command from before a crash may still run', async () => {
  const f = await host()
  f.context.waitForPreviousCommand.mockResolvedValueOnce(true)
  await f.startNativeControl()
  expect(f.native.connect).not.toHaveBeenCalled()
})

it('ships the same complete app to customers and to the office', async () => {
  const source = await readFile(new URL('../apps/device-connector/main.mjs', import.meta.url), 'utf8')
  expect(source).toContain("const nativeControlBuild = typeof NATIVE_CONTROL_BUILD !== 'undefined' && NATIVE_CONTROL_BUILD")
  expect(source).toContain('const nativeControlMode = !customerStatus && !stagingInventoryMode')
  expect(source).not.toContain('startWorkspaceLaunch')
  expect(source).not.toContain('startWorkspaceCatalog')
  const [customer, internal] = await Promise.all([
    readFile(new URL('../apps/device-connector/customer-builder.json', import.meta.url), 'utf8'),
    readFile(new URL('../apps/device-connector/internal-test-builder.json', import.meta.url), 'utf8'),
  ])
  expect(JSON.parse(customer).extraMetadata.main).toBe('dist-native-control/main.cjs')
  expect(JSON.parse(internal).extraMetadata.main).toBe('dist-native-control/main.cjs')
  const build = await readFile(new URL('../apps/device-connector/build.mjs', import.meta.url), 'utf8')
  expect(build).toContain("const customer = process.argv.includes('--customer')")
  expect(build).toContain("entryPoints: ['main.mjs'], outfile: `${output}/main.cjs`")
})
