import { mkdtemp, realpath, rm, readFile, access, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import { afterEach, expect, it, vi } from 'vitest'
import { nativeCatalogDigest, nativeValueDigest, type NativeMobileClaim, type NativeMobileSession } from '@/connector/protocol/native-mobile-session'
import { createNativeControlAuthorizer, createNativeControlRunner, createNativeHostLock, filterAvailableDevicesResult, isNativeHostLocked } from '@/connector/core/native-control-host'
import type { CommandReceipt } from '@/connector/core/command-store'

const roots: string[] = []
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))) })
async function tempRoot() {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'native-control-')))
  roots.push(root)
  return root
}

const tools: Tool[] = [
  { name: 'mobile_type_keys', inputSchema: { type: 'object' as const, properties: { device: { type: 'string' }, text: { type: 'string' } }, required: ['device', 'text'] } },
  { name: 'mobile_list_available_devices', inputSchema: { type: 'object' as const, properties: {} } },
]
const DAY_MS = 24 * 60 * 60_000
const makeSession = (expiresAt = new Date(Date.now() + DAY_MS).toISOString(), sessionId = 'session-a'): NativeMobileSession => ({
  workspaceId: 'workspace-a', bridgeId: 'bridge-a', generation: 1, sessionId, catalogDigest: nativeCatalogDigest(tools), expiresAt,
})
const session = makeSession()
const command = { name: 'mobile_type_keys', arguments: { device: 'ANDROID-A', text: 'halo' } }
const claim: NativeMobileClaim = { session, jobId: 'job-a', claimToken: 'a'.repeat(43), expiresAt: session.expiresAt, digest: nativeValueDigest(command), command }
const cwd = path.resolve('tests')

function authorizer(overrides: Partial<{ selectedSerial: string; cwd: string; verifyDevice: (serial: string, signal: AbortSignal) => Promise<void> }> = {}) {
  const verifyDevice = vi.fn<(serial: string, signal: AbortSignal) => Promise<void>>(async () => {})
  return {
    verifyDevice,
    authorize: createNativeControlAuthorizer({
      selectedSerial: overrides.selectedSerial ?? 'ANDROID-A',
      cwd: overrides.cwd ?? cwd,
      platform: process.platform === 'win32' ? 'win32' : 'posix',
      verifyDevice: overrides.verifyDevice ?? verifyDevice,
    }),
  }
}

it('authorizes full catalog on the selected physical device and workspace files while denying traversal, other devices and extensions', async () => {
  const workspace = await tempRoot()
  await writeFile(path.join(workspace, 'app.apk'), 'synthetic-apk')
  const { authorize, verifyDevice } = authorizer({ cwd: workspace })
  for (const [name, args] of [
    ['mobile_type_keys', { device: 'ANDROID-A', text: 'halo' }],
    ['mobile_list_available_devices', {}],
    ['mobile_save_screenshot', { device: 'ANDROID-A', saveTo: 'screen.png' }],
    ['mobile_install_app', { device: 'ANDROID-A', path: 'app.apk' }],
    ['mobile_login_to_cloud_provider', {}],
    ['mobile_allocate_remote_device', { platform: 'android' }],
    ['mobile_start_screen_recording', { device: 'ANDROID-A' }],
  ] as const) {
    await expect(authorize({ ...claim, command: { name, arguments: args }, digest: nativeValueDigest({ name, arguments: args }) }, new AbortController().signal)).resolves.toBeUndefined()
  }
  expect(verifyDevice).toHaveBeenCalledWith('ANDROID-A', expect.any(AbortSignal))

  for (const [name, args] of [
    ['mobile_type_keys', { device: 'ANDROID-B', text: 'halo' }],
    ['mobile_start_screen_recording', { device: 'ANDROID-B' }],
    ['mobile_save_screenshot', { device: 'ANDROID-A', saveTo: '../escape.png' }],
    ['mobile_install_app', { device: 'ANDROID-A', path: '../outside.apk' }],
    ['mobile_native_future_tool', { device: 'ANDROID-A' }],
  ] as const) {
    await expect(authorize({ ...claim, command: { name, arguments: args }, digest: nativeValueDigest({ name, arguments: args }) }, new AbortController().signal)).rejects.toThrow()
  }
})

