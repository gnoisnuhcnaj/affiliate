import { beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { iamApplications, iamGrants, iamIdentities, iamMemberships, iamOrganizations, iamPrincipalMappings, iamSessions, teamMembers } from '@/db/schema'
import { createOpaqueSession, readOpaqueSession, revokeOpaqueSession, hashSessionToken } from '@/lib/auth/session-store'

let db: Awaited<ReturnType<typeof createTestDb>>
const issuer = 'https://auth.example.test/auth/v1'
const subject = '00000000-0000-4000-8000-000000000001'
const scope = { organizationId: 'org', applicationId: 'affiliate', realm: 'staff' as const, issuer }
const tokens = { accessToken: 'synthetic-access', refreshToken: 'synthetic-refresh', accessExpiresAt: new Date(Date.now() + 3600_000).toISOString() }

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

describe('opaque server-managed Auth sessions', () => {
  it('stores only a cookie hash and encrypted bound tokens', async () => {
    const session = await createOpaqueSession(db, { mappingId: 'mapping', identityRevision: 1, ...tokens })
    expect(session.token).toMatch(/^sb1_[A-Za-z0-9_-]{43}$/)
    const row = (await db.select().from(iamSessions))[0]
    expect(row.tokenHash).toBe(hashSessionToken(session.token))
    expect(row.tokensEncrypted).not.toContain(tokens.accessToken)
    expect(row.tokensEncrypted).not.toContain(tokens.refreshToken)
    const result = await readOpaqueSession(db, session.token, scope)
    expect(result?.principalId).toBe('member')
    expect(result?.subject).toBe(subject)
  })

  it('rejects invalid cookies, wrong realm/issuer/app, and revoked sessions', async () => {
    const session = await createOpaqueSession(db, { mappingId: 'mapping', identityRevision: 1, ...tokens })
    expect(await readOpaqueSession(db, 'garbage', scope)).toBeNull()
    expect(await readOpaqueSession(db, session.token, { ...scope, realm: 'creator' })).toBeNull()
    expect(await readOpaqueSession(db, session.token, { ...scope, applicationId: 'other' })).toBeNull()
    expect(await readOpaqueSession(db, session.token, { ...scope, issuer: 'https://wrong.example.test/auth/v1' })).toBeNull()
    await revokeOpaqueSession(db, session.token)
    expect(await readOpaqueSession(db, session.token, scope)).toBeNull()
  })

  it('rejects role-independent local archive, identity revision and company grant revocation', async () => {
    const session = await createOpaqueSession(db, { mappingId: 'mapping', identityRevision: 1, ...tokens })
    await db.update(iamIdentities).set({ revision: 2 })
    expect(await readOpaqueSession(db, session.token, scope)).toBeNull()
    await db.update(iamIdentities).set({ revision: 1 })
    await db.update(iamGrants).set({ active: false })
    expect(await readOpaqueSession(db, session.token, scope)).toBeNull()
    await db.update(iamGrants).set({ active: true })
    await db.update(teamMembers).set({ status: 'inactive' })
    expect(await readOpaqueSession(db, session.token, scope)).toBeNull()
  })

  it('rejects expired app sessions and malformed/foreign token envelopes', async () => {
    const session = await createOpaqueSession(db, { mappingId: 'mapping', identityRevision: 1, ...tokens })
    await db.update(iamSessions).set({ expiresAt: new Date(0).toISOString() })
    expect(await readOpaqueSession(db, session.token, scope)).toBeNull()
    await db.update(iamSessions).set({ expiresAt: new Date(Date.now() + 1000_000).toISOString(), tokensEncrypted: 'invalid' })
    expect(await readOpaqueSession(db, session.token, scope)).toBeNull()
  })

  it('fails creation for inactive mappings or stale identity revision', async () => {
    await expect(createOpaqueSession(db, { mappingId: 'mapping', identityRevision: 2, ...tokens })).rejects.toThrow()
    await db.update(iamPrincipalMappings).set({ active: false })
    await expect(createOpaqueSession(db, { mappingId: 'mapping', identityRevision: 1, ...tokens })).rejects.toThrow()
  })

  it('never stores a session when encryption is unconfigured', async () => {
    vi.stubEnv('CREDENTIALS_SECRET', '')
    await expect(createOpaqueSession(db, { mappingId: 'mapping', identityRevision: 1, ...tokens })).rejects.toThrow()
    expect(await db.select().from(iamSessions)).toEqual([])
  })

  it('rejects swapping encrypted tokens between app sessions', async () => {
    const first = await createOpaqueSession(db, { mappingId: 'mapping', identityRevision: 1, ...tokens })
    const second = await createOpaqueSession(db, { mappingId: 'mapping', identityRevision: 1, ...tokens })
    const firstRow = (await db.select().from(iamSessions).where(eq(iamSessions.tokenHash, hashSessionToken(first.token))))[0]
    await db.update(iamSessions).set({ tokensEncrypted: firstRow.tokensEncrypted }).where(eq(iamSessions.tokenHash, hashSessionToken(second.token)))
    expect(await readOpaqueSession(db, second.token, scope)).toBeNull()
  })
})
