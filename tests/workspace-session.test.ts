import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveWorkspaceSession } from '@/lib/workspaces/session'
const mocks = vi.hoisted(() => ({ provider: vi.fn(), context: vi.fn() }))
vi.mock('@/lib/auth/runtime', () => ({ resolveProviderSession: mocks.provider }))
vi.mock('@/lib/workspaces/context', () => ({ resolveWorkspaceContext: mocks.context }))
const token = `sb1_${'x'.repeat(43)}`
const session = { identityId: 'identity', subject: '00000000-0000-4000-8000-000000000001', mapping: { id: 'mapping', realm: 'staff', staffId: 'staff', organizationId: 'org', applicationId: 'affiliate' }, envelope: { issuer: 'https://auth.example.test/auth/v1', applicationId: 'affiliate', organizationId: 'org', accessToken: 'must-not-expose', refreshToken: 'must-not-expose-either' } }
const context = { workspaceId: 'workspace', organizationId: 'org', applicationId: 'affiliate', identityId: 'identity', staffId: 'staff', mappingId: 'mapping' }
beforeEach(() => { vi.resetAllMocks(); mocks.provider.mockResolvedValue(session); mocks.context.mockResolvedValue(context) })
describe('verified session to workspace seam', () => {
  it('rejects legacy/dev tokens and revoked provider sessions without workspace fallback', async () => {
    expect(await resolveWorkspaceSession({} as Parameters<typeof resolveWorkspaceSession>[0], 'legacy', 'workspace')).toBeNull()
    expect(mocks.provider).not.toHaveBeenCalled()
    mocks.provider.mockResolvedValue(null)
    expect(await resolveWorkspaceSession({} as Parameters<typeof resolveWorkspaceSession>[0], token, 'workspace')).toBeNull()
    expect(mocks.context).not.toHaveBeenCalled()
  })
  it('derives principal from provider-verified session and strips all credentials', async () => {
    const db = {} as Parameters<typeof resolveWorkspaceSession>[0]
    const result = await resolveWorkspaceSession(db, token, 'workspace')
    expect(mocks.provider).toHaveBeenCalledWith(db, token, 'staff')
    expect(mocks.context).toHaveBeenCalledWith(db, { identityId: 'identity', issuer: session.envelope.issuer, subject: session.subject, staffId: 'staff', applicationId: 'affiliate', realm: 'staff' }, 'workspace')
    expect(result?.context).toEqual(context)
    expect(JSON.stringify(result)).not.toContain('must-not-expose')
    expect(JSON.stringify(result)).not.toContain(token)
  })
  it('rejects a workspace context resolved through a different organization or principal mapping', async () => {
    for (const change of [{ organizationId: 'other-org' }, { mappingId: 'other-mapping' }, { applicationId: 'other-app' }]) {
      mocks.context.mockResolvedValue({ ...context, ...change })
      expect(await resolveWorkspaceSession({} as Parameters<typeof resolveWorkspaceSession>[0], token, 'workspace')).toBeNull()
    }
  })
})
