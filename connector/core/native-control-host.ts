import path from 'node:path'
import { lstat, mkdir, open, unlink } from 'node:fs/promises'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import type { NativeMobileMcp } from './mobile-mcp-native'
import type { CommandStore } from './command-store'
import type { NativeConnectorClient } from './native-connector-client'
import { runNativeConnectorOnce } from './native-connector-runner'
import { createNativeFileVerifier } from './native-file-verifier'
import { enforceNativeResources, type NativeResourceOwnership, type VerifyNativeFile } from './native-resource-policy'
import { nativeCatalogDigest, nativeValueDigest, type NativeMobileClaim, type NativeMobileSession } from '../protocol/native-mobile-session'
import { nativeCommandResources, nativeFileIdentity } from '../protocol/native-resources'

const SESSION_RENEWAL_BUFFER_MS = 60_000

function createCrossPlatformFileVerifier(cwd: string, platform: 'win32' | 'posix'): VerifyNativeFile {
  const api = platform === 'win32' ? path.win32 : path.posix
  const rootIdentity = nativeFileIdentity(cwd, cwd, platform)
  if (api.parse(rootIdentity).root === rootIdentity) throw new Error('Unsafe native file root')
  return async (file, identity) => {
    const resolved = nativeFileIdentity(file.path, cwd, platform)
    if (resolved !== identity) throw new Error('Native file identity changed')
    const relative = api.relative(rootIdentity, resolved)
    if (!relative || api.isAbsolute(relative) || relative === '..' || relative.startsWith(`..${api.sep}`)) {
      throw new Error('Native file is outside private host roots')
    }
  }
}

export function filterAvailableDevicesResult(result: CallToolResult, allowedSerials: string | readonly string[]): CallToolResult {
  if (result.isError || !Array.isArray(result.content)) return result
  const allowed = new Set(typeof allowedSerials === 'string' ? [allowedSerials] : allowedSerials)
  let changed = false
  const content = result.content.map(item => {
    if (item.type !== 'text') return item
    let parsed: unknown
    try { parsed = JSON.parse(item.text) } catch { return item }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return item
    const record = parsed as Record<string, unknown>
    if (!Array.isArray(record.devices)) return item
    const filtered = record.devices.filter(
      (entry): entry is Record<string, unknown> => {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false
        const id = (entry as { id?: unknown }).id
        return typeof id === 'string' && allowed.has(id)
      },
    )
    changed = true
    return { ...item, text: JSON.stringify({ ...record, devices: filtered }) }
  })
  return changed ? { ...result, content } : result
}

type NativeControlAuthorizerOptions = (
  | { selectedSerial: string; listOnlineDevices?: undefined }
  | { selectedSerial?: undefined; listOnlineDevices(signal: AbortSignal): Promise<readonly string[]> }
) & {
  cwd: string
  platform: 'win32' | 'posix'
  /** Fresh ADB/MCP presence check for each exact target serial; must throw when absent. */
  verifyDevice(serial: string, signal: AbortSignal): Promise<void>
  verifyFile?: VerifyNativeFile
  now?: () => number
}

/** Host-local policy for native control. Either a single selected physical Android or all
 * currently connected physical Androids reported by trusted local ADB (`listOnlineDevices`) are
 * allowed local device resources (server-side OAuth still enforces exact per-device delegation);
 * files are confined strictly inside the private workspace root (`options.cwd`), host inventory,
 * cloud, and recording for allowed devices are enabled, while unreviewed extensions remain
 * explicitly denied. Ownership is rebuilt for every claim from trusted host state and never read
 * from tool arguments.
 */
export function createNativeControlAuthorizer(
  options: NativeControlAuthorizerOptions,
): (claim: NativeMobileClaim, signal: AbortSignal) => Promise<void> {
  if (options.selectedSerial !== undefined && !/^[A-Za-z0-9_.:-]{1,128}$/.test(options.selectedSerial)) {
    throw new Error('Invalid native control device')
  }
  if (options.selectedSerial === undefined && typeof options.listOnlineDevices !== 'function') {
    throw new Error('Invalid native control device')
  }
  const runtimePlatform = process.platform === 'win32' ? 'win32' : 'posix'
  const pathApi = options.platform === 'win32' ? path.win32 : path.posix
  if (!pathApi.isAbsolute(options.cwd)) throw new Error('Absolute native control directory required')
  const verifyFile: VerifyNativeFile = options.verifyFile ?? (
    options.platform === runtimePlatform
      ? createNativeFileVerifier({ cwd: options.cwd, privateRoots: [options.cwd] })
      : createCrossPlatformFileVerifier(options.cwd, options.platform)
  )
  const now = options.now ?? Date.now
  return async (claim, signal) => {
    signal.throwIfAborted()
    const selected = structuredClone(claim)
    let allowedDevices: string[]
    if (options.selectedSerial !== undefined) {
      allowedDevices = [options.selectedSerial]
    } else {
      const discovered = await options.listOnlineDevices(signal)
      signal.throwIfAborted()
      allowedDevices = [...new Set(discovered)].filter(
        serial => /^[A-Za-z0-9_.:-]{1,128}$/.test(serial) && !serial.startsWith('-'),
      )
      if (allowedDevices.length === 0) throw new Error('Android fisik yang terhubung tidak tersedia')
    }
    const ownership: NativeResourceOwnership = {
      ...selected.session,
      devices: allowedDevices,
      hostInventory: true,
      cloudAccount: true,
      cloudAllocation: true,
      cloudDevices: [],
      recordingDevices: allowedDevices,
      extensions: [],
      files: [],
      allowWorkspaceFiles: true,
      cwd: options.cwd,
      platform: options.platform,
    }
    await enforceNativeResources(selected.session, selected.command, ownership, verifyFile, now())
    signal.throwIfAborted()
    if (options.selectedSerial !== undefined) {
      await options.verifyDevice(options.selectedSerial, signal)
    } else {
      const targetSerials = new Set<string>()
      for (const resource of nativeCommandResources(selected.command.name, structuredClone(selected.command.arguments))) {
        if (resource.kind === 'device' || resource.kind === 'recording') {
          targetSerials.add(resource.device)
        }
      }
      for (const targetSerial of targetSerials) {
        signal.throwIfAborted()
        await options.verifyDevice(targetSerial, signal)
      }
    }
    signal.throwIfAborted()
    if (nativeValueDigest(selected.command) !== selected.digest) throw new Error('Native resource command digest mismatch')
  }
}

