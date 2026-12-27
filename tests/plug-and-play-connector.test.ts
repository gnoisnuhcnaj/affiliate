import { lstat, mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { runInNewContext } from 'node:vm'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { listOnlinePhysicalAdbSerials } from '@/connector/core/diagnostics'
import { createInventoryCredentialStore } from '@/connector/core/inventory-credential-store'
import { createSharedNativeMcp, type SharedNativeMcpSource } from '@/connector/core/mobile-platform-uploader'
import { isNativeHostLocked } from '@/connector/core/native-control-host'
import {
  agentDelegations,
  iamApplications,
  iamGrants,
  iamIdentities,
  iamMemberships,
  iamOrganizations,
  iamPrincipalMappings,
  nativeMcpClientSessions,
  nativeMobileSessions,
  teamMembers,
  workspaceBridges,
  workspaceMembers,
  workspaces,
} from '@/db/schema'
import { NativeAuthError, resolveLiveConnectorSession } from '@/lib/agent-mcp/native-client-sessions'
import { verifyClientSessionSuccession } from '@/lib/agent-mcp/native-user-runtime'
import { createTestDb } from './helpers/test-db'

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
  lockAgeMs?: number
  adbOutput?: string | 'throw'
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
    const lock = path.join(nativeDir, 'native-host.lock')
    await writeFile(lock, JSON.stringify({ pid: 9999 }))
    if (options.lockAgeMs) await utimes(lock, new Date(), new Date(Date.now() - options.lockAgeMs))
  }

  let currentAdbOutput: string | 'throw' = options.adbOutput ?? `List of devices attached\n${SELECTED_SERIAL} device model:SM_S901E\n`
  const timers: Array<{ fn: () => void; delay: number }> = []
  const setTimeoutMock = vi.fn((fn: () => void, delay: number) => {
    timers.push({ fn, delay })
    return timers.length
  })
  const clearTimeoutMock = vi.fn()
  const exec = vi.fn(async () => {
    if (currentAdbOutput === 'throw') throw new Error('error: device not found')
    return { stdout: currentAdbOutput }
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
    isNativeHostLocked,
    safeStorage,
    createInventoryCredentialStore,
    listOnlinePhysicalAdbSerials,
    recoverWedgedAdbServer: vi.fn(async () => false),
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
    setAdbOutput(next: string | 'throw') {
      currentAdbOutput = next
    },
  }
}

describe('ADR-0084 — Plug-and-Play USB watcher in apps/device-connector/main.mjs', () => {
  it('silently waits when no physical phone is online and auto-starts for any newly plugged physical phone (e.g. Galaxy A30) without re-pairing', async () => {
    const h = await createPlugAndPlayHost({
      adbOutput: 'List of devices attached\nemulator-5554 device\nGALAXY-A30-NEW unauthorized\n',
    })

    // 1. PC booted with only an emulator or unauthorized USB -> waits silently with zero popups.
    await h.plugAndPlayWatchTick()
    expect(h.startNativeControl).not.toHaveBeenCalled()
    expect(h.showMessageBox).not.toHaveBeenCalled()
    expect(h.context.status).toBe('Siap otomatis · menunggu HP dicolokkan ke USB...')
    expect(h.timers).toHaveLength(1)
    expect(h.timers[0]?.delay).toBe(5000)
    // Backfills Windows auto-resume hash once for existing paired PCs.
    expect(h.changeAutoResume).toHaveBeenCalledWith(true)

    // 2. Operator plugs in a different physical phone (Galaxy A30, not the legacy S22 serial) -> auto-starts with zero re-pairing.
    h.setAdbOutput('List of devices attached\nGALAXY-A30-NEW device model:SM_A305F\n')
    await h.plugAndPlayWatchTick()
    expect(h.exec).toHaveBeenLastCalledWith(
      ADB_EXECUTABLE,
      ['devices', '-l'],
      expect.objectContaining({ shell: false, windowsHide: true }),
    )
    expect(h.startNativeControl).toHaveBeenCalledOnce()
    expect(h.showMessageBox).not.toHaveBeenCalled()
    expect(h.context.operationBusy).toBe(false)
  })

  it('leaves the phone alone while a command from before a crash may still run, then starts by itself', async () => {
    const h = await createPlugAndPlayHost({ createLock: true })
    await h.plugAndPlayWatchTick()
    expect(h.exec).not.toHaveBeenCalled()
    expect(h.startNativeControl).not.toHaveBeenCalled()
    expect(h.context.status).toContain('Menunggu perintah terakhir berakhir')
    // Looks again on its own; nobody has to delete a file.
    expect(h.timers).toHaveLength(1)

    const later = await createPlugAndPlayHost({ createLock: true, lockAgeMs: 3 * 60_000 })
    await later.plugAndPlayWatchTick()
    expect(later.startNativeControl).toHaveBeenCalledOnce()
  })

  it('tries again after a failed start, also when that start left a lock behind', async () => {
    const h = await createPlugAndPlayHost({ startError: new Error('MCP belum siap') })
    h.startNativeControl.mockImplementationOnce(async () => {
      await mkdir(path.join(h.root, 'native-control'), { recursive: true })
      await writeFile(path.join(h.root, 'native-control', 'native-host.lock'), '')
      throw new Error('MCP belum siap')
    })
    await h.plugAndPlayWatchTick()
    expect(h.context.status).toBe('MCP belum siap')
    expect(h.timers).toHaveLength(1)
  })

  it('halts fail-closed when saved ADB binary hash no longer matches', async () => {
    const h = await createPlugAndPlayHost({
      approvedAdbHash: 'a'.repeat(64),
      fingerprint: 'b'.repeat(64),
    })
    await h.plugAndPlayWatchTick()
    expect(h.exec).not.toHaveBeenCalled()
    expect(h.startNativeControl).not.toHaveBeenCalled()
    expect(h.timers).toHaveLength(0)
    expect(h.context.status).toMatch(/ADB berubah/)
  })

  it('respects manualPaused until explicitly resumed via clearManualPause', async () => {
    const h = await createPlugAndPlayHost()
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
    const h = await createPlugAndPlayHost({ nativeControlMode: false })
    h.schedulePlugAndPlayWatch(0)
    await h.plugAndPlayWatchTick()
    expect(h.timers).toHaveLength(0)
    expect(h.exec).not.toHaveBeenCalled()
    expect(h.startNativeControl).not.toHaveBeenCalled()
  })
})

