import path from 'node:path'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { runInNewContext } from 'node:vm'
import { afterEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { createInventoryCredentialStore } from '@/connector/core/inventory-credential-store'

const roots: string[] = []
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))) })
const origin = 'https://example.test'
const bridgeId = 'a'.repeat(21)
const token = `wbridge_${bridgeId}_${'b'.repeat(43)}`
const adbExecutable = 'C:\\tools\\adb.exe'
const device = { id: 'ANDROID-A', name: 'Office Android', state: 'online' }

const loginState = (enabled: boolean) => ({ launchItems: [{ enabled, scope: 'user', name: 'AffiliateInventoryStatus', path: 'C:\\app\\connector.exe', args: [] as string[] }] })
async function host(internal = true) {
  const root = await mkdtemp(path.join(tmpdir(), 'inventory-host-'))
  roots.push(root)
  const source = await readFile(new URL('../apps/device-connector/main.mjs', import.meta.url), 'utf8')
  const safeStorage = {
    isEncryptionAvailable: vi.fn(() => true),
    encryptString: (text: string) => Buffer.from(Buffer.from(text).map(byte => byte ^ 127)),
    decryptString: (bytes: Buffer) => Buffer.from(bytes.map(byte => byte ^ 127)).toString('utf8'),
  }
  const client = { pair: vi.fn(async () => ({ token })), heartbeat: vi.fn(async () => {}) }
  const mcp = { listDevices: vi.fn(async () => [device]) }
  const reporter = { runOnce: vi.fn(async () => { await client.heartbeat(); return { status: 'Terhubung', delay: 10000 } }) }
  const dialog = { showOpenDialog: vi.fn(async () => ({ canceled: false, filePaths: ['pairing.json'] })), showMessageBox: vi.fn(async (_options: unknown) => ({ response: 1 })) }
  const boundedFile = vi.fn(async (filename: string) => filename === 'pairing.json'
    ? Buffer.from(JSON.stringify({ origin, bridgeId, code: `wpair_${'c'.repeat(32)}` }))
    : Buffer.from([0x4d, 0x5a]))
  const connect = vi.fn(async () => {})
  const stop = vi.fn(async () => {})
  const setTimeout = vi.fn()
  const createClient = vi.fn(() => client)
  const createReporter = vi.fn(() => reporter)
  const menu = vi.fn()
  const context = {
    path: path.win32, process: { execPath: 'C:\\app\\connector.exe', argv: ['connector.exe', '--resume-status'] }, createHash, root, safeStorage, createInventoryCredentialStore, z, fetch,
    customerStatus: false, internalInventoryMode: internal, inventoryMode: true, catalogMode: false, launchMode: false,
    adbExecutable, active: undefined, runner: undefined, stopping: false, operationBusy: false,
    sessionAbort: new AbortController(), status: '', timer: undefined, mcp,
    inventoryPairingSchema: z.strictObject({ origin: z.string().url(), bridgeId: z.string(), code: z.string() }),
    dialog, boundedFile, validateOrigin: (value: string) => value,
    createWorkspaceInventoryClient: createClient, createWorkspaceInventoryReporter: createReporter,
    connectMobileMcp: connect, stop, setTimeout, tick: vi.fn(),
    tray: { setToolTip: vi.fn(), setContextMenu: vi.fn() }, Menu: { buildFromTemplate: menu },
    guarded: (fn: unknown) => fn, selectAdb: vi.fn(), diagnoseAdb: vi.fn(), app: { getVersion: () => '0.1.1', quit: vi.fn(), isPackaged: true, getLoginItemSettings: vi.fn((_options: { path: string }) => loginState(false)), setLoginItemSettings: vi.fn() },
  }
  // Execute the real host functions with only their Electron/MCP/I/O dependencies replaced.
  const inventoryFunctions = source.slice(source.indexOf('const loginOptions ='), source.indexOf('async function startWorkspaceLaunch()'))
  const trayFunction = source.slice(source.indexOf('function updateTray()'), source.indexOf("app.on('window-all-closed'"))
  const api = runInNewContext(`${inventoryFunctions}\n${trayFunction}\n({ reportInventory, resumeInventory, changeAutoResume, diagnoseAutoResume, updateTray })`, context) as {
    diagnoseAutoResume(): Promise<void>; reportInventory(): Promise<void>; resumeInventory(automatic?: boolean): Promise<void>; changeAutoResume(enabled: boolean): Promise<void>; updateTray(): void
  }
  return { ...api, context, root, safeStorage, client, reporter, dialog, boundedFile, connect, stop, setTimeout, createClient, createReporter, menu }
}

