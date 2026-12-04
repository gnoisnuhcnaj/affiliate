import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextResponse } from 'next/server'
import { POST as inspect } from '@/app/api/automate-tools/[providerId]/inspect/route'
import { PUT } from '@/app/api/automate-tools/[providerId]/route'

const mocks = vi.hoisted(() => ({ gate: vi.fn(), db: vi.fn(), inspect: vi.fn(), save: vi.fn(), configured: vi.fn(), log: vi.fn() }))
vi.mock('@/lib/api-auth-middleware', () => ({ requirePagePermission: mocks.gate }))
vi.mock('@/db', () => ({ getDbOrThrow: mocks.db }))
vi.mock('@/lib/crypto', () => ({ credentialsSecretConfigured: mocks.configured }))
vi.mock('@/lib/activity-log', () => ({ logActivity: mocks.log }))
vi.mock('@/lib/buffer-connection', () => ({ inspectBufferConnection: mocks.inspect, saveBufferConnection: mocks.save, assertBufferScopeMutable: vi.fn(), BufferConnectionConflict: class extends Error {} }))
vi.mock('@/lib/api-automate-tools', () => ({ setEngineKey: vi.fn(), setEngineAccountName: vi.fn(), removeEngineKey: vi.fn() }))
vi.mock('@/lib/api-accounts', () => ({ credentialsUnavailableResponse: () => NextResponse.json({ error: 'configuration' }, { status: 503 }) }))
const params = { params: Promise.resolve({ providerId: 'buffer' }) }
const request = (body: unknown) => new Request('http://localhost/api/automate-tools/buffer', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

beforeEach(() => {
  vi.clearAllMocks()
  mocks.gate.mockResolvedValue({ ok: true, member: { username: 'admin' } })
  mocks.configured.mockReturnValue(true)
  mocks.db.mockResolvedValue({})
  mocks.inspect.mockResolvedValue({ organizations: [{ id: 'org', name: 'Team' }], revision: 0 })
  mocks.save.mockResolvedValue({ organizationId: 'org' })
})

describe('Buffer credential route boundary', () => {
  it('refuses non-admin inspect and save before touching credentials', async () => {
    mocks.gate.mockResolvedValue({ ok: false, response: NextResponse.json({ error: 'denied' }, { status: 403 }) })
    expect((await inspect(request({ apiKey: 'dummy' }), params)).status).toBe(403)
    expect((await PUT(request({ apiKey: 'dummy', organizationId: 'org', expectedRevision: 0 }), params)).status).toBe(403)
    expect(mocks.inspect).not.toHaveBeenCalled()
    expect(mocks.save).not.toHaveBeenCalled()
  })
  it('never accepts an unscoped Buffer key and never echoes the submitted secret', async () => {
    expect((await PUT(request({ apiKey: 'dummy' }), params)).status).toBe(409)
    expect(mocks.save).not.toHaveBeenCalled()
    const response = await PUT(request({ apiKey: 'dummy', organizationId: 'org', expectedRevision: 0 }), params)
    expect(response.status).toBe(409)
    expect(await response.text()).not.toContain('dummy')
    expect(mocks.log).not.toHaveBeenCalled()
    expect(mocks.save).not.toHaveBeenCalled()
  })
  it('does not leak provider error details from inspect or save', async () => {
    mocks.inspect.mockRejectedValue(new Error('private-secret'))
    expect(await (await inspect(request({ apiKey: 'dummy' }), params)).text()).not.toContain('private-secret')
    mocks.save.mockRejectedValue(new Error('private-secret'))
    expect(await (await PUT(request({ apiKey: 'dummy', organizationId: 'org', expectedRevision: 0 }), params)).text()).not.toContain('private-secret')
  })
})
