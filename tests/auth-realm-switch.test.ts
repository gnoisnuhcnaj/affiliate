import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, type NextResponse } from 'next/server'
import { POST as staffLogin } from '@/app/api/auth/login/route'
import { POST as creatorLogin } from '@/app/api/creator-space/auth/login/route'
import { POST as staffLogout } from '@/app/api/auth/logout/route'
import { POST as creatorLogout } from '@/app/api/creator-space/auth/logout/route'
import Page from '@/app/creator-space/page'
import { CREATOR_PORTAL_COOKIE } from '@/lib/creator-portal-session'
import { SESSION_COOKIE } from '@/lib/dashboard-auth'

const mocks = vi.hoisted(() => ({
  jar: new Map<string, string>(), staffLogin: vi.fn(), creatorLogin: vi.fn(), revoke: vi.fn(),
  staff: vi.fn(), creator: vi.fn(), access: vi.fn(),
}))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: (name: string) => {
  const value = mocks.jar.get(name)
  return value ? { value } : undefined
} }) }))
vi.mock('next/navigation', () => ({ redirect: (url: string) => { throw new Error(`redirect:${url}`) } }))
vi.mock('@/db', () => ({ getDbOrThrow: async () => ({}) }))
vi.mock('@/lib/auth/login-service', () => ({ loginStaff: mocks.staffLogin, loginCreator: mocks.creatorLogin }))
vi.mock('@/lib/auth/rate-limit', () => ({ reserveLoginAttempt: async () => true }))
vi.mock('@/lib/auth/runtime', () => ({
  normalizeLoginIdentifier: (value: string) => value.trim().toLowerCase(),
  resolveStaffToken: async () => ({ id: 'staff', role: 'viewer', pagePermissions: { '/creator-space': 'view' } }),
  logoutProviderSession: mocks.revoke,
}))
vi.mock('@/lib/creator-portal-auth', () => ({ requireCreatorPortal: mocks.creator, checkCreatorPortalOrigin: () => null }))
vi.mock('@/lib/api-auth-middleware', () => ({ requirePagePermission: mocks.staff }))
vi.mock('@/lib/page-access', () => ({ requirePageAccess: mocks.access }))
vi.mock('@/components/creator-space-portal', () => ({ CreatorSpacePortal: () => null }))
vi.mock('@/components/creator-space-review-panel', () => ({ CreatorSpaceReviewPanel: () => null }))
vi.mock('@/app/(app)/layout', () => ({ default: () => null }))

const staffToken = `sb1_${'s'.repeat(43)}`
const creatorToken = `sb1_${'c'.repeat(43)}`
function request(path: string) {
  return new NextRequest(`https://affiliate.example.test${path}`, {
    method: 'POST', headers: { origin: 'https://affiliate.example.test', 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'user', password: 'synthetic-password' }),
  })
}
function applyCookies(response: NextResponse) {
  for (const cookie of response.cookies.getAll()) {
    if (cookie.maxAge === 0) mocks.jar.delete(cookie.name)
    else mocks.jar.set(cookie.name, cookie.value)
  }
}
beforeEach(() => {
  vi.resetAllMocks()
  mocks.jar.clear()
  vi.stubEnv('SESSION_SECRET', 'synthetic-session-secret')
  vi.stubEnv('AUTH_APP_ORIGIN', 'https://affiliate.example.test')
  vi.stubEnv('NODE_ENV', 'production')
  const expiresAt = new Date(Date.now() + 3600_000).toISOString()
  mocks.staffLogin.mockResolvedValue({ status: 'authenticated', token: staffToken, expiresAt })
  mocks.creatorLogin.mockResolvedValue({ status: 'authenticated', token: creatorToken, expiresAt })
  mocks.creator.mockImplementation(async () => mocks.jar.has(CREATOR_PORTAL_COOKIE)
    ? { ok: true, identity: { id: 'creator', name: 'Creator' } } : { ok: false })
  mocks.staff.mockImplementation(async () => mocks.jar.has(SESSION_COOKIE)
    ? { ok: true, member: { id: 'staff', role: 'viewer', pagePermissions: { '/creator-space': 'view' } } } : { ok: false })
})
afterEach(() => vi.unstubAllEnvs())