/** A claim ends after two minutes, and the connector stops its command with it. */
const LOCK_LIMIT_MS = 150_000
const lockFile = (directory: string) => path.join(directory, 'native-host.lock')

/** True while the previous command may still be running. A lock that outlived every possible command
 * is removed (ADR-0103): what happened to that command stays unknown and it is never repeated, but
 * nothing is left on the phone that a new command could collide with.
 */
export async function isNativeHostLocked(directory: string, now = Date.now()): Promise<boolean> {
  try {
    const info = await lstat(lockFile(directory))
    // Abs: a computer clock that was set back must not hold the lock for as long as it was wrong.
    if (!info.isFile() || Math.abs(now - info.mtimeMs) < LOCK_LIMIT_MS) return true
    await unlink(lockFile(directory))
    return false
  } catch (error) { return (error as NodeJS.ErrnoException).code !== 'ENOENT' }
}

/** Host-wide lock because native tools and batches can affect more than one device.
 * A crash or uncertain outcome leaves the file, because a dead PID does not prove that the previous
 * action did not happen. Only a completed execution or `isNativeHostLocked` removes it.
 */
export function createNativeHostLock(directory: string) {
  if (!path.isAbsolute(directory)) throw new Error('Absolute native control directory required')
  const filename = lockFile(directory)
  return async function lock(): Promise<() => Promise<void>> {
    await mkdir(directory, { recursive: true, mode: 0o700 })
    const info = await lstat(directory)
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Unsafe native control directory')
    let handle
    try { handle = await open(filename, 'wx', 0o600) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Error('Native host lock held; reconcile the previous native operation before starting again')
      throw error
    }
    try {
      await handle.writeFile(JSON.stringify({ pid: process.pid, createdAt: new Date().toISOString() }))
      await handle.sync()
    } finally { await handle.close() }
    return async () => { await unlink(filename) }
  }
}

/** One authenticated native session, then one claim per call. Renews the authenticated session
 * seamlessly before expiry when the catalog digest is unchanged; a changed catalog still fails
 * closed. When `selectedSerial` is set, `mobile_list_available_devices` results are filtered to
 * only that device while every other tool result passes through unchanged.
 */
export function createNativeControlRunner(options: {
  client: NativeConnectorClient
  transport: Pick<NativeMobileMcp, 'listTools' | 'callTool'>
  store: CommandStore
  lock(): Promise<() => Promise<void>>
  authorizeResources(claim: NativeMobileClaim, signal: AbortSignal): Promise<void>
  selectedSerial?: string
  pollDelayMs?: number
  now?: () => number
}) {
  const pollDelayMs = options.pollDelayMs ?? 1_000
  if (!Number.isSafeInteger(pollDelayMs) || pollDelayMs < 1) throw new Error('Invalid native control poll delay')
  const selectedSerial = options.selectedSerial
  if (selectedSerial !== undefined && !/^[A-Za-z0-9_.:-]{1,128}$/.test(selectedSerial)) {
    throw new Error('Invalid native control device')
  }
  const transport: Pick<NativeMobileMcp, 'listTools' | 'callTool'> = selectedSerial
    ? {
        listTools: (authorize, callSignal) => options.transport.listTools(authorize, callSignal),
        callTool: async (name, input, authorize, callSignal) => {
          const result = await options.transport.callTool(name, input, authorize, callSignal)
          return name === 'mobile_list_available_devices'
            ? filterAvailableDevicesResult(result, selectedSerial)
            : result
        },
      }
    : options.transport
  let session: NativeMobileSession | null = null
  let busy = false
  return {
    async start(signal: AbortSignal): Promise<NativeMobileSession> {
      if (session) throw new Error('Native control session already registered')
      const tools: Tool[] = await options.transport.listTools(async () => signal.throwIfAborted(), signal)
      const registered = await options.client.registerCatalog(tools, signal)
      session = registered
      return registered
    },
    async runOnce(signal: AbortSignal): Promise<{ status: 'idle' | 'acknowledged'; delay: number }> {
      let active = session
      if (!active) throw new Error('Native control session not registered')
      if (busy) throw new Error('Native control busy')
      busy = true
      try {
        const currentNow = (options.now ?? Date.now)()
        if (Date.parse(active.expiresAt) - currentNow < SESSION_RENEWAL_BUFFER_MS) {
          signal.throwIfAborted()
          const tools: Tool[] = await options.transport.listTools(async () => signal.throwIfAborted(), signal)
          if (nativeCatalogDigest(tools) !== active.catalogDigest) {
            throw new Error('Native catalog changed; new authenticated session required')
          }
          active = await options.client.registerCatalog(tools, signal)
          session = active
        }
        const result = await runNativeConnectorOnce(active, {
          client: options.client, transport, store: options.store, lock: options.lock,
          authorizeResources: options.authorizeResources, signal, now: options.now,
        })
        return { status: result.status, delay: result.status === 'idle' ? pollDelayMs : 0 }
      } finally { busy = false }
    },
  }
}
