import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { creators } from '@/db/schema'
import { createCreatorProfile, listCreatorProfiles, updateCreatorProfile } from '@/lib/api-creator-profiles'
import { authenticateCreatorPortal, creatorPortalIdentity } from '@/lib/creator-portal-auth'
import { createCreatorPortalToken } from '@/lib/creator-portal-session'
import { createSessionToken } from '@/lib/dashboard-auth'
afterEach(() => vi.unstubAllEnvs())
describe('freelancer provisioning and revocation', () => {
  it('does not expose password hashes, revokes old sessions after reset and rejects staff token', async () => {
    vi.stubEnv('SESSION_SECRET', 'synthetic-secret')
    const db = await createTestDb()
    await db.insert(creators).values({ id: 'creator', name: 'Creator', nameKey: 'creator', employmentStatus: 'freelance', dateJoin: '2026-10-01' })
    const profile = await createCreatorProfile(db, { name: 'Creator', dateJoin: '2026-10-01', username: 'freelancer', password: 'synthetic-password' })
    expect(await authenticateCreatorPortal(db, 'freelancer', 'wrong')).toBeNull()
    expect(await authenticateCreatorPortal(db, 'freelancer', 'synthetic-password')).toMatchObject({ id: profile.id })
    const token = createCreatorPortalToken(profile.id, 1)
    expect(await creatorPortalIdentity(db, token)).toMatchObject({ id: profile.id })
    expect(await creatorPortalIdentity(db, createSessionToken(profile.id))).toBeNull()
    expect(JSON.stringify(await listCreatorProfiles(db))).not.toContain('password')
    await updateCreatorProfile(db, profile.id, { expectedRevision: 1, password: 'synthetic-changed-password' })
    expect(await creatorPortalIdentity(db, token)).toBeNull()
    expect(await authenticateCreatorPortal(db, 'freelancer', 'synthetic-password')).toBeNull()
  })
})
