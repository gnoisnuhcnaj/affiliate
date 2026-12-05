import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { runInNewContext } from 'node:vm'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createInventoryCredentialStore } from '@/connector/core/inventory-credential-store'
import { createSharedNativeMcp, type SharedNativeMcpSource } from '@/connector/core/mobile-platform-uploader'

const tempRoots: string[] = []
afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

const ORIGIN = 'https://affiliate.livougroup.com'
const BRIDGE_ID = 'b'.repeat(21)
const TOKEN = `wbridge_${BRIDGE_ID}_${'t'.repeat(43)}`
const ADB_EXECUTABLE = 'C:\\tools\\adb.exe'
const SELECTED_SERIAL = 'S22-OFFICE-01'

function defer<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('ADR-0084 — createSharedNativeMcp FIFO serialization', () => {
  it('serializes concurrent callTool and listTools calls in strict FIFO order without hitting busy guard', async () => {
    let busy = false
    let activeCount = 0
    let maxConcurrent = 0
    const order: string[] = []
    const gate1 = defer<void>()
    const gate2 = defer<void>()

    const raw: Required<SharedNativeMcpSource> = {
      connect: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
      listTools: vi.fn(async (authorize) => {
        if (busy) throw new Error('Native Mobile MCP session busy')
        busy = true
        activeCount += 1
        maxConcurrent = Math.max(maxConcurrent, activeCount)
        try {
          await authorize()
          order.push('list-1')
          return [{ name: 'mobile_take_screenshot', inputSchema: { type: 'object' } }] satisfies Tool[]
        } finally {
          activeCount -= 1
          busy = false
        }
      }),
      callTool: vi.fn(async (name, input, authorize) => {
        if (busy) throw new Error('Native Mobile MCP session busy')
        busy = true
        activeCount += 1
        maxConcurrent = Math.max(maxConcurrent, activeCount)
        try {
          await authorize({
            tool: { name, inputSchema: { type: 'object' } },
            arguments: input,
          })
          const tag = String(input.tag ?? name)
          order.push(tag)
          if (tag === 'call-1') await gate1.promise
          if (tag === 'call-2') await gate2.promise
          if (tag === 'call-fail') throw new Error('transient tool failure')
          return { content: [{ type: 'text', text: tag }] } satisfies CallToolResult
        } finally {
          activeCount -= 1
          busy = false
        }
      }),
    }

    const shared = createSharedNativeMcp(raw)
    const noopAuth = async () => {}

    const p1 = shared.callTool('mobile_take_screenshot', { tag: 'call-1' }, noopAuth)
    const pList = shared.listTools(noopAuth)
    const pFail = shared.callTool('mobile_click', { tag: 'call-fail' }, noopAuth)
    const p2 = shared.callTool('mobile_type_keys', { tag: 'call-2' }, noopAuth)
    const aborted = new AbortController()
    aborted.abort(new Error('cancelled-before-run'))
    const pAborted = shared.callTool('mobile_swipe', { tag: 'call-aborted' }, noopAuth, aborted.signal)
    const p3 = shared.callTool('mobile_list_apps', { tag: 'call-3' }, noopAuth)

    // Pre-aborted call rejects immediately without joining the queue.
    await expect(pAborted).rejects.toThrow('cancelled-before-run')

    gate1.resolve()
    gate2.resolve()

    const [r1, rList, rFail, r2, r3] = await Promise.allSettled([p1, pList, pFail, p2, p3])
    expect(maxConcurrent).toBe(1)
    expect(order).toEqual(['call-1', 'list-1', 'call-fail', 'call-2', 'call-3'])
    expect(r1.status).toBe('fulfilled')
    expect(rList.status).toBe('fulfilled')
    expect(rFail.status).toBe('rejected')
    expect(r2.status).toBe('fulfilled')
    expect(r3.status).toBe('fulfilled')
  })
})

