import { describe, expect, it, vi } from 'vitest'
import { createStaffApplicationAccess, type StaffAccessSnapshot } from '@/lib/auth/application-access'

const identityId = '00000000-0000-4000-8000-000000000001'
const otherIdentity = '00000000-0000-4000-8000-000000000002'
const scope = { organizationId: 'company-1', applicationId: 'affiliate' }
const identity = { identityId, realm: 'staff' as const }

function snapshot(applicationId = 'affiliate', principalId = 'staff-local-1'): StaffAccessSnapshot {
  return {
    identity: { id: identityId, realm: 'staff', active: true, state: 'provisioned' },
    organization: { id: scope.organizationId, active: true },
    application: { id: applicationId, active: true },
    membership: { identityId, organizationId: scope.organizationId, active: true },
    grant: { identityId, organizationId: scope.organizationId, applicationId, active: true },
    principal: { id: principalId, identityId, organizationId: scope.organizationId, applicationId, type: 'human', active: true },
  }
}

describe('staff application access preparation policy', () => {
  it('allows one staff identity in two explicitly granted apps with independent local IDs', async () => {
    for (const [applicationId, principalId] of [['affiliate', 'affiliate-staff-1'], ['konveksi', 'konveksi-staff-8']]) {
      const resolve = vi.fn().mockResolvedValue([snapshot(applicationId, principalId)])
      const access = createStaffApplicationAccess({ ...scope, applicationId }, resolve)
      expect(await access(identity)).toEqual({
        status: 'authorized', context: { identityId, organizationId: scope.organizationId, applicationId, principalId },
      })
      expect(resolve).toHaveBeenCalledWith({ ...scope, applicationId, identityId })
    }
  })

  it('denies missing and ambiguous resolutions without adopting the first result', async () => {
    for (const rows of [[], [snapshot(), snapshot()]]) {
      const access = createStaffApplicationAccess(scope, vi.fn().mockResolvedValue(rows))
      expect(await access(identity)).toEqual({ status: 'denied' })
    }
  })

  it.each(['identity', 'organization', 'application', 'membership', 'grant', 'principal'] as const)(
    'denies inactive %s', async (field) => {
      const row = snapshot()
      row[field].active = false
      expect(await createStaffApplicationAccess(scope, vi.fn().mockResolvedValue([row]))(identity)).toEqual({ status: 'denied' })
    },
  )

  it.each(['pending', 'uncertain', 'failed'] as const)('denies %s identities', async (state) => {
    const row = snapshot()
    row.identity.state = state
    expect(await createStaffApplicationAccess(scope, vi.fn().mockResolvedValue([row]))(identity)).toEqual({ status: 'denied' })
  })

  it('rejects creator login contexts before resolving staff memberships', async () => {
    const resolve = vi.fn().mockResolvedValue([snapshot()])
    expect(await createStaffApplicationAccess(scope, resolve)({ identityId, realm: 'creator' })).toEqual({ status: 'denied' })
    expect(resolve).not.toHaveBeenCalled()
  })

  it('rejects creator records and agent principals even with staff-shaped grants', async () => {
    const creator = snapshot()
    creator.identity.realm = 'creator'
    const agent = snapshot()
    agent.principal.type = 'agent'
    for (const row of [creator, agent]) {
      expect(await createStaffApplicationAccess(scope, vi.fn().mockResolvedValue([row]))(identity)).toEqual({ status: 'denied' })
    }
  })

  it('checks every identity, company, and app binding', async () => {
    const mutations: Array<(row: StaffAccessSnapshot) => void> = [
      row => { row.identity.id = otherIdentity },
      row => { row.organization.id = 'other-company' },
      row => { row.application.id = 'other-app' },
      row => { row.membership.identityId = otherIdentity },
      row => { row.membership.organizationId = 'other-company' },
      row => { row.grant.identityId = otherIdentity },
      row => { row.grant.organizationId = 'other-company' },
      row => { row.grant.applicationId = 'other-app' },
      row => { row.principal.identityId = otherIdentity },
      row => { row.principal.organizationId = 'other-company' },
      row => { row.principal.applicationId = 'other-app' },
      row => { row.principal.id = ' ' },
    ]
    for (const mutate of mutations) {
      const row = snapshot()
      mutate(row)
      expect(await createStaffApplicationAccess(scope, vi.fn().mockResolvedValue([row]))(identity)).toEqual({ status: 'denied' })
    }
  })

  it('denies invalid identity IDs without a lookup and rejects invalid server scope', async () => {
    const resolve = vi.fn()
    const access = createStaffApplicationAccess(scope, resolve)
    for (const id of ['', 'not-a-uuid', ` ${identityId}`]) {
      expect(await access({ identityId: id, realm: 'staff' })).toEqual({ status: 'denied' })
    }
    expect(resolve).not.toHaveBeenCalled()
    expect(() => createStaffApplicationAccess({ ...scope, applicationId: '' }, resolve)).toThrow()
    expect(() => createStaffApplicationAccess({ ...scope, organizationId: ' ' }, resolve)).toThrow()
  })

  it('binds scope at construction, not from client-supplied app fields or later mutations', async () => {
    const mutableScope = { ...scope }
    const resolve = vi.fn().mockResolvedValue([snapshot()])
    const access = createStaffApplicationAccess(mutableScope, resolve)
    mutableScope.applicationId = 'konveksi'
    const clientInput = { ...identity, applicationId: 'konveksi', organizationId: 'other-company', role: 'admin' }
    expect((await access(clientInput)).status).toBe('authorized')
    expect(resolve).toHaveBeenCalledWith({ ...scope, identityId })
  })

  it('reads fresh membership each call so revocation denies the next check', async () => {
    const revoked = snapshot()
    revoked.grant.active = false
    const resolve = vi.fn().mockResolvedValueOnce([snapshot()]).mockResolvedValueOnce([revoked])
    const access = createStaffApplicationAccess(scope, resolve)
    expect((await access(identity)).status).toBe('authorized')
    expect(await access(identity)).toEqual({ status: 'denied' })
    expect(resolve).toHaveBeenCalledTimes(2)
  })

  it('does not accept the same email, JWT role, or organization-admin label as an app grant', async () => {
    const row = { ...snapshot(), email: 'shared@example.test', role: 'admin', organizationRole: 'owner' }
    row.grant.active = false
    expect(await createStaffApplicationAccess(scope, vi.fn().mockResolvedValue([row]))(identity)).toEqual({ status: 'denied' })
  })

  it('returns only local access context, not authorization metadata or credentials', async () => {
    const row = {
      ...snapshot(), email: 'private@example.test', role: 'admin', organizationRole: 'owner',
      accessToken: 'synthetic-private', creatorId: 'content-attribution-only',
    }
    expect(await createStaffApplicationAccess(scope, vi.fn().mockResolvedValue([row]))(identity)).toEqual({
      status: 'authorized', context: { ...scope, identityId, principalId: 'staff-local-1' },
    })
  })

  it('sanitizes store outages without fallback', async () => {
    const resolve = vi.fn().mockRejectedValue(new Error('private connection details'))
    expect(await createStaffApplicationAccess(scope, resolve)(identity)).toEqual({ status: 'unavailable' })
    expect(resolve).toHaveBeenCalledOnce()
  })
})
