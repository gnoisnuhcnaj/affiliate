import { afterEach, describe, expect, it, vi } from 'vitest'

const spies = vi.hoisted(() => ({ pglite: vi.fn(), lock: vi.fn() }))
vi.mock('@electric-sql/pglite', () => ({ PGlite: spies.pglite }))
vi.mock('@/lib/db-lock', () => ({ acquireDbLock: spies.lock, lockConflictMessage: vi.fn() }))

afterEach(() => {
  vi.unstubAllEnvs()
  vi.clearAllMocks()
  const state = globalThis as typeof globalThis & { dbPromise?: Promise<unknown> }
  delete state.dbPromise
})

describe('production database configuration', () => {
  it('rejects a missing URL before acquiring a local database lock', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('DATABASE_URL', '')
    vi.stubEnv('NEXT_PHASE', '')
    const { getDbOrThrow } = await import('@/db')
    await expect(getDbOrThrow()).rejects.toThrow(/DATABASE_URL/)
    expect(spies.lock).not.toHaveBeenCalled()
    expect(spies.pglite).not.toHaveBeenCalled()
  })

  it('skips initialization during the production build phase', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('DATABASE_URL', '')
    vi.stubEnv('NEXT_PHASE', 'phase-production-build')
    const { getDb } = await import('@/db')
    expect(await getDb()).toBeNull()
    expect(spies.lock).not.toHaveBeenCalled()
    expect(spies.pglite).not.toHaveBeenCalled()
  })
})