async function createPlugAndPlayHost(options: {
  saved?: boolean
  approvedAdbHash?: string
  fingerprint?: string
  nativeControlMode?: boolean
  autoAvailable?: boolean
  createLock?: boolean
  adbState?: 'device' | 'offline' | 'throw'
  startError?: Error
} = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'plug-and-play-host-'))
  tempRoots.push(root)
  const source = await readFile(new URL('../apps/device-connector/main.mjs', import.meta.url), 'utf8')
  const safeStorage = {
    isEncryptionAvailable: vi.fn(() => true),
    encryptString: (text: string) => Buffer.from(Buffer.from(text).map((byte) => byte ^ 127)),
    decryptString: (bytes: Buffer) => Buffer.from(bytes.map((byte) => byte ^ 127)).toString('utf8'),
  }
  if (options.saved !== false) {
    await createInventoryCredentialStore(root, safeStorage).save({
      version: 1,
      origin: ORIGIN,
      bridgeId: BRIDGE_ID,
      token: TOKEN,
      selectedSerial: SELECTED_SERIAL,
      adbExecutable: ADB_EXECUTABLE,
      ...(options.approvedAdbHash ? { autoResumeAdbHash: options.approvedAdbHash } : {}),
    })
  }
  if (options.createLock) {
    const nativeDir = path.join(root, 'native-control')
    await mkdir(nativeDir, { recursive: true })
    await writeFile(path.join(nativeDir, 'native-host.lock'), JSON.stringify({ pid: 9999 }))
  }

  let currentAdbState = options.adbState ?? 'device'
  const timers: Array<{ fn: () => void; delay: number }> = []
  const setTimeoutMock = vi.fn((fn: () => void, delay: number) => {
    timers.push({ fn, delay })
    return timers.length
  })
  const clearTimeoutMock = vi.fn()
  const exec = vi.fn(async () => {
    if (currentAdbState === 'throw') throw new Error('error: device not found')
    return { stdout: `${currentAdbState}\n` }
  })
  const boundedFile = vi.fn(async () => Buffer.from([0x4d, 0x5a]))
  const adbFingerprint = vi.fn(async () => options.fingerprint ?? 'f'.repeat(64))
  const changeAutoResume = vi.fn(async () => {})
  const startNativeControl = vi.fn(async () => {
    if (options.startError) throw options.startError
    context.nativeRunner = { active: true }
  })
  const stop = vi.fn(async () => {})
  const updateTray = vi.fn()
  const showMessageBox = vi.fn()

  const context = {
    path,
    root,
    lstat,
    safeStorage,
    createInventoryCredentialStore,
    boundedFile,
    adbFingerprint,
    changeAutoResume,
    autoAvailable: () => options.autoAvailable ?? true,
    exec,
    startNativeControl,
    stop,
    updateTray,
    dialog: { showMessageBox },
    setTimeout: setTimeoutMock,
    clearTimeout: clearTimeoutMock,
    connectorDiagnostic: (error: Error) => ({ message: error.message, retryable: false }),
    nativeControlMode: options.nativeControlMode ?? true,
    manualPaused: false,
    stopping: false,
    operationBusy: false,
    nativeRunner: undefined as unknown,
    nativeMcp: undefined as unknown,
    plugAndPlayTimer: undefined as unknown,
    status: 'Belum berjalan',
  }

  const verifySlice = source.slice(
    source.indexOf('async function verifySavedAdb('),
    source.indexOf('async function changeAutoResume('),
  )
  const watchSlice = source.slice(
    source.indexOf('function schedulePlugAndPlayWatch('),
    source.indexOf('function updateTray()'),
  )
  const api = runInNewContext(
    `${verifySlice}\n${watchSlice}\n({ schedulePlugAndPlayWatch, plugAndPlayWatchTick })`,
    context,
  ) as {
    schedulePlugAndPlayWatch(delayMs?: number, clearManualPause?: boolean): void
    plugAndPlayWatchTick(): Promise<void>
  }

  return {
    ...api,
    context,
    root,
    timers,
    setTimeoutMock,
    exec,
    changeAutoResume,
    startNativeControl,
    stop,
    updateTray,
    showMessageBox,
    setAdbState(next: 'device' | 'offline' | 'throw') {
      currentAdbState = next
    },
  }
}

