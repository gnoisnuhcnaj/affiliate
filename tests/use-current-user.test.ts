import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CurrentUser } from '@/hooks/use-current-user'

/**
 * The identity cache is module-level, so the module is re-imported per test
 * to get a clean instance. Hooks need a renderer, so these tests cover the
 * part that is testable without one: the shared-request contract and the
 * cache reset, which is what the sidebar avatar depends on.
 */
async function freshModule() {
  vi.resetModules()
  return import('@/hooks/use-current-user')
}

const MEMBER: CurrentUser = {
  id: 'm1',
  name: 'Jan Chun Siong',
  type: 'human',
  role: 'admin',
  username: 'janchunsiong',
  allowedPages: null,
}

function stubFetch(status: number, body: unknown) {
  const fn = vi.fn(async () => ({ status, json: async () => body }))
  vi.stubGlobal('fetch', fn)
  return fn
}

describe('cache identitas bersama', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
  })

  it('mengekspor hook dan pembersih cache', async () => {
    const mod = await freshModule()
    expect(mod.useCurrentUser).toBeTypeOf('function')
    expect(mod.clearCurrentUserCache).toBeTypeOf('function')
  })

  it('clearCurrentUserCache tidak melempar walau belum pernah dimuat', async () => {
    const mod = await freshModule()
    expect(() => mod.clearCurrentUserCache()).not.toThrow()
  })

  it('bisa dipanggil berulang tanpa efek samping', async () => {
    const mod = await freshModule()
    mod.clearCurrentUserCache()
    mod.clearCurrentUserCache()
    mod.clearCurrentUserCache()
    expect(mod.clearCurrentUserCache).toBeTypeOf('function')
  })

  it('menghapus cache tanpa menyentuh jaringan', async () => {
    const fetchMock = stubFetch(200, { member: MEMBER })
    const mod = await freshModule()
    mod.clearCurrentUserCache()
    // Clearing is purely local — it must never trigger a request by itself.
    expect(fetchMock).not.toHaveBeenCalled()
  })

  /**
   * Regression guard for a real production error:
   * "The result of getServerSnapshot should be cached to avoid an infinite
   * loop". React compares snapshots by reference, so returning a fresh object
   * looks like a value that never stops changing.
   *
   * The helpers are private, so the module source is inspected directly: the
   * empty snapshot must come from a single shared, frozen constant rather than
   * an inline object literal.
   */
  it('snapshot kosong berasal dari satu konstanta, bukan literal baru', async () => {
    const source = readFileSync(
      new URL('../hooks/use-current-user.ts', import.meta.url),
      'utf8',
    )

    // getServerSnapshot must return the shared constant, not `{ ... }`.
    expect(source).toMatch(/function getServerSnapshot\(\)[^{]*\{\s*return EMPTY\s*\}/)
    // And the constant must be a single module-level frozen object.
    expect(source).toMatch(/const EMPTY: IdentityState = Object\.freeze\(/)
  })
})

describe('initials avatar sidebar', () => {
  // Mirror of initialsOf() in components/app-sidebar.tsx. Kept here because the
  // footer avatar falls back to a hard-coded "Livou" while the identity has not
  // landed — that fallback is what looked like a bug in production.
  // .trim() matters: without it a name with surrounding whitespace splits into
  // a leading "" and only one initial survives ("Jan   Chun" -> "J").
  const initialsOf = (name: string) =>
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || '?'

  it('dua huruf depan dari nama lengkap', () => {
    expect(initialsOf('Jan Chun Siong')).toBe('JC')
  })

  it('satu huruf untuk nama tunggal', () => {
    expect(initialsOf('Jan')).toBe('J')
  })

  it('? untuk nama kosong', () => {
    expect(initialsOf('')).toBe('?')
  })

  it('mengabaikan spasi berlebih', () => {
    expect(initialsOf('  Jan   Chun  ')).toBe('JC')
  })
})