it('denies another device, an absent device and a missing ADB check without rewriting the claim', async () => {
  const { authorize, verifyDevice } = authorizer()
  const other = { name: 'mobile_type_keys', arguments: { device: 'ANDROID-B', text: 'halo' } }
  await expect(authorize({ ...claim, command: other, digest: nativeValueDigest(other) }, new AbortController().signal)).rejects.toThrow(/device/)
  expect(verifyDevice).not.toHaveBeenCalled()
  verifyDevice.mockRejectedValueOnce(new Error('Android fisik yang dipasangkan tidak tersedia'))
  await expect(authorize(claim, new AbortController().signal)).rejects.toThrow(/tidak tersedia/)
  const changed = structuredClone(claim)
  changed.command.arguments.text = 'changed'
  await expect(authorize(changed, new AbortController().signal)).rejects.toThrow(/digest/)
  expect(changed.command.arguments.text).toBe('changed')
})

it('aborts before any resource verification when the claim signal is cancelled', async () => {
  const { authorize, verifyDevice } = authorizer()
  const controller = new AbortController()
  controller.abort()
  await expect(authorize(claim, controller.signal)).rejects.toThrow()
  expect(verifyDevice).not.toHaveBeenCalled()
})

it('authorizes any currently connected physical device via listOnlineDevices while denying unplugged devices, empty inventory, traversal, and extensions', async () => {
  const workspace = await tempRoot()
  const verifyDevice = vi.fn<(serial: string, signal: AbortSignal) => Promise<void>>(async () => {})
  const listOnlineDevices = vi.fn<(signal: AbortSignal) => Promise<readonly string[]>>(async () => ['S22-OFFICE', 'GALAXY-A30'])
  const authorize = createNativeControlAuthorizer({
    listOnlineDevices,
    cwd: workspace,
    platform: process.platform === 'win32' ? 'win32' : 'posix',
    verifyDevice,
  })

  for (const [name, args] of [
    ['mobile_type_keys', { device: 'S22-OFFICE', text: 'halo' }],
    ['mobile_type_keys', { device: 'GALAXY-A30', text: 'kalibrasi' }],
    ['mobile_list_available_devices', {}],
    ['mobile_start_screen_recording', { device: 'GALAXY-A30' }],
    ['mobile_save_screenshot', { device: 'GALAXY-A30', saveTo: 'screen.png' }],
  ] as const) {
    await expect(
      authorize({ ...claim, command: { name, arguments: args }, digest: nativeValueDigest({ name, arguments: args }) }, new AbortController().signal),
    ).resolves.toBeUndefined()
  }
  expect(verifyDevice).toHaveBeenCalledWith('S22-OFFICE', expect.any(AbortSignal))
  expect(verifyDevice).toHaveBeenCalledWith('GALAXY-A30', expect.any(AbortSignal))

  // Unplugged device, traversal, and unknown extension must fail closed.
  for (const [name, args] of [
    ['mobile_type_keys', { device: 'UNPLUGGED-99', text: 'nope' }],
    ['mobile_save_screenshot', { device: 'GALAXY-A30', saveTo: '../escape.png' }],
    ['mobile_native_future_tool', { device: 'GALAXY-A30' }],
  ] as const) {
    await expect(
      authorize({ ...claim, command: { name, arguments: args }, digest: nativeValueDigest({ name, arguments: args }) }, new AbortController().signal),
    ).rejects.toThrow()
  }

  // Empty live physical inventory fails closed even for host inventory calls.
  listOnlineDevices.mockResolvedValueOnce([])
  await expect(
    authorize(
      { ...claim, command: { name: 'mobile_list_available_devices', arguments: {} }, digest: nativeValueDigest({ name: 'mobile_list_available_devices', arguments: {} }) },
      new AbortController().signal,
    ),
  ).rejects.toThrow(/tidak tersedia/)

  // filterAvailableDevicesResult also accepts an array of OAuth-delegated serials.
  const filtered = filterAvailableDevicesResult(
    {
      content: [{
        type: 'text',
        text: JSON.stringify({
          devices: [
            { id: 'S22-OFFICE', name: 'S22', state: 'online' },
            { id: 'GALAXY-A30', name: 'A30', state: 'online' },
            { id: 'OTHER-PHONE', name: 'Other', state: 'online' },
          ],
        }),
      }],
    },
    ['GALAXY-A30'],
  )
  const first = filtered.content[0]
  if (!first || first.type !== 'text') throw new Error('Expected text item')
  expect(JSON.parse(first.text)).toEqual({
    devices: [{ id: 'GALAXY-A30', name: 'A30', state: 'online' }],
  })
})

