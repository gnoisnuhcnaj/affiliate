import { afterEach, describe, expect, it, vi } from 'vitest'
import { requireDashboardSession, requirePageAccess } from '@/lib/page-access'
import { DEV_MEMBER } from '@/lib/api-auth-middleware'

const gate = vi.hoisted(() => ({ resolve: vi.fn(), redirect: vi.fn((path: string) => { throw new Error(`redirect:${path}`) }) }))
vi.mock('@/lib/api-auth-middleware', () => ({ resolveSessionMember: gate.resolve, DEV_MEMBER: { id: 'dev', name: 'Dev', type: 'human', status: 'active', notes: null, createdAt: '', username: null, role: 'admin', allowedPages: null } }))
vi.mock('next/navigation', () => ({ redirect: gate.redirect }))
afterEach(() => vi.clearAllMocks())

describe('page access routing', () => {
  it('authenticates the shell even when Overview is hidden', async () => {
    const member = { ...DEV_MEMBER, pagePermissions: { '/content': 'view' as const } }
    gate.resolve.mockResolvedValue({ member, response: null })
    expect(await requireDashboardSession()).toEqual(member)
    await expect(requirePageAccess('/content')).resolves.toBeUndefined()
  })
  it('redirects a hidden Overview to the first visible page, not back to itself', async () => {
    gate.resolve.mockResolvedValue({ member: { ...DEV_MEMBER, pagePermissions: { '/content': 'view' } }, response: null })
    await expect(requirePageAccess('overview')).rejects.toThrow('redirect:/content')
  })
  it('fails closed when an invalid existing matrix has no visible page', async () => {
    gate.resolve.mockResolvedValue({ member: { ...DEV_MEMBER, pagePermissions: {} }, response: null })
    await expect(requirePageAccess('/')).rejects.toThrow('redirect:/access-denied')
  })
})