it('rejects non-production pairing files in the customer build before connecting', async () => {
  const h = await host()
  h.context.customerStatus = true
  await expect(h.reportInventory()).rejects.toThrow(/website Affiliate/)
  expect(h.connect).not.toHaveBeenCalled()
  expect(h.client.pair).not.toHaveBeenCalled()
})

it('saves the internal binding after pairing and resumes only that device/token without pairing again', async () => {
  const first = await host()
  await first.reportInventory()
  const saved = await createInventoryCredentialStore(first.root, first.safeStorage).load()
  expect(saved).toEqual({ version: 1, origin, bridgeId, token, selectedSerial: device.id, adbExecutable })
  expect(first.client.heartbeat).toHaveBeenCalledOnce()
  expect(first.setTimeout).toHaveBeenCalledWith(expect.any(Function), 10000)
  const restarted = await host()
  restarted.context.root = first.root
  await restarted.resumeInventory()
  expect(restarted.client.pair).not.toHaveBeenCalled()
  expect(restarted.createClient).toHaveBeenCalledWith(origin, bridgeId, expect.any(Function), 'internal')
  expect(restarted.createReporter).toHaveBeenCalledWith({ selectedSerial: device.id, token, client: restarted.client, mcp: restarted.context.mcp })
  expect(restarted.reporter.runOnce).toHaveBeenCalledOnce()
  expect(restarted.setTimeout).toHaveBeenCalledOnce()
})
it('preserves a successful pairing for explicit resume if its first heartbeat fails', async () => {
  const h = await host()
  h.client.heartbeat.mockRejectedValueOnce(new Error('unavailable'))
  await expect(h.reportInventory()).rejects.toThrow('unavailable')
  expect(await createInventoryCredentialStore(h.root, h.safeStorage).load()).toEqual(expect.objectContaining({ token, selectedSerial: device.id }))
  expect(h.stop).toHaveBeenCalledOnce()
  expect(h.context.runner).toBeUndefined()
  expect(h.setTimeout).not.toHaveBeenCalled()
})
it('does not start a report if the paired credential cannot be encrypted', async () => {
  const h = await host()
  h.safeStorage.encryptString = () => { throw new Error('encryption failed') }
  await expect(h.reportInventory()).rejects.toThrow('encryption failed')
  expect(h.client.pair).toHaveBeenCalledOnce()
  expect(h.client.heartbeat).not.toHaveBeenCalled()
  expect(h.context.runner).toBeUndefined()
  expect(h.stop).toHaveBeenCalledOnce()
  expect(h.setTimeout).not.toHaveBeenCalled()
})
it('does not pair or save anything when the operator cancels pairing', async () => {
  const h = await host()
  h.dialog.showMessageBox.mockResolvedValueOnce({ response: 0 })
  await h.reportInventory()
  expect(h.client.pair).not.toHaveBeenCalled()
  expect(await createInventoryCredentialStore(h.root, h.safeStorage).load()).toBeNull()
  expect(h.stop).toHaveBeenCalledOnce()
})
it('rejects unavailable encryption before consuming the internal pairing code', async () => {
  const h = await host()
  h.safeStorage.isEncryptionAvailable.mockReturnValue(false)
  await expect(h.reportInventory()).rejects.toThrow(/DPAPI|encryption/)
  expect(h.client.pair).not.toHaveBeenCalled()
  expect(h.connect).not.toHaveBeenCalled()
})
it('keeps staging pairing ephemeral and never offers internal resume there', async () => {
  const h = await host(false)
  await h.reportInventory()
  expect(await createInventoryCredentialStore(h.root, h.safeStorage).load()).toBeNull()
  h.updateTray()
  expect(h.menu.mock.calls[0][0]).not.toContainEqual(expect.objectContaining({ label: 'Lanjutkan koneksi tersimpan' }))
})
it('offers an explicit operator-triggered resume action in the internal tray', async () => {
  const h = await host()
  h.updateTray()
  expect(h.menu.mock.calls[0][0]).toContainEqual(expect.objectContaining({ label: 'Lanjutkan koneksi tersimpan', enabled: true, click: h.resumeInventory }))
})
it('requires both the Windows login setting and opt-in bound to the saved device before silent resume', async () => {
  const h = await host()
  await h.reportInventory()
  const restarted = await host()
  restarted.context.root = h.root
  restarted.context.app.getLoginItemSettings.mockReturnValue(loginState(true))
  await restarted.resumeInventory(true)
  expect(restarted.connect).not.toHaveBeenCalled()
  await h.changeAutoResume(true)
  expect(h.context.app.setLoginItemSettings).toHaveBeenLastCalledWith(expect.objectContaining({ args: ['--internal-inventory', '--resume-status'], openAtLogin: true }))
  restarted.context.app.getLoginItemSettings.mockReturnValue(loginState(false))
  await restarted.resumeInventory(true)
  expect(restarted.connect).not.toHaveBeenCalled()
  restarted.context.app.getLoginItemSettings.mockReturnValue(loginState(true))
  restarted.boundedFile.mockResolvedValueOnce(Buffer.from('changed'))
  await expect(restarted.resumeInventory(true)).rejects.toThrow(/ADB berubah/)
  expect(restarted.connect).not.toHaveBeenCalled()
  await restarted.resumeInventory(true)
  expect(restarted.createReporter).toHaveBeenCalledWith(expect.objectContaining({ selectedSerial: device.id, token }))
  expect(restarted.dialog.showMessageBox).not.toHaveBeenCalled()
  expect(restarted.client.pair).not.toHaveBeenCalled()
  await h.changeAutoResume(false)
  expect((await createInventoryCredentialStore(h.root, h.safeStorage).load())?.autoResumeAdbHash).toBeUndefined()
})
it('quotes the lookup executable path so Electron can match installed names containing spaces', async () => {
  const h = await host()
  h.context.process.execPath = 'C:\\app\\Affiliate Phone Connector.exe'
  h.context.app.getLoginItemSettings.mockImplementation(options => ({ launchItems: options.path === '"C:\\app\\Affiliate Phone Connector.exe"' ? [{ ...loginState(true).launchItems[0], path: h.context.process.execPath }] : [] }))
  await h.reportInventory()
  await h.changeAutoResume(true)
  h.context.runner = undefined
  await h.resumeInventory(true)
  expect(h.context.app.setLoginItemSettings).toHaveBeenCalledWith(expect.objectContaining({ path: '"C:\\app\\Affiliate Phone Connector.exe"', openAtLogin: true }))
  expect(h.context.app.getLoginItemSettings).toHaveBeenCalledWith(expect.objectContaining({ path: '"C:\\app\\Affiliate Phone Connector.exe"' }))
  expect(h.connect).toHaveBeenCalledTimes(2)
})
it('explains blocked startup and reports only coarse diagnostic values without credential or device identifiers', async () => {
  const h = await host()
  await h.reportInventory()
  h.context.runner = undefined
  await h.resumeInventory(true)
  expect(h.context.status).toContain('pengaturan startup belum cocok')
  await h.diagnoseAutoResume()
  const payload = h.dialog.showMessageBox.mock.calls.at(-1)?.[0] as unknown as { message: string }
  expect(payload.message).toContain('Persetujuan otomatis tersimpan: tidak ada')
  for (const secret of [token, bridgeId, device.id, origin, adbExecutable]) expect(payload.message).not.toContain(secret)
})
it('does not accept another login entry, another executable, machine scope or disabled startup', async () => {
  const h = await host()
  await h.reportInventory()
  await h.changeAutoResume(true)
  h.context.runner = undefined
  const valid = loginState(true).launchItems[0]
  for (const patch of [{name:'OtherApp'}, {path:'C:\\other\\connector.exe'}, {scope:'machine'}, {enabled:false}]) {
    h.context.app.getLoginItemSettings.mockReturnValue({launchItems:[{...valid,...patch}]})
    await h.resumeInventory(true)
  }
  expect(h.connect).toHaveBeenCalledTimes(1)
})
it('refuses resume when the saved ADB is missing or no longer a Windows executable', async () => {
  const h = await host()
  await createInventoryCredentialStore(h.root, h.safeStorage).save({ version: 1, origin, bridgeId, token, selectedSerial: device.id, adbExecutable })
  h.boundedFile.mockRejectedValueOnce(new Error('missing ADB'))
  await expect(h.resumeInventory()).rejects.toThrow('missing ADB')
  h.boundedFile.mockResolvedValueOnce(Buffer.from('not a PE'))
  await expect(h.resumeInventory()).rejects.toThrow('ADB tersimpan tidak valid')
  expect(h.connect).not.toHaveBeenCalled()
  expect(h.createClient).not.toHaveBeenCalled()
  expect(h.setTimeout).not.toHaveBeenCalled()
})
it('does not start reporting when resume is cancelled or the saved token is rejected', async () => {
  const h = await host()
  await createInventoryCredentialStore(h.root, h.safeStorage).save({ version: 1, origin, bridgeId, token, selectedSerial: device.id, adbExecutable })
  h.dialog.showMessageBox.mockResolvedValueOnce({ response: 0 })
  await h.resumeInventory()
  expect(h.connect).not.toHaveBeenCalled()
  h.reporter.runOnce.mockRejectedValueOnce(new Error('revoked'))
  await expect(h.resumeInventory()).rejects.toThrow('revoked')
  expect(h.stop).toHaveBeenCalledOnce()
  expect(h.setTimeout).not.toHaveBeenCalled()
  expect(h.context.runner).toBeUndefined()
})
