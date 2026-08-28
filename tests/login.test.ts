import { describe, expect, it } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { authenticateStaff, createTeamMember, getActiveStaffMember, updateTeamMember } from '@/lib/api-team'
import { hashPassword } from '@/lib/staff-auth'

async function seedStaff(
  db: Awaited<ReturnType<typeof createTestDb>>,
  overrides: { username?: string; password?: string; status?: 'active' | 'inactive'; type?: 'human' | 'agent'; role?: 'admin' | 'editor' | 'viewer' } = {},
): Promise<string> {
  return createTeamMember(db, {
    name: overrides.username ?? 'Rina',
    type: overrides.type ?? 'human',
    username: overrides.type === 'agent' ? undefined : (overrides.username ?? 'rina'),
    passwordHash: overrides.type === 'agent' ? undefined : hashPassword(overrides.password ?? 'password123'),
    role: overrides.role ?? 'editor',
  })
}

describe('authenticateStaff', () => {
  it('authenticates a valid username+password (case-insensitive username)', async () => {
    const db = await createTestDb()
    await seedStaff(db)

    expect((await authenticateStaff(db, 'rina', 'password123'))?.name).toBe('Rina')
    expect((await authenticateStaff(db, 'RINA', 'password123'))?.id).toBeTruthy() // caller normalizes, but be lenient on case
  })

  it('rejects wrong password, unknown username, inactive, agent, and credential-less members', async () => {
    const db = await createTestDb()
    const inactiveId = await seedStaff(db, { username: 'sari', password: 'password123', status: 'inactive' })
    await updateTeamMember(db, inactiveId!, { status: 'inactive' })
    await seedStaff(db, { type: 'agent' })
    await createTeamMember(db, { name: 'NoLogin', type: 'human' }) // no credentials

    expect(await authenticateStaff(db, 'rina', 'wrong-password')).toBeNull()
    expect(await authenticateStaff(db, 'ghost', 'password123')).toBeNull()
    expect(await authenticateStaff(db, 'sari', 'password123')).toBeNull() // inactive
    expect(await authenticateStaff(db, 'nologi n', 'password123')).toBeNull()
    // agent rows have username NULL so the username lookup never matches
    expect(await authenticateStaff(db, 'hermes', 'password123')).toBeNull()
  })

  it('role survives authentication — role comes from the DB, not the token', async () => {
    const db = await createTestDb()
    const id = await seedStaff(db, { role: 'admin' })
    const member = await authenticateStaff(db, 'rina', 'password123')
    expect(member?.role).toBe('admin')

    // Demote in DB -> next auth sees the new role (fresh read).
    await updateTeamMember(db, id!, { role: 'viewer' })
    expect((await getActiveStaffMember(db, id!))?.role).toBe('viewer')
  })
})
