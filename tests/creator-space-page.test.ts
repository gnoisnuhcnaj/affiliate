import { beforeEach, describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ freelancer: vi.fn(), staff: vi.fn(), access: vi.fn(), db: vi.fn(), cookie: vi.fn() }))
vi.mock('next/navigation', () => ({ redirect: (url: string) => { throw new Error(`redirect:${url}`) } }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: mocks.cookie }) }))
vi.mock('@/lib/creator-portal-auth', () => ({ requireCreatorPortal: mocks.freelancer }))
vi.mock('@/lib/api-auth-middleware', () => ({ requirePagePermission: mocks.staff }))
vi.mock('@/lib/page-access', () => ({ requirePageAccess: mocks.access }))
vi.mock('@/db', () => ({ getDbOrThrow: mocks.db }))
vi.mock('@/components/creator-space-portal', () => ({ CreatorSpacePortal: () => null }))
vi.mock('@/components/creator-space-review-panel', () => ({ CreatorSpaceReviewPanel: () => null }))
vi.mock('@/app/(app)/layout', () => ({ default: () => null }))
import Page from '@/app/creator-space/page'
beforeEach(() => { vi.clearAllMocks(); mocks.cookie.mockReturnValue(undefined) })
describe('unified Creator Space page', () => {
  it('never evaluates staff fallback for a valid freelancer', async () => {
    mocks.freelancer.mockResolvedValue({ ok: true, identity: { name: 'Creator' } })
    await Page({ searchParams: Promise.resolve({}) })
    expect(mocks.staff).not.toHaveBeenCalled()
    expect(mocks.db).not.toHaveBeenCalled()
  })
  it('serves staff review only after the page View gate and canonical grant', async () => {
    mocks.freelancer.mockResolvedValue({ ok: false })
    mocks.staff.mockResolvedValue({ ok: true, role: 'editor', member: { id: 'staff-demo', role: 'viewer', pagePermissions: { '/creator-space': 'view' } } })
    await Page({ searchParams: Promise.resolve({}) })
    expect(mocks.staff).toHaveBeenCalledWith('/creator-space', 'view')
    expect(mocks.access).toHaveBeenCalledWith('/creator-space')
    expect(mocks.db).toHaveBeenCalledTimes(1)
  })
  it('requires authentication even when development preview is requested', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    mocks.freelancer.mockResolvedValue({ ok: false })
    mocks.staff.mockResolvedValue({ ok: false })
    try {
      await expect(Page({ searchParams: Promise.resolve({ preview: '1' }) })).rejects.toThrow('redirect:/creator-space/login')
      expect(mocks.db).not.toHaveBeenCalled()
    } finally { vi.unstubAllEnvs() }
  })
  it('does not turn an expired freelancer cookie into development admin fallback', async () => {
    mocks.cookie.mockImplementation((name: string) => name === 'freelance_session' ? { value: 'expired' } : undefined)
    mocks.freelancer.mockResolvedValue({ ok: false })
    await expect(Page({ searchParams: Promise.resolve({}) })).rejects.toThrow('redirect:/creator-space/login')
    expect(mocks.staff).not.toHaveBeenCalled()
  })
  it('prioritizes an explicit active staff session cookie over a leftover creator cookie', async () => {
    vi.stubEnv('SESSION_SECRET', 'test-session-secret-with-at-least-32-chars')
    try {
      mocks.cookie.mockImplementation((name: string) =>
        name === 'dash_session' ? { value: 'staff-token' } : name === 'freelance_session' ? { value: 'leftover-creator' } : undefined
      )
      mocks.freelancer.mockResolvedValue({ ok: true, identity: { id: 'c1', name: 'Leftover Creator' } })
      mocks.staff.mockResolvedValue({ ok: true, role: 'editor', member: { id: 'staff-demo', role: 'viewer', pagePermissions: { '/creator-space': 'view' } } })
      await Page({ searchParams: Promise.resolve({}) })
      expect(mocks.staff).toHaveBeenCalledWith('/creator-space', 'view')
      expect(mocks.freelancer).not.toHaveBeenCalled()
      expect(mocks.db).toHaveBeenCalledTimes(1)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('keeps an authenticated staff member without Creator Space permission signed in via page access fallback instead of redirecting to Creator login', async () => {
    vi.stubEnv('SESSION_SECRET', 'test-session-secret-with-at-least-32-chars')
    try {
      mocks.cookie.mockImplementation((name: string) =>
        name === 'dash_session' ? { value: 'staff-token' } : undefined
      )
      mocks.freelancer.mockResolvedValue({ ok: false, response: new Response(null, { status: 401 }) })
      mocks.staff.mockResolvedValue({ ok: false, response: new Response(null, { status: 403 }) })
      mocks.access.mockImplementation(async () => { throw new Error('redirect:/content') })
      await expect(Page({ searchParams: Promise.resolve({}) })).rejects.toThrow('redirect:/content')
      expect(mocks.access).toHaveBeenCalledWith('/creator-space')
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('redirects an expired staff-only cookie to staff login instead of creator login', async () => {
    vi.stubEnv('SESSION_SECRET', 'test-session-secret-with-at-least-32-chars')
    try {
      mocks.cookie.mockImplementation((name: string) =>
        name === 'dash_session' ? { value: 'expired-staff-token' } : undefined
      )
      mocks.freelancer.mockResolvedValue({ ok: false, response: new Response(null, { status: 401 }) })
      mocks.staff.mockResolvedValue({ ok: false, response: new Response(null, { status: 401 }) })
      await expect(Page({ searchParams: Promise.resolve({}) })).rejects.toThrow('redirect:/login?next=/creator-space')
    } finally {
      vi.unstubAllEnvs()
    }
  })
})
