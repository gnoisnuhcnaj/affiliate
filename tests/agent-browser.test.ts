import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { activeAgentGrants, handleAgentBrowserRequest } from '@/lib/agent-auth/browser'
import type { DbConnection } from '@/db'
const mock = vi.hoisted(() => ({ session: vi.fn(), transaction: vi.fn(), permission: vi.fn(), decide: vi.fn(), revoke: vi.fn() }))
vi.mock('@/lib/workspaces/session', () => ({ resolveWorkspaceSession: mock.session }))
vi.mock('@/lib/workspaces/transaction', () => ({ withWorkspaceTransaction: mock.transaction }))
vi.mock('@/lib/workspaces/access', () => ({ requireWorkspacePermission: mock.permission }))
vi.mock('@/lib/agent-auth/consent', () => ({ beginAgentConsent: vi.fn(), registerAgentClient: vi.fn(), decideAgentConsent: mock.decide }))
vi.mock('@/lib/agent-auth/delegations', () => ({ revokeAgentDelegation: mock.revoke }))
const db = {} as DbConnection
beforeEach(() => {
  vi.resetAllMocks(); vi.stubEnv('AUTH_APP_ORIGIN', 'https://example.test')
  mock.session.mockResolvedValue({ principal: { staffId: 'trusted-staff' }, context: { identityId: 'trusted-identity' } })
  mock.transaction.mockImplementation(async (_db, _p, _w, operation) => operation(db))
})
afterEach(() => { vi.restoreAllMocks() })
it('logs only a fixed stage and safe code when session resolution throws, keeping the HTTP error generic', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const secret = 'synthetic-session-secret-do-not-log'
  mock.session.mockRejectedValue(new Error(`cookie=${secret}; password=${secret}`))
  const response = await handleAgentBrowserRequest(new Request('https://example.test/api/workspaces/one/agent-access'), db, db, secret, 'one', 'https://example.test')
  expect(response.status).toBe(400)
  expect(await response.json()).toEqual({ error: 'Permintaan agent tidak tersedia' })
  expect(response.headers.get('Cache-Control')).toBe('private, no-store')
  expect(log.mock.calls).toEqual([['[agent-browser-diagnostic]', { stage: 'session', code: 'unknown' }]])
  expect(JSON.stringify(log.mock.calls)).not.toContain(secret)
  expect(mock.transaction).not.toHaveBeenCalled()
})
it.each([
  ['workspace', 0], ['devices', 1], ['clients', 2], ['grants', 3], ['approved-devices', 4],
] as const)('logs the %s query failure without leaking a wrapped database error', async (stage, failingQuery) => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const secret = 'synthetic-query-and-token-secret'
  const failure = new Error(`query with ${secret}`, { cause: Object.assign(new Error(`postgresql://user:${secret}@host/db`), { code: '42501', detail: secret, query: secret, parameters: [secret] }) })
  let query = 0
  const tx = { select: vi.fn(() => {
    const fails = query++ === failingQuery
    const chain = {
      from: () => chain, innerJoin: () => chain, where: () => chain, limit: () => chain,
      then: (resolve: (rows: unknown[]) => unknown, reject: (error: unknown) => unknown) =>
        (fails ? Promise.reject(failure) : Promise.resolve([])).then(resolve, reject),
    }
    return chain
  }) }
  mock.transaction.mockImplementation(async (_db, _p, _w, operation) => operation(tx))
  const response = await handleAgentBrowserRequest(new Request('https://example.test/api/workspaces/one/agent-access'), db, db, secret, 'one', 'https://example.test')
  expect(response.status).toBe(400)
  expect(await response.json()).toEqual({ error: 'Permintaan agent tidak tersedia' })
  expect(log.mock.calls).toEqual([['[agent-browser-diagnostic]', { stage, code: '42501' }]])
  expect(JSON.stringify(log.mock.calls)).not.toContain(secret)
})
it.each([
  ['42501', '42501'], ['42P01', '42P01'], ['42703', '42703'], ['08001', '08001'],
  ['08006', '08006'], ['53300', '53300'], ['57014', '57014'], ['40001', '40001'], ['40P01', '40P01'],
  ['23505', 'unknown'], ['42501\nsynthetic-secret', 'unknown'], [42501, 'unknown'],
] as const)('allowlists driver code %s without logging arbitrary error fields', async (code, expected) => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  mock.session.mockRejectedValue({ code, message: 'synthetic-secret', detail: 'synthetic-secret', stack: 'synthetic-secret' })
  const response = await handleAgentBrowserRequest(new Request('https://example.test/api/workspaces/one/agent-access'), db, db, 'opaque', 'one', 'https://example.test')
  expect(response.status).toBe(400)
  expect(log.mock.calls).toEqual([['[agent-browser-diagnostic]', { stage: 'session', code: expected }]])
})
it('bounds traversal of cyclic causes and ignores primitive failures', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const cyclic: { cause?: unknown } = {}
  cyclic.cause = cyclic
  for (const error of [cyclic, 'synthetic-secret', null]) {
    mock.session.mockRejectedValueOnce(error)
    const response = await handleAgentBrowserRequest(new Request('https://example.test/api/workspaces/one/agent-access'), db, db, 'opaque', 'one', 'https://example.test')
    expect(response.status).toBe(400)
  }
  expect(log.mock.calls).toEqual(Array.from({ length: 3 }, () => ['[agent-browser-diagnostic]', { stage: 'session', code: 'unknown' }]))
})
it('distinguishes a transaction completion failure from the last successful query', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const chain = { from: () => chain, innerJoin: () => chain, where: () => chain, limit: () => chain, then: (resolve: (rows: unknown[]) => unknown) => Promise.resolve([]).then(resolve) }
  mock.transaction.mockImplementation(async (_db, _p, _w, operation) => {
    await operation({ select: () => chain })
    throw { code: '40001' }
  })
  const response = await handleAgentBrowserRequest(new Request('https://example.test/api/workspaces/one/agent-access'), db, db, 'opaque', 'one', 'https://example.test')
  expect(response.status).toBe(400)
  expect(log.mock.calls).toEqual([['[agent-browser-diagnostic]', { stage: 'transaction-complete', code: '40001' }]])
})
it.each(['transaction', 'permission'] as const)('identifies a %s boundary failure before running list queries', async stage => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  mock[stage].mockRejectedValueOnce({ code: '42501', detail: 'synthetic-secret' })
  const response = await handleAgentBrowserRequest(new Request('https://example.test/api/workspaces/one/agent-access'), db, db, 'opaque', 'one', 'https://example.test')
  expect(response.status).toBe(400)
  expect(log.mock.calls).toEqual([['[agent-browser-diagnostic]', { stage, code: '42501' }]])
})
const request = (body: unknown, origin = 'https://example.test') => new Request('https://example.test/api/workspaces/one/agent-access', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
it('requires same-origin and verified opaque session before processing consent', async () => {
  expect((await handleAgentBrowserRequest(request({}, 'https://other.test'), db, db, undefined, 'one', 'https://example.test')).status).toBe(403)
  mock.session.mockResolvedValue(null)
  expect((await handleAgentBrowserRequest(request({}), db, db, undefined, 'one', 'https://example.test')).status).toBe(401)
  expect(mock.decide).not.toHaveBeenCalled()
})
it('rejects caller identity and returns only server-built callback after a consumed consent', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const body = { action: 'decide', consentId: 'synthetic', confirmation: 'a'.repeat(43), decision: 'denied' }
  expect((await handleAgentBrowserRequest(request({ ...body, principal: {} }), db, db, 'opaque', 'one', 'https://example.test')).status).toBe(400)
  mock.decide.mockResolvedValue({ decision: 'denied', redirectUri: 'http://127.0.0.1:54321/callback', state: 'synthetic', error: 'access_denied' })
  const response = await handleAgentBrowserRequest(request(body), db, db, 'opaque', 'one', 'https://example.test')
  expect(response.status).toBe(200)
  expect((await response.json()).callbackUrl).toContain('error=access_denied')
  expect(mock.decide).toHaveBeenCalledWith(db, expect.objectContaining({ staffId: 'trusted-staff' }), 'one', 'https://example.test', expect.objectContaining({ decision: 'denied' }), expect.any(Number), 'devices:read')
  expect(log).not.toHaveBeenCalled()
})
it('forwards optional expiresAt on approved consent decisions', async () => {
  const expiresAt = new Date(Date.now() + 8 * 60 * 60_000).toISOString()
  mock.decide.mockResolvedValue({ decision: 'approved', redirectUri: 'http://127.0.0.1:54321/callback', state: 'synthetic', code: `ac1_${'c'.repeat(43)}` })
  const response = await handleAgentBrowserRequest(
    request({ action: 'decide', consentId: 'synthetic', confirmation: 'a'.repeat(43), decision: 'approved', deviceIds: ['device-a'], expiresAt }),
    db, db, 'opaque', 'one', 'https://example.test', undefined, 'devices:control',
  )
  expect(response.status).toBe(200)
  expect(mock.decide).toHaveBeenCalledWith(
    db, expect.objectContaining({ staffId: 'trusted-staff' }), 'one', 'https://example.test',
    { id: 'synthetic', confirmation: 'a'.repeat(43), decision: 'approved', deviceIds: ['device-a'], expiresAt },
    expect.any(Number), 'devices:control',
  )
})
it('narrows the GET grant list to the requested scope without changing revoke eligibility', () => {
  const now = Date.now(), active = new Date(now + 60_000).toISOString(), expired = new Date(now - 1).toISOString()
  const grants = [
    { id: 'read-grant', scope: 'devices:read', revokedAt: null, expiresAt: active },
    { id: 'control-grant', scope: 'devices:control', revokedAt: null, expiresAt: active },
    { id: 'expired-control', scope: 'devices:control', revokedAt: null, expiresAt: expired },
    { id: 'revoked-control', scope: 'devices:control', revokedAt: active, expiresAt: active },
  ]
  expect(activeAgentGrants(grants, now).map(grant => grant.id)).toEqual(['read-grant', 'control-grant'])
  expect(activeAgentGrants(grants, now, 'devices:control').map(grant => grant.id)).toEqual(['control-grant'])
  expect(activeAgentGrants(grants, now, 'devices:read').map(grant => grant.id)).toEqual(['read-grant'])
})