it('refuses a second host lock, and frees a leftover one only when its command must have ended', async () => {
  const root = await tempRoot()
  const lock = createNativeHostLock(root)
  const release = await lock()
  await expect(lock()).rejects.toThrow(/reconcile/)
  await expect(access(path.join(root, 'native-host.lock'))).resolves.toBeUndefined()
  await release()
  expect(await isNativeHostLocked(root)).toBe(false)
  // The process died in the middle of a command.
  await lock()
  await expect(lock()).rejects.toThrow(/reconcile/)
  expect(await isNativeHostLocked(root, Date.now() + 120_000)).toBe(true)
  await expect(lock()).rejects.toThrow(/reconcile/)
  expect(await isNativeHostLocked(root, Date.now() + 160_000)).toBe(false)
  await (await lock())()
  // A clock that was set back must not hold it either.
  await lock()
  expect(await isNativeHostLocked(root, Date.now() - 60 * 60_000)).toBe(false)
})

it('releases the host lock only after a normally completed execution', async () => {
  const root = await tempRoot()
  const lock = createNativeHostLock(root)
  const release = await lock()
  await release()
  await expect(access(path.join(root, 'native-host.lock'))).rejects.toThrow()
  expect(JSON.parse(await readFile(path.join(root, 'native-host.lock'), 'utf8').catch(() => '{}'))).toEqual({})
})

function runnerFixture(options: {
  ack?: boolean
  pollDelayMs?: number
  selectedSerial?: string
  claim?: NativeMobileClaim
  session?: NativeMobileSession
  callResult?: CallToolResult
  now?: () => number
} = {}) {
  let receipt: CommandReceipt | null = null
  const events: string[] = []
  const release = vi.fn(async () => {})
  const lock = vi.fn(async () => release)
  const activeSession = options.session ?? session
  const activeClaim = options.claim ?? claim
  const result: CallToolResult = options.callResult ?? { content: [{ type: 'text', text: 'native result' }], structuredContent: { unchanged: true } }
  const client = {
    registerCatalog: vi.fn(async () => { events.push('catalog'); return activeSession }),
    poll: vi.fn(async () => { events.push('poll'); return options.ack === false ? null : activeClaim }),
    checkpoint: vi.fn(async () => { events.push('checkpoint'); return { ok: true as const } }),
    complete: vi.fn(async (_proof: unknown, completed: CallToolResult) => { events.push('complete'); return { ok: true as const, completed } }),
  }
  const transport = {
    listTools: vi.fn(async (authorize: () => Promise<void>) => { await authorize(); return tools }),
    callTool: vi.fn(async (_name: string, _args: Record<string, unknown>, authorize: () => Promise<void>) => { await authorize(); events.push('dispatch'); return result }),
  }
  const runner = createNativeControlRunner({
    client: client as never, transport, lock,
    store: { read: async () => receipt, save: async (_id: string, value: CommandReceipt) => { receipt = value; events.push(`receipt:${value.status}`) } },
    authorizeResources: vi.fn(async () => { events.push('resources') }),
    ...(options.selectedSerial ? { selectedSerial: options.selectedSerial } : {}),
    ...(options.pollDelayMs !== undefined ? { pollDelayMs: options.pollDelayMs } : {}),
    ...(options.now ? { now: options.now } : {}),
  })
  return { runner, client, transport, lock, release, events, receipt: () => receipt, result }
}

it('registers exactly one authenticated session and acknowledges one claim without replay', async () => {
  const f = runnerFixture({ pollDelayMs: 2500 })
  const signal = new AbortController().signal
  await expect(f.runner.runOnce(signal)).rejects.toThrow(/not registered/)
  await expect(f.runner.start(signal)).resolves.toEqual(session)
  await expect(f.runner.start(signal)).rejects.toThrow(/already registered/)
  await expect(f.runner.runOnce(signal)).resolves.toEqual({ status: 'acknowledged', delay: 0 })
  expect(f.events).toEqual(['catalog', 'poll', 'receipt:started', 'resources', 'checkpoint', 'dispatch', 'complete', 'receipt:acknowledged'])
  expect(f.release).toHaveBeenCalledOnce()
  await expect(f.runner.runOnce(signal)).rejects.toThrow(/replay/)
  expect(f.transport.callTool).toHaveBeenCalledOnce()
})

it('uses 1000ms default idle poll delay and refuses concurrent native runs', async () => {
  const f = runnerFixture({ ack: false })
  const signal = new AbortController().signal
  await f.runner.start(signal)
  await expect(f.runner.runOnce(signal)).resolves.toEqual({ status: 'idle', delay: 1_000 })
  expect(f.lock).not.toHaveBeenCalled()
  f.client.poll.mockImplementationOnce(async () => { await f.runner.runOnce(signal); return null })
  await expect(f.runner.runOnce(signal)).rejects.toThrow(/busy/)
})

