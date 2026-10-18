import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { creators } from '@/db/schema'
import { createFreelancer, listFreelancers, updateFreelancer } from '@/lib/api-freelancers'
import { authenticateFreelancer, freelancerIdentity } from '@/lib/freelancer-auth'
import { createFreelancerToken } from '@/lib/freelancer-session'
import { createSessionToken } from '@/lib/dashboard-auth'
afterEach(() => vi.unstubAllEnvs())
describe('freelancer provisioning and revocation', () => {
  it('does not expose password hashes, revokes old sessions after reset and rejects staff token', async () => {
    vi.stubEnv('SESSION_SECRET', 'synthetic-secret')
    const db = await createTestDb()
    await db.insert(creators).values({ id: 'creator', name: 'Creator', nameKey: 'creator', employmentStatus: 'freelance', dateJoin: '2026-10-01' })
    const profile = await createFreelancer(db, { name: 'Creator', dateJoin: '2026-10-01', username: 'freelancer', password: 'synthetic-password' })
    expect(await authenticateFreelancer(db, 'freelancer', 'wrong')).toBeNull()
    expect(await authenticateFreelancer(db, 'freelancer', 'synthetic-password')).toMatchObject({ id: profile.id })
    const token = createFreelancerToken(profile.id, 1)
    expect(await freelancerIdentity(db, token)).toMatchObject({ id: profile.id })
    expect(await freelancerIdentity(db, createSessionToken(profile.id))).toBeNull()
    expect(JSON.stringify(await listFreelancers(db))).not.toContain('password')
    await updateFreelancer(db, profile.id, { expectedRevision: 1, password: 'synthetic-changed-password' })
    expect(await freelancerIdentity(db, token)).toBeNull()
    expect(await authenticateFreelancer(db, 'freelancer', 'synthetic-password')).toBeNull()
  })
})