describe('browser authentication realm switching', () => {
  it('shows staff review after Creator login, dashboard logout, and staff login', async () => {
    applyCookies(await creatorLogin(request('/api/creator-space/auth/login')))
    await Page({ searchParams: Promise.resolve({}) })
    expect(mocks.staff).not.toHaveBeenCalled()
    applyCookies(await staffLogout(request('/api/auth/logout')))
    applyCookies(await staffLogin(request('/api/auth/login?next=/creator-space')))
    mocks.staff.mockClear()
    const page = await Page({ searchParams: Promise.resolve({}) })
    expect(mocks.staff).toHaveBeenCalledWith('/creator-space', 'view')
    expect(page.props.children.props.preferenceUserId).toBe('staff:staff')
    expect(mocks.jar.has(CREATOR_PORTAL_COOKIE)).toBe(false)
  })

  it('replaces a leftover Creator cookie on successful staff login even without logout', async () => {
    mocks.jar.set(CREATOR_PORTAL_COOKIE, creatorToken)
    applyCookies(await staffLogin(request('/api/auth/login')))
    expect(mocks.jar.get(SESSION_COOKIE)).toBe(staffToken)
    expect(mocks.jar.has(CREATOR_PORTAL_COOKIE)).toBe(false)
  })

  it('replaces a leftover staff cookie on successful Creator login', async () => {
    mocks.jar.set(SESSION_COOKIE, staffToken)
    applyCookies(await creatorLogin(request('/api/creator-space/auth/login')))
    expect(mocks.jar.get(CREATOR_PORTAL_COOKIE)).toBe(creatorToken)
    expect(mocks.jar.has(SESSION_COOKIE)).toBe(false)
  })

  it.each([
    ['staff', staffLogout, '/api/auth/logout'],
    ['creator', creatorLogout, '/api/creator-space/auth/logout'],
  ] as const)('%s logout clears and revokes both realms left in the browser', async (_realm, logout, path) => {
    mocks.jar.set(SESSION_COOKIE, staffToken)
    mocks.jar.set(CREATOR_PORTAL_COOKIE, creatorToken)
    const response = await logout(request(path))
    expect(response.status).toBe(200)
    applyCookies(response)
    expect(mocks.jar.has(SESSION_COOKIE)).toBe(false)
    expect(mocks.jar.has(CREATOR_PORTAL_COOKIE)).toBe(false)
    expect(mocks.revoke).toHaveBeenCalledWith({}, staffToken, 'staff')
    expect(mocks.revoke).toHaveBeenCalledWith({}, creatorToken, 'creator')
  })

  it.each([
    ['staff', staffLogout, '/api/auth/logout'],
    ['creator', creatorLogout, '/api/creator-space/auth/logout'],
  ] as const)('%s logout reports a revocation failure instead of claiming success', async (_realm, logout, path) => {
    mocks.jar.set(SESSION_COOKIE, staffToken)
    mocks.jar.set(CREATOR_PORTAL_COOKIE, creatorToken)
    mocks.revoke.mockRejectedValueOnce(new Error('database unavailable'))
    const response = await logout(request(path))
    expect(response.status).toBe(503)
    expect(response.cookies.getAll()).toEqual([])
    expect(await response.json()).toEqual({ error: 'Logout belum tersimpan; coba lagi' })
  })

  it('does not replace the current staff session when Creator authentication fails', async () => {
    mocks.jar.set(SESSION_COOKIE, staffToken)
    mocks.creatorLogin.mockResolvedValue({ status: 'invalid_credentials' })
    const response = await creatorLogin(request('/api/creator-space/auth/login'))
    expect(response.status).toBe(401)
    applyCookies(response)
    expect(mocks.jar.get(SESSION_COOKIE)).toBe(staffToken)
  })

  it('does not replace the current Creator session when staff authentication fails', async () => {
    mocks.jar.set(CREATOR_PORTAL_COOKIE, creatorToken)
    mocks.staffLogin.mockResolvedValue({ status: 'unavailable' })
    const response = await staffLogin(request('/api/auth/login'))
    expect(response.status).toBe(503)
    applyCookies(response)
    expect(mocks.jar.get(CREATOR_PORTAL_COOKIE)).toBe(creatorToken)
  })
})