describe('ADR-0084 — Plug-and-Play USB watcher in apps/device-connector/main.mjs', () => {
  it('silently waits when phone is unplugged and auto-starts Kontrol Agent + Auto Upload once USB is plugged in', async () => {
    const h = await createPlugAndPlayHost({ adbState: 'throw' })

    // 1. PC booted before phone cable is plugged in -> waits silently with zero popups.
    await h.plugAndPlayWatchTick()
    expect(h.startNativeControl).not.toHaveBeenCalled()
    expect(h.showMessageBox).not.toHaveBeenCalled()
    expect(h.context.status).toBe('Siap otomatis · menunggu HP dicolokkan ke USB...')
    expect(h.timers).toHaveLength(1)
    expect(h.timers[0]?.delay).toBe(5000)
    // Backfills Windows auto-resume hash once for existing paired PCs.
    expect(h.changeAutoResume).toHaveBeenCalledWith(true)

    // 2. Operator plugs in USB cable -> next watch tick auto-starts with zero clicks.
    h.setAdbState('device')
    await h.plugAndPlayWatchTick()
    expect(h.exec).toHaveBeenLastCalledWith(
      ADB_EXECUTABLE,
      ['-s', SELECTED_SERIAL, 'get-state'],
      expect.objectContaining({ shell: false, windowsHide: true }),
    )
    expect(h.startNativeControl).toHaveBeenCalledOnce()
    expect(h.showMessageBox).not.toHaveBeenCalled()
    expect(h.context.operationBusy).toBe(false)
  })

  it('halts fail-closed without running ADB or auto-starting when native-host.lock is present', async () => {
    const h = await createPlugAndPlayHost({ createLock: true, adbState: 'device' })
    await h.plugAndPlayWatchTick()
    expect(h.exec).not.toHaveBeenCalled()
    expect(h.startNativeControl).not.toHaveBeenCalled()
    expect(h.timers).toHaveLength(0)
    expect(h.context.status).toContain('Kunci sesi sebelumnya tertahan')
  })

  it('halts fail-closed when saved ADB binary hash no longer matches', async () => {
    const h = await createPlugAndPlayHost({
      approvedAdbHash: 'a'.repeat(64),
      fingerprint: 'b'.repeat(64),
      adbState: 'device',
    })
    await h.plugAndPlayWatchTick()
    expect(h.exec).not.toHaveBeenCalled()
    expect(h.startNativeControl).not.toHaveBeenCalled()
    expect(h.timers).toHaveLength(0)
    expect(h.context.status).toMatch(/ADB berubah/)
  })

  it('respects manualPaused until explicitly resumed via clearManualPause', async () => {
    const h = await createPlugAndPlayHost({ adbState: 'device' })
    h.context.manualPaused = true

    h.schedulePlugAndPlayWatch(5000)
    expect(h.timers).toHaveLength(0)
    await h.plugAndPlayWatchTick()
    expect(h.exec).not.toHaveBeenCalled()
    expect(h.startNativeControl).not.toHaveBeenCalled()

    h.schedulePlugAndPlayWatch(250, true)
    expect(h.context.manualPaused).toBe(false)
    expect(h.timers).toHaveLength(1)
    expect(h.timers[0]?.delay).toBe(250)
  })

  it('stays completely disabled when nativeControlMode is false (customer status-only build)', async () => {
    const h = await createPlugAndPlayHost({ nativeControlMode: false, adbState: 'device' })
    h.schedulePlugAndPlayWatch(0)
    await h.plugAndPlayWatchTick()
    expect(h.timers).toHaveLength(0)
    expect(h.exec).not.toHaveBeenCalled()
    expect(h.startNativeControl).not.toHaveBeenCalled()
  })
})
