import { describe, expect, it } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { createSessionToken } from '@/lib/dashboard-auth'
import { requireRoleWithToken } from '@/lib/api-auth-middleware'
import { createTeamMember, updateTeamMember } from '@/lib/api-team'
import { hashPassword } from '@/lib/staff-auth'
import type { StaffRole } from '@/db/schema'

/** Set the test secret for the whole scope of fn (sync or async). */
async function withSecret<T>(fn: () => T | Promise<T>): Promise<T> {
  process.env.SESSION_SECRET = 'test-secret'
  try {
    return await fn()
  } finally {
    delete process.env.SESSION_SECRET
  }
}

async function seedMember(
  db: Awaited<ReturnType<typeof createTestDb>>,
  role: StaffRole,
): Promise<string> {
  return createTeamMember(db, {
    name: `Member ${role}`,
    type: 'human',
    username: role,
    passwordHash: hashPassword('password123'),
    role,
  })
}

describe('requireRoleWithToken (mutation gate core)', () => {
  it('admits a member whose rank meets the minimum — admin passes editor gates', async () => {
    const db = await createTestDb()
    const adminId = await seedMember(db, 'admin')
    const editorId = await seedMember(db, 'editor')

    await withSecret(async () => {
      const adminToken = createSessionToken(adminId!)
      const editorToken = createSessionToken(editorId!)

      const adminGate = await requireRoleWithToken('editor', adminToken, db)
      expect(adminGate.ok).toBe(true)
      if (adminGate.ok) expect(adminGate.role).toBe('admin')

      const editorGate = await requireRoleWithToken('editor', editorToken, db)
      expect(editorGate.ok).toBe(true)
      if (editorGate.ok) expect(editorGate.role).toBe('editor')

      // Admin-only gate: editor rejected, admin passes.
      expect((await requireRoleWithToken('admin', editorToken, db)).ok).toBe(false)
      expect((await requireRoleWithToken('admin', adminToken, db)).ok).toBe(true)
    })
  })

  it('rejects viewers on editor gates with 403, and unauthenticated with 401', async () => {
    const db = await createTestDb()
    const viewerId = await seedMember(db, 'viewer')

    await withSecret(async () => {
      const viewerToken = createSessionToken(viewerId!)

      const gate = await requireRoleWithToken('editor', viewerToken, db)
      expect(gate.ok).toBe(false)
      if (!gate.ok) expect(gate.response.status).toBe(403)

      const none = await requireRoleWithToken('editor', undefined, db)
      expect(none.ok).toBe(false)
      if (!none.ok) expect(none.response.status).toBe(401)

      expect((await requireRoleWithToken('editor', 'garbage', db)).ok).toBe(false)
      expect((await requireRoleWithToken('editor', 'legacy.1234', db)).ok).toBe(false)
    })
  })

  it('rejects archived members instantly — fresh DB role/status read per request', async () => {
    const db = await createTestDb()
    const editorId = await seedMember(db, 'editor')

    await withSecret(async () => {
      const token = createSessionToken(editorId!)
      expect((await requireRoleWithToken('editor', token, db)).ok).toBe(true)

      // Archive the member; the very next gate check fails with 401.
      await updateTeamMember(db, editorId!, { status: 'inactive' })
      const gate = await requireRoleWithToken('editor', token, db)
      expect(gate.ok).toBe(false)
      if (!gate.ok) expect(gate.response.status).toBe(401)
    })
  })

  it('rejects tokens signed with the wrong secret', async () => {
    const db = await createTestDb()
    const editorId = await seedMember(db, 'editor')

    process.env.SESSION_SECRET = 'test-secret'
    const token = createSessionToken(editorId!)
    process.env.SESSION_SECRET = 'other-secret'
    try {
      expect((await requireRoleWithToken('editor', token, db)).ok).toBe(false)
    } finally {
      delete process.env.SESSION_SECRET
    }
  })

  it('demotion applies to the next request — role is never cached in the token', async () => {
    const db = await createTestDb()
    const editorId = await seedMember(db, 'editor')

    await withSecret(async () => {
      const token = createSessionToken(editorId!)

      expect((await requireRoleWithToken('admin', token, db)).ok).toBe(false)
      await updateTeamMember(db, editorId!, { role: 'admin' })
      expect((await requireRoleWithToken('admin', token, db)).ok).toBe(true)
    })
  })
})

// The gate's returned member view carries no hash.
describe('gate member payload', () => {
  it('exposes a TeamMemberView without password material', async () => {
    const db = await createTestDb()
    const editorId = await seedMember(db, 'editor')

    await withSecret(async () => {
      const token = createSessionToken(editorId!)
      const gate = await requireRoleWithToken('viewer', token, db)
      expect(gate.ok).toBe(true)
      if (gate.ok) expect(gate.member).not.toHaveProperty('passwordHash')
    })
  })
})
