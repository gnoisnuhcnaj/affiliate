import { beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { iamApplications, iamGrants, iamIdentities, iamMemberships, iamOrganizations, iamPrincipalMappings, iamSessions, teamMembers } from '@/db/schema'
import { createOpaqueSession, hashSessionToken, readOpaqueSession, revokeOpaqueSession } from '@/lib/auth/session-store'
import { refreshOpaqueSession } from '@/lib/auth/session-refresh'

let db: Awaited<ReturnType<typeof createTestDb>>
const issuer = 'https://auth.example.test/auth/v1'
const subject = '00000000-0000-4000-8000-000000000001'
const scope = { organizationId: 'org', applicationId: 'affiliate', realm: 'staff' as const, issuer }
const oldTokens = { accessToken: 'old-access', refreshToken: 'old-refresh', accessExpiresAt: new Date(0).toISOString() }
const newTokens = { accessToken: 'new-access', refreshToken: 'new-refresh', accessExpiresAt: new Date(Date.now() + 3600_000).toISOString() }

beforeEach(async () => {
  vi.stubEnv('CREDENTIALS_SECRET', 'synthetic-test-only-encryption-key')
  db = await createTestDb()
  await db.insert(teamMembers).values({ id: 'member', name: 'Staff' })
  await db.insert(iamOrganizations).values({ id: 'org', name: 'Company' })
  await db.insert(iamApplications).values({ id: 'affiliate', name: 'Affiliate' })
  await db.insert(iamIdentities).values({ id: 'identity', issuer, subject, realm: 'staff', username: 'staff', email: 'staff@example.test', state: 'provisioned' })
  await db.insert(iamMemberships).values({ organizationId: 'org', identityId: 'identity' })
  await db.insert(iamGrants).values({ organizationId: 'org', applicationId: 'affiliate', identityId: 'identity' })
  await db.insert(iamPrincipalMappings).values({ id: 'mapping', organizationId: 'org', applicationId: 'affiliate', identityId: 'identity', realm: 'staff', staffId: 'member' })
})

describe('serialized opaque session refresh', () => {
  it('lets a waiting request observe the refresh winner without reusing its token', async () => {
    const session = await createOpaqueSession(db, { mappingId: 'mapping', identityRevision: 1, ...oldTokens })
    let release: (() => void) | undefined
    let entered: (() => void) | undefined
    const started = new Promise<void>((resolve) => { entered = resolve })
    const blocked = new Promise<void>((resolve) => { release = resolve })
    const refresh = vi.fn(async () => { entered?.(); await blocked; return { ...newTokens, subject } })
    const winner = refreshOpaqueSession(db, session.token, scope, refresh)
    await started
    const follower = refreshOpaqueSession(db, session.token, scope, refresh, async () => { release?.(); await winner })
    expect(await follower).not.toBeNull()
    expect(await winner).not.toBeNull()
    expect(refresh).toHaveBeenCalledOnce()
    expect((await readOpaqueSession(db, session.token, scope))?.row.expiresAt).toBe(session.expiresAt)
  })

  it('rotates encrypted tokens under a versioned lease', async () => {
    const session = await createOpaqueSession(db, { mappingId: 'mapping', identityRevision: 1, ...oldTokens })
    const refresh = vi.fn().mockResolvedValue({ ...newTokens, subject })
    const result = await refreshOpaqueSession(db, session.token, scope, refresh)
    expect(result?.envelope.refreshToken).toBe('new-refresh')
    expect(refresh).toHaveBeenCalledExactlyOnceWith('old-refresh')
    expect(result?.row.version).toBe(2)
    expect(result?.row.refreshLease).toBeNull()
  })

  it('rejects a downgrade of a verified MFA session during refresh', async () => {
    const session = await createOpaqueSession(db, { mappingId: 'mapping', identityRevision: 1, ...oldTokens, assuranceLevel: 'aal2' })
    const refresh = vi.fn().mockResolvedValue({ ...newTokens, subject, assuranceLevel: 'aal1' })
    expect(await refreshOpaqueSession(db, session.token, scope, refresh)).toBeNull()
    expect(await readOpaqueSession(db, session.token, scope)).toBeNull()
  })

  it('allows only one provider exchange for actual concurrent refresh calls', async () => {
    const session = await createOpaqueSession(db, { mappingId: 'mapping', identityRevision: 1, ...oldTokens })
    const refresh = vi.fn().mockResolvedValue({ ...newTokens, subject })
    const results = await Promise.all([
      refreshOpaqueSession(db, session.token, scope, refresh),
      refreshOpaqueSession(db, session.token, scope, refresh),
    ])
    expect(results.every(Boolean)).toBe(true)
    expect(refresh).toHaveBeenCalledOnce()
    expect((await readOpaqueSession(db, session.token, scope))?.envelope.refreshToken).toBe('new-refresh')
  })

  it('does not refresh fresh access tokens', async () => {
    const session = await createOpaqueSession(db, { mappingId: 'mapping', identityRevision: 1, ...newTokens })
    const refresh = vi.fn()
    expect(await refreshOpaqueSession(db, session.token, scope, refresh)).not.toBeNull()
    expect(refresh).not.toHaveBeenCalled()
  })

  it('does not issue a second exchange while another worker holds the lease', async () => {
    const session = await createOpaqueSession(db, { mappingId: 'mapping', identityRevision: 1, ...oldTokens })
    await db.update(iamSessions).set({ refreshLease: 'other-worker', refreshLeaseExpiresAt: new Date(Date.now() + 30_000).toISOString() })
    const refresh = vi.fn()
    expect(await refreshOpaqueSession(db, session.token, scope, refresh, async () => {})).toBeNull()
    expect(refresh).not.toHaveBeenCalled()
    expect((await readOpaqueSession(db, session.token, scope))?.row.revokedAt).toBeNull()
  })

  it('requires reauthentication after an abandoned refresh lease', async () => {
    const session = await createOpaqueSession(db, { mappingId: 'mapping', identityRevision: 1, ...oldTokens })
    await db.update(iamSessions).set({ refreshLease: 'crashed-worker', refreshLeaseExpiresAt: new Date(0).toISOString() })
    const refresh = vi.fn()
    expect(await refreshOpaqueSession(db, session.token, scope, refresh)).toBeNull()
    expect(refresh).not.toHaveBeenCalled()
    expect(await readOpaqueSession(db, session.token, scope)).toBeNull()
  })

  it('never revives a logged-out session when a refresh arrives late', async () => {
    const session = await createOpaqueSession(db, { mappingId: 'mapping', identityRevision: 1, ...oldTokens })
    const refresh = vi.fn().mockImplementation(async () => {
      await revokeOpaqueSession(db, session.token)
      return { ...newTokens, subject }
    })
    expect(await refreshOpaqueSession(db, session.token, scope, refresh)).toBeNull()
    expect(await readOpaqueSession(db, session.token, scope)).toBeNull()
  })

  it('fails closed after a rejected/ambiguous refresh or UUID mismatch', async () => {
    for (const refresh of [vi.fn().mockRejectedValue(new Error('network lost response')), vi.fn().mockResolvedValue({ ...newTokens, subject: 'wrong' })]) {
      const session = await createOpaqueSession(db, { mappingId: 'mapping', identityRevision: 1, ...oldTokens })
      expect(await refreshOpaqueSession(db, session.token, scope, refresh)).toBeNull()
      const row = (await db.select().from(iamSessions).where(eq(iamSessions.tokenHash, hashSessionToken(session.token))))[0]
      expect(row.revokedAt).not.toBeNull()
      expect(refresh).toHaveBeenCalledOnce()
    }
  })
})
