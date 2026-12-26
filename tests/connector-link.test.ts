import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { runInNewContext } from 'node:vm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/workspaces/access', () => ({ requireWorkspacePermission: async () => {} }))

import { createConnectorLink, waitForApproval } from '@/connector/core/connector-link'
import { createInventoryCredentialStore } from '@/connector/core/inventory-credential-store'
import { addWaitingPhones, parseUsbPhones } from '@/connector/core/usb-phones'
import { createWorkspaceInventoryClient } from '@/connector/core/workspace-inventory'
import { linkConfirmation, readConnectPcParams } from '@/connector/protocol/connector-link'
import { NextRequest } from 'next/server'
import type { DbConnection } from '@/db'
import { safeLoginRedirect } from '@/lib/auth/request-security'
import { proxy } from '@/proxy'
import { iamApplications, iamOrganizations, workspaceBridges, workspaceDevices, workspaces } from '@/db/schema'
import { approveWorkspaceBridgeLink, redeemWorkspaceBridgePairing, revokeWorkspaceBridge, verifyWorkspaceBridgeCredential } from '@/lib/workspaces/bridge-credentials'
import { reportWorkspaceBridgeDevices } from '@/lib/workspaces/bridge-inventory'
import type { VerifiedWorkspacePrincipal } from '@/lib/workspaces/context'
import { createTestDb } from './helpers/test-db'

const ORIGIN = 'https://affiliate.example.test'
const ADB = 'C:\\tools\\adb.exe'
const WS = 'ws-link'
const principal = {} as VerifiedWorkspacePrincipal
let db: DbConnection
const roots: string[] = []

beforeEach(async () => {
  db = (await createTestDb()) as unknown as DbConnection
  await db.insert(iamOrganizations).values({ id: 'org', name: 'Org' })
  await db.insert(iamApplications).values({ id: 'app', name: 'App' })
  await db.insert(workspaces).values({ id: WS, organizationId: 'org', applicationId: 'app', name: 'Kantor' })
})
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

/** The server's side of the wire, on a real database. */
const serve: typeof fetch = async (_url, init) => {
  const body = JSON.parse(String(init?.body)) as { action: string; bridgeId: string; code: string; devices: unknown }
  if (body.action === 'pair') {
    const paired = await redeemWorkspaceBridgePairing(db, body.bridgeId, body.code).catch(() => null)
    return paired ? Response.json(paired) : Response.json({ error: 'belum' }, { status: 401 })
  }
  const token = new Headers(init?.headers).get('authorization')?.slice(7) ?? ''
  const scope = await verifyWorkspaceBridgeCredential(db, token)
  if (!scope) return Response.json({}, { status: 401 })
  await reportWorkspaceBridgeDevices(db, scope, body.devices)
  return Response.json({ ok: true })
}

const approveFrom = (url: string) => {
  const link = readConnectPcParams(Object.fromEntries(new URL(url).searchParams))
  if (!link) throw new Error('link tidak terbaca')
  return approveWorkspaceBridgeLink(db, principal, WS, link)
}

