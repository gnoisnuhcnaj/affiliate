import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { DbConnection } from '@/db'
const mock = vi.hoisted(() => ({ session: vi.fn(), transaction: vi.fn(), permission: vi.fn(), create: vi.fn(), approve: vi.fn(), revoke: vi.fn(), select: vi.fn(), budget: vi.fn(), founder: vi.fn() }))
vi.mock('@/lib/workspaces/session', () => ({ resolveWorkspaceSession: mock.session }))
vi.mock('@/lib/workspaces/transaction', () => ({ withWorkspaceTransaction: mock.transaction }))
vi.mock('@/lib/workspaces/access', () => ({ requireWorkspacePermission: mock.permission }))
vi.mock('@/lib/workspaces/bridge-credentials', () => ({ createWorkspaceBridge: mock.create, approveWorkspaceBridgeLink: mock.approve, revokeWorkspaceBridge: mock.revoke }))
vi.mock('@/lib/agent-auth/inventory-pairing-budget', () => ({ reserveInventoryPairing: mock.budget }))
vi.mock('@/lib/api-team', () => ({ getActiveStaffMember: mock.founder }))
import { handleInternalInventoryConnections } from '@/lib/agent-auth/internal-inventory-browser'
const db = { select: mock.select } as unknown as DbConnection
const binding = { workspaceId: 'office', organizationId: 'company', applicationId: 'affiliate', origin: 'https://example.test' }
const principal = { staffId: 'trusted-staff', issuer: 'https://auth.example.test/auth/v1' }
const req = (body?: unknown, origin = binding.origin) => new Request(`${binding.origin}/api/internal-inventory/connections`, body === undefined ? {} : { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const run = (request: Request, cookie: string | undefined = 'opaque') => handleInternalInventoryConnections(request, db, db, cookie, binding)
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('AUTH_APP_ORIGIN', binding.origin)
  mock.budget.mockResolvedValue(true)
  mock.founder.mockResolvedValue({ type: 'human', accountLevel: 'founder', role: 'admin' })
  mock.session.mockResolvedValue({ principal, context: binding })
  mock.transaction.mockImplementation(async (_db, _p, _w, operation) => operation(db))
})
afterEach(() => vi.unstubAllEnvs())
it('requires same-origin mutation and a fresh verified session before bridge operations', async () => {
  expect((await run(req({ action: 'create', name: 'Office' }, 'https://other.test'))).status).toBe(403)
  expect((await handleInternalInventoryConnections(req({ action: 'create', name: 'Office' }), db, db, undefined, binding)).status).toBe(401)
  expect(mock.create).not.toHaveBeenCalled()
})
it('creates once using only the server-bound workspace and returns connector-compatible pairing', async () => {
  mock.create.mockResolvedValue({ id: 'a'.repeat(21), hostId: 'private-host', code: `wpair_${'b'.repeat(32)}`, expiresAt: '2026-11-27T00:00:00Z' })
  const response = await run(req({ action: 'create', name: 'Office' }))
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ pairing: { origin: binding.origin, bridgeId: 'a'.repeat(21), code: `wpair_${'b'.repeat(32)}` }, expiresAt: '2026-11-27T00:00:00Z' })
  expect(mock.session).toHaveBeenCalledWith(db, 'opaque', 'office')
  expect(mock.founder).toHaveBeenCalledWith(db, principal.staffId)
  expect(mock.permission).toHaveBeenCalledWith(db, principal, 'office', '/accounts', 'manage')
  expect(mock.create).toHaveBeenCalledWith(db, principal, 'office', 'Office')
  expect(response.headers.get('cache-control')).toContain('no-store')
})
it('rejects caller-supplied identity/workspace and denies users without manage permission', async () => {
  expect((await run(req({ action: 'create', name: 'Office', workspaceId: 'other' }))).status).toBe(400)
  expect((await run(req({ action: 'create', name: 'Office', principal: {} }))).status).toBe(400)
  mock.permission.mockRejectedValue(new Error('forbidden'))
  expect((await run(req({ action: 'create', name: 'Office' })))).toHaveProperty('status', 400)
  expect(mock.create).not.toHaveBeenCalled()
})
it('approves a PC that asked from its own app, once, without counting a repeated click', async () => {
  const link = { bridgeId: 'c'.repeat(21), proof: 'd'.repeat(64), name: 'PC-KANTOR' }
  let known: { id: string }[] = []
  mock.select.mockImplementation(() => ({ from: () => ({ where: () => ({ limit: async () => known }) }) }))
  expect(await (await run(req({ action: 'link', ...link }))).json()).toEqual({ linked: true })
  expect(mock.approve).toHaveBeenCalledWith(db, principal, 'office', link)
  known = [{ id: link.bridgeId }]
  mock.budget.mockResolvedValue(false)
  expect((await run(req({ action: 'link', ...link }))).status).toBe(200)
  known = []
  expect((await run(req({ action: 'link', ...link }))).status).toBe(429)
  expect((await run(req({ action: 'link', ...link, proof: 'wpair_secret' }))).status).toBe(400)
})
it('requires session on reads and never falls back to an owner principal', async () => {
  mock.session.mockResolvedValue(null)
  expect((await run(req())).status).toBe(401)
  expect(mock.transaction).not.toHaveBeenCalled()
})
it('revokes using the existing fencing implementation in the server-bound workspace', async () => {
  const bridgeId = 'a'.repeat(21)
  const response = await run(req({ action: 'revoke', bridgeId }))
  expect(await response.json()).toEqual({ revoked: true })
  expect(mock.revoke).toHaveBeenCalledWith(db, principal, 'office', bridgeId)
})
it('returns retryable rate rejection without allocating a pairing when durable budget is exhausted', async () => {
  mock.budget.mockResolvedValue(false)
  const response = await run(req({ action: 'create', name: 'Office' }))
  expect(response.status).toBe(429)
  expect(response.headers.get('retry-after')).toBe('60')
  expect(mock.create).not.toHaveBeenCalled()
})
it('denies connection list/create/revoke to an Accounts manager who is not a company Founder', async () => {
  mock.founder.mockResolvedValue({ type: 'human', accountLevel: 'admin', role: 'admin', canManageDeviceConnections: false })
  for (const request of [req(), req({ action: 'create', name: 'Admin PC' }), req({ action: 'revoke', bridgeId: 'a'.repeat(21) })]) {
    expect((await run(request)).status).toBe(403)
  }
  expect(mock.create).not.toHaveBeenCalled()
  expect(mock.revoke).not.toHaveBeenCalled()
  expect(mock.budget).not.toHaveBeenCalled()
  expect(mock.select).not.toHaveBeenCalled()
  expect(mock.founder).toHaveBeenCalledWith(db, principal.staffId)
})
it('allows a selected Admin only within the configured scope', async () => {
  mock.founder.mockResolvedValue({ type: 'human', accountLevel: 'admin', role: 'viewer', canManageDeviceConnections: true })
  const revoke = () => req({ action: 'revoke', bridgeId: 'a'.repeat(21) })
  expect((await run(revoke())).status).toBe(200)
  mock.session.mockResolvedValue({ principal, context: { ...binding, organizationId: 'other' } })
  expect((await run(revoke())).status).toBe(403)
  expect(mock.revoke).toHaveBeenCalledTimes(1)
})
it('lists only projected bridge/device status and never hash columns', async () => {
  const limit = vi.fn().mockResolvedValueOnce([{ id: 'a'.repeat(21), name: 'Office', paired: true }]).mockResolvedValueOnce([{ id: 'device', bridgeId: 'a'.repeat(21), name: 'Android', state: 'online', lastSeenAt: '2026-11-26T00:00:00Z' }])
  mock.select.mockReturnValue({ from: () => ({ where: () => ({ orderBy: () => ({ limit }) }) }) })
  const response = await run(req())
  expect(response.status).toBe(200)
  expect((await response.json()).connections[0].devices[0].name).toBe('Android')
  for (const [projection] of mock.select.mock.calls) {
    expect(projection).not.toHaveProperty('credentialHash')
    expect(projection).not.toHaveProperty('pairingHash')
    expect(projection).not.toHaveProperty('serial')
  }
})