describe('ADR-0084 — Server-side MCP client session continuity across connector restarts', () => {
  it('routes an active mcp-session-id to the fresh connector session after reboot/replug and fails closed on catalog/generation change or client revocation', async () => {
    const db = await createTestDb()
    const now = Date.parse('2099-12-05T10:00:00.000Z')
    const future = new Date(now + 12 * 60 * 60_000).toISOString()
    const revokedAt = new Date(now - 5_000).toISOString()
    const catalogDigest = 'a'.repeat(64)
    const changedDigest = 'b'.repeat(64)
    const wsId = 'ws-pnp-1'
    const bridgeId = 'p'.repeat(21)
    const identityId = 'ident-pnp-1'
    const mappingId = 'map-pnp-1'
    const delegationId = 'del-pnp-1'
    const clientSessionId = 'csess-pnp-1'

    await db.insert(iamOrganizations).values({ id: 'org-pnp-1', name: 'Org PnP' })
    await db.insert(iamApplications).values({ id: 'app-pnp-1', name: 'App PnP' })
    await db.insert(iamIdentities).values({
      id: identityId,
      issuer: 'https://supabase.example/auth/v1',
      subject: '11111111-1111-4111-8111-111111111111',
      realm: 'staff',
      username: 'pnp_owner',
      email: 'pnp@example.test',
      state: 'provisioned',
      active: true,
    })
    await db.insert(iamMemberships).values({
      organizationId: 'org-pnp-1',
      identityId,
      role: 'owner',
      active: true,
    })
    await db.insert(iamGrants).values({
      organizationId: 'org-pnp-1',
      applicationId: 'app-pnp-1',
      identityId,
      active: true,
    })
    await db.insert(teamMembers).values({
      id: 'staff-pnp-1',
      name: 'PnP Owner',
      type: 'human',
      role: 'admin',
      status: 'active',
    })
    await db.insert(iamPrincipalMappings).values({
      id: mappingId,
      organizationId: 'org-pnp-1',
      applicationId: 'app-pnp-1',
      identityId,
      realm: 'staff',
      staffId: 'staff-pnp-1',
      active: true,
    })
    await db.insert(workspaces).values({
      id: wsId,
      organizationId: 'org-pnp-1',
      applicationId: 'app-pnp-1',
      name: 'PnP Workspace',
      active: true,
    })
    await db.insert(workspaceMembers).values({
      workspaceId: wsId,
      organizationId: 'org-pnp-1',
      applicationId: 'app-pnp-1',
      identityId,
      mappingId,
      active: true,
    })
    await db.insert(workspaceBridges).values({
      id: bridgeId,
      workspaceId: wsId,
      name: 'PC Kantor PnP',
      hostId: 'host-pnp-1',
      generation: 1,
      credentialHash: 'c'.repeat(64),
    })
    await db.insert(agentDelegations).values({
      id: delegationId,
      workspaceId: wsId,
      identityId,
      mappingId,
      clientId: 'client-pnp-1',
      resource: 'https://affiliate.livougroup.com/api/agent-mcp/native',
      scope: 'devices:control',
      expiresAt: future,
    })

    // Session A was active before reboot, then revoked by registerCatalog on connector restart.
    const [sessionA] = await db
      .insert(nativeMobileSessions)
      .values({
        id: 'nsess-old',
        workspaceId: wsId,
        bridgeId,
        generation: 1,
        catalogDigest,
        catalogEncrypted: 'enc-old',
        expiresAt: future,
        revokedAt,
      })
      .returning()

    // Session B is the fresh live session created by the restarted Plug-and-Play connector.
    const [sessionB] = await db
      .insert(nativeMobileSessions)
      .values({
        id: 'nsess-new',
        workspaceId: wsId,
        bridgeId,
        generation: 1,
        catalogDigest,
        catalogEncrypted: 'enc-new',
        expiresAt: future,
      })
      .returning()

    // MCP client session handle was originally bound to Session A.
    await db.insert(nativeMcpClientSessions).values({
      id: clientSessionId,
      workspaceId: wsId,
      connectorSessionId: sessionA.id,
      delegationId,
      identityId,
      accessTokenHash: 'd'.repeat(64),
      handleHash: 'e'.repeat(64),
      expiresAt: future,
    })

    // 1. Seamless continuity: revoked Session A resolves to live Session B!
    const resolved = await resolveLiveConnectorSession(db, sessionA, now)
    expect(resolved.id).toBe(sessionB.id)

    await expect(
      verifyClientSessionSuccession(
        db,
        {
          clientSessionId,
          workspaceId: wsId,
          delegationId,
          identityId,
          session: {
            workspaceId: wsId,
            bridgeId,
            generation: 1,
            sessionId: sessionB.id,
            catalogDigest,
            expiresAt: future,
          },
        },
        now,
        'Native client session revoked or expired',
      ),
    ).resolves.toBeUndefined()

    // 2. Fail closed when catalogDigest changes (different upstream tool schema).
    await db
      .update(nativeMobileSessions)
      .set({ catalogDigest: changedDigest })
      .where(eq(nativeMobileSessions.id, sessionB.id))

    const resolvedChangedCatalog = await resolveLiveConnectorSession(db, sessionA, now)
    expect(resolvedChangedCatalog.id).toBe(sessionA.id) // stays on revoked row -> triggers 503
    await expect(
      verifyClientSessionSuccession(
        db,
        {
          clientSessionId,
          workspaceId: wsId,
          delegationId,
          identityId,
          session: {
            workspaceId: wsId,
            bridgeId,
            generation: 1,
            sessionId: sessionB.id,
            catalogDigest: changedDigest,
            expiresAt: future,
          },
        },
        now,
        'Native client session revoked or expired',
      ),
    ).rejects.toThrow(NativeAuthError)

    // 3. Fail closed when bridge generation changes (re-paired bridge).
    await db
      .update(nativeMobileSessions)
      .set({ catalogDigest, generation: 2 })
      .where(eq(nativeMobileSessions.id, sessionB.id))

    const resolvedChangedGen = await resolveLiveConnectorSession(db, sessionA, now)
    expect(resolvedChangedGen.id).toBe(sessionA.id)
    await expect(
      verifyClientSessionSuccession(
        db,
        {
          clientSessionId,
          workspaceId: wsId,
          delegationId,
          identityId,
          session: {
            workspaceId: wsId,
            bridgeId,
            generation: 2,
            sessionId: sessionB.id,
            catalogDigest,
            expiresAt: future,
          },
        },
        now,
        'Native client session revoked or expired',
      ),
    ).rejects.toThrow(NativeAuthError)

    // 4. Fail closed when client session itself was terminated/revoked.
    await db
      .update(nativeMobileSessions)
      .set({ generation: 1 })
      .where(eq(nativeMobileSessions.id, sessionB.id))
    await db
      .update(nativeMcpClientSessions)
      .set({ revokedAt: new Date(now - 1_000).toISOString() })
      .where(eq(nativeMcpClientSessions.id, clientSessionId))

    await expect(
      verifyClientSessionSuccession(
        db,
        {
          clientSessionId,
          workspaceId: wsId,
          delegationId,
          identityId,
          session: {
            workspaceId: wsId,
            bridgeId,
            generation: 1,
            sessionId: sessionB.id,
            catalogDigest,
            expiresAt: future,
          },
        },
        now,
        'Native client session revoked or expired',
      ),
    ).rejects.toThrow(NativeAuthError)
  })
})