it('filters mobile_list_available_devices results strictly to selectedSerial', async () => {
  const listCmd = { name: 'mobile_list_available_devices', arguments: {} }
  const listClaim: NativeMobileClaim = { ...claim, jobId: 'job-list', command: listCmd, digest: nativeValueDigest(listCmd) }
  const f = runnerFixture({
    selectedSerial: 'ANDROID-A',
    claim: listClaim,
    callResult: {
      content: [{
        type: 'text',
        text: JSON.stringify({
          devices: [
            { id: 'ANDROID-A', name: 'Selected Phone', platform: 'android', type: 'real', state: 'online' },
            { id: 'ANDROID-B', name: 'Other Plugged Phone', platform: 'android', type: 'real', state: 'online' },
          ],
        }),
      }],
    },
  })
  const signal = new AbortController().signal
  await f.runner.start(signal)
  await expect(f.runner.runOnce(signal)).resolves.toEqual({ status: 'acknowledged', delay: 0 })
  const completedResult = f.client.complete.mock.calls[0]?.[1]
  expect(completedResult).toBeDefined()
  const textItem = completedResult?.content[0]
  if (!textItem || textItem.type !== 'text') throw new Error('Expected text content')
  expect(JSON.parse(textItem.text)).toEqual({
    devices: [{ id: 'ANDROID-A', name: 'Selected Phone', platform: 'android', type: 'real', state: 'online' }],
  })
})

it('automatically renews the authenticated session when fewer than 60s remain and fails closed if the catalog changed', async () => {
  let now = Date.parse('2026-12-04T12:00:00Z')
  const initialSession = makeSession(new Date(now + 120_000).toISOString(), 'session-initial')
  const renewedSession = makeSession(new Date(now + DAY_MS).toISOString(), 'session-renewed')
  const f = runnerFixture({ ack: false, session: initialSession, now: () => now })
  const signal = new AbortController().signal
  await f.runner.start(signal)
  expect(f.client.registerCatalog).toHaveBeenCalledTimes(1)

  // Still 120s left -> no renewal.
  await f.runner.runOnce(signal)
  expect(f.client.registerCatalog).toHaveBeenCalledTimes(1)

  // Advance so only 30s remain (< 60_000ms buffer) -> seamless renewal with unchanged catalog.
  now += 90_000
  f.client.registerCatalog.mockResolvedValueOnce(renewedSession)
  await f.runner.runOnce(signal)
  expect(f.client.registerCatalog).toHaveBeenCalledTimes(2)
  expect(f.client.poll).toHaveBeenLastCalledWith(renewedSession, signal)

  // Advance near renewed expiry and tamper catalog -> must fail closed without re-registering.
  now = Date.parse(renewedSession.expiresAt) - 10_000
  f.transport.listTools.mockResolvedValueOnce([...tools, { name: 'mobile_extra_tool', inputSchema: { type: 'object' as const, properties: {} } }])
  await expect(f.runner.runOnce(signal)).rejects.toThrow(/catalog changed/)
  expect(f.client.registerCatalog).toHaveBeenCalledTimes(2)
})

it('preserves the receipt and host lock when the native result is uncertain', async () => {
  const f = runnerFixture()
  const signal = new AbortController().signal
  await f.runner.start(signal)
  f.client.complete.mockRejectedValueOnce(new Error('ACK unavailable'))
  await expect(f.runner.runOnce(signal)).rejects.toThrow(/ACK unavailable/)
  expect(f.receipt()).toMatchObject({ status: 'started' })
  expect(f.release).not.toHaveBeenCalled()
  await expect(f.runner.runOnce(signal)).rejects.toThrow(/replay/)
  expect(f.transport.callTool).toHaveBeenCalledOnce()
})

it('does not dispatch when the claim is aborted after the resource check', async () => {
  const f = runnerFixture()
  const signal = new AbortController().signal
  await f.runner.start(signal)
  f.client.checkpoint.mockImplementationOnce(async () => { throw new Error('Aborted') })
  await expect(f.runner.runOnce(signal)).rejects.toThrow(/Aborted/)
  expect(f.events).not.toContain('dispatch')
  expect(f.client.complete).not.toHaveBeenCalled()
  expect(f.receipt()).toMatchObject({ status: 'started' })
  expect(f.release).toHaveBeenCalledOnce()
})