/** Runs the real functions of the Windows app; only Electron, ADB and the clock are replaced. */
async function app(options: { answer?: number; onBrowser?: (url: string) => void } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'connector-link-'))
  roots.push(root)
  const source = await readFile(new URL('../apps/device-connector/main.mjs', import.meta.url), 'utf8')
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (text: string) => Buffer.from(text).map((byte) => byte ^ 127) as Buffer,
    decryptString: (bytes: Buffer) => Buffer.from(bytes.map((byte) => byte ^ 127)).toString('utf8'),
  }
  const prompts: { message: string }[] = []
  const context = {
    root, safeStorage, createInventoryCredentialStore, createWorkspaceInventoryClient, createConnectorLink, parseUsbPhones,
    waitForApproval: (input: Parameters<typeof waitForApproval>[0]) => waitForApproval({ ...input, intervalMs: 1 }),
    websiteOrigin: ORIGIN, fetch: serve, os: { hostname: () => 'PC-KANTOR' }, AbortController, Date,
    validateOrigin: (value: string) => value,
    shell: { openExternal: vi.fn(async (url: string) => options.onBrowser?.(url)) },
    dialog: {
      // Stays open until the app closes it, unless this test presses a button.
      showMessageBox: (input: { message: string; signal: AbortSignal }) => {
        prompts.push(input)
        if (options.answer !== undefined) return Promise.resolve({ response: options.answer })
        return new Promise((resolve) => input.signal.addEventListener('abort', () => resolve({ response: 1 })))
      },
    },
    cachedAdb: vi.fn(async () => null), installAdb: vi.fn(async () => ADB), selectAdb: vi.fn(async () => false),
    autoAvailable: () => true, changeAutoResume: vi.fn(async () => {}), schedulePlugAndPlayWatch: vi.fn(), updateTray: vi.fn(),
    active: undefined, runner: undefined, nativeRunner: undefined, stopping: false, linked: false, status: '',
    adbExecutable: undefined as string | undefined, lastWaitingUsbReport: { key: '', at: 0 },
  }
  const slice = source.slice(source.indexOf('async function prepareAdb('), source.indexOf('async function connectAndPair('))
  const api = runInNewContext(`${slice}\n({ linkComputer, reportWaitingUsb })`, context) as {
    linkComputer(): Promise<void>
    reportWaitingUsb(saved: unknown, stdout: string): Promise<void>
  }
  return { ...api, context, prompts, saved: () => createInventoryCredentialStore(root, safeStorage).load() }
}

describe('connecting a PC from its own app', () => {
  it('opens the browser, waits for one approval, and is ready without a file or a question', async () => {
    let opened = ''
    const pc = await app({
      onBrowser: (url) => {
        opened = url
        // Someone reads the page for a moment before approving.
        setTimeout(() => void approveFrom(url), 20)
      },
    })
    await pc.linkComputer()

    const url = new URL(opened)
    expect(url.origin + url.pathname).toBe(`${ORIGIN}/connect-pc`)
    expect(url.searchParams.get('pc')).toBe('PC-KANTOR')
    // The one-use code never leaves the app: the page only gets its hash.
    expect(opened).not.toContain('wpair_')
    expect(pc.prompts[0].message).toContain(linkConfirmation(url.searchParams.get('proof') ?? ''))

    const saved = await pc.saved()
    expect(saved).toMatchObject({ origin: ORIGIN, bridgeId: url.searchParams.get('id'), adbExecutable: ADB })
    expect(await verifyWorkspaceBridgeCredential(db, saved!.token)).toMatchObject({ workspaceId: WS })
    expect(pc.context).toMatchObject({ linked: true, status: 'PC terhubung · colok HP untuk melanjutkan' })
    expect(pc.context.installAdb).toHaveBeenCalledOnce()
    expect(pc.context.selectAdb).not.toHaveBeenCalled()
    expect(pc.context.changeAutoResume).toHaveBeenCalledWith(true)
    expect(pc.context.schedulePlugAndPlayWatch).toHaveBeenCalledWith(250, true)
  })

  it('stops cleanly when the person cancels, and leaves nothing behind', async () => {
    const pc = await app({ answer: 1 })
    await pc.linkComputer()
    expect(await pc.saved()).toBeNull()
    expect(pc.context).toMatchObject({ linked: false, status: 'Belum terhubung · pilih Hubungkan ke website' })
    expect(await db.select().from(workspaceBridges)).toEqual([])
  })

  it('accepts a second click on the same request but never a reused ID', async () => {
    const link = createConnectorLink(ORIGIN, 'PC-A')
    await approveFrom(link.url)
    await approveFrom(link.url)
    expect(await db.select().from(workspaceBridges)).toHaveLength(1)
    const stolen = new URL(createConnectorLink(ORIGIN, 'PC-B').url)
    stolen.searchParams.set('id', link.bridgeId)
    await expect(approveFrom(stolen.toString())).rejects.toThrow(/sudah dipakai/)
    // Reloading the page after it worked is harmless: the connection itself does not change.
    const { token } = await redeemWorkspaceBridgePairing(db, link.bridgeId, link.code)
    await approveFrom(link.url)
    expect(await verifyWorkspaceBridgeCredential(db, token)).toMatchObject({ workspaceId: WS })
    await expect(redeemWorkspaceBridgePairing(db, link.bridgeId, link.code)).rejects.toThrow()
    await revokeWorkspaceBridge(db, principal, WS, link.bridgeId)
    await expect(approveFrom(link.url)).rejects.toThrow(/sudah dipakai/)
  })

  it('comes back to the same request after someone had to log in first', async () => {
    vi.stubEnv('SESSION_SECRET', 'rahasia-uji')
    const { url } = createConnectorLink(ORIGIN, 'PC KANTOR')
    const login = new URL((await proxy(new NextRequest(url))).headers.get('location') ?? '')
    expect(login.pathname).toBe('/login')
    const back = new URL(safeLoginRedirect(login.searchParams.get('next')), ORIGIN)
    expect(readConnectPcParams(Object.fromEntries(back.searchParams))).toEqual(
      readConnectPcParams(Object.fromEntries(new URL(url).searchParams)),
    )
    vi.unstubAllEnvs()
  })

  it('gives up after a while instead of asking forever', async () => {
    const redeem = vi.fn(async () => Promise.reject(new Error('HTTP 401')))
    await expect(
      waitForApproval({ redeem, signal: new AbortController().signal, intervalMs: 1, timeoutMs: 10 }),
    ).rejects.toThrow('Belum disetujui di website')
    expect(redeem.mock.calls.length).toBeGreaterThan(1)
  })

  it('shows the same six digits on both sides, and rejects a tampered link', () => {
    const link = createConnectorLink(ORIGIN, 'PC')
    const params = Object.fromEntries(new URL(link.url).searchParams)
    expect(createHash('sha256').update(link.code).digest('hex')).toBe(params.proof)
    expect(link.confirmation).toMatch(/^\d{3} \d{3}$/)
    expect(linkConfirmation(params.proof)).toBe(link.confirmation)
    expect(readConnectPcParams({ ...params, proof: link.code })).toBeNull()
    expect(readConnectPcParams({})).toBeNull()
  })
})

