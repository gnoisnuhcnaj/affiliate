import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextResponse } from 'next/server'
import { GET } from '@/app/api/storage/media-audit/route'

const mocks = vi.hoisted(() => ({ gate: vi.fn(), db: vi.fn(), inventory: vi.fn(), configured: vi.fn(), probe: vi.fn() }))
vi.mock('@/lib/api-auth-middleware', () => ({ requirePagePermission: mocks.gate }))
vi.mock('@/db', () => ({ getDbOrThrow: mocks.db }))
vi.mock('@/lib/media-storage-audit', async (original) => ({ ...await original<typeof import('@/lib/media-storage-audit')>(), readMediaInventory: mocks.inventory }))
vi.mock('@/lib/r2', () => ({ objectStorageConfigured: mocks.configured, probeStorageObject: mocks.probe }))
beforeEach(() => {
  mocks.gate.mockResolvedValue({ ok: true, role: 'admin' })
  mocks.configured.mockReturnValue(true)
  mocks.db.mockResolvedValue({})
  mocks.inventory.mockResolvedValue({ objects: [{ key: 'photo.jpg', valid: true, references: [] }], warnings: [] })
  mocks.probe.mockResolvedValue({ status: 'available' })
})
afterEach(() => vi.clearAllMocks())

describe('admin media audit endpoint', () => {
  it('requires admin and does not query storage or DB for denied callers', async () => {
    for (const status of [401, 403]) {
      mocks.gate.mockResolvedValue({ ok: false, response: NextResponse.json({ error: 'denied' }, { status }) })
      expect((await GET(new Request('http://localhost/api/storage/media-audit'))).status).toBe(status)
    }
    expect(mocks.gate).toHaveBeenCalledWith('/content', 'manage')
    expect(mocks.db).not.toHaveBeenCalled()
    expect(mocks.probe).not.toHaveBeenCalled()
  })
  it('rejects unbounded pages and reports missing configuration without HEAD calls', async () => {
    expect((await GET(new Request('http://localhost/api/storage/media-audit?limit=101'))).status).toBe(400)
    mocks.configured.mockReturnValue(false)
    expect((await GET(new Request('http://localhost/api/storage/media-audit'))).status).toBe(503)
    expect(mocks.probe).not.toHaveBeenCalled()
  })
  it('refuses overlapping audits and releases the guard when the first page finishes', async () => {
    let release!: (value: { status: 'available' }) => void
    const started = new Promise<void>((resolve) => {
      mocks.probe.mockImplementationOnce(() => {
        resolve()
        return new Promise<{ status: 'available' }>((done) => { release = done })
      })
    })
    const first = GET(new Request('http://localhost/api/storage/media-audit'))
    await started
    expect((await GET(new Request('http://localhost/api/storage/media-audit'))).status).toBe(429)
    release({ status: 'available' })
    expect((await first).status).toBe(200)
    expect((await GET(new Request('http://localhost/api/storage/media-audit'))).status).toBe(200)
  })

  it('returns only non-cacheable page checks', async () => {
    const response = await GET(new Request('http://localhost/api/storage/media-audit?limit=1'))
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toMatchObject({ totalObjects: 1, summaryScope: 'page', summary: { available: 1 } })
    expect(mocks.probe).toHaveBeenCalledWith('photo.jpg')
  })
})