describe('phones the PC sees before they are usable', () => {
  const USB = 'List of devices attached\nemulator-5554 device\nR58N unauthorized usb:1-1 transport_id:3\nR9X device usb:1-2 model:SM_A305F device:a30\n'

  it('lists real phones only, and names one once it allowed the PC', () => {
    expect(parseUsbPhones(USB)).toEqual([
      { id: 'R58N', name: 'HP baru', state: 'unauthorized' },
      { id: 'R9X', name: 'SM A305F', state: 'online' },
    ])
  })

  it('tells the website the PC is on and which phone still waits for permission', async () => {
    const pc = await app({ onBrowser: (url) => void approveFrom(url) })
    await pc.linkComputer()
    await pc.reportWaitingUsb(await pc.saved(), 'List of devices attached\n\n')
    expect((await db.select().from(workspaceBridges))[0].lastSeenAt).toBeTruthy()
    await pc.reportWaitingUsb(await pc.saved(), 'List of devices attached\nR58N unauthorized usb:1-1\n')
    expect(await db.select().from(workspaceDevices)).toMatchObject([{ serial: 'R58N', state: 'unauthorized', name: 'HP baru' }])
  })

  it('adds a waiting phone next to working ones, and never hides the working ones', async () => {
    const ready = [{ id: 'R9X', name: 'Galaxy A30', state: 'online' as const }]
    expect((await addWaitingPhones(ready, async () => parseUsbPhones(USB))).map((phone) => phone.id)).toEqual(['R9X', 'R58N'])
    expect(await addWaitingPhones(ready, async () => Promise.reject(new Error('adb')))).toEqual(ready)
  })
})
