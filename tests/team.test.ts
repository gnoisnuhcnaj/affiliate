import { describe, expect, it } from 'vitest'
import { teamMembers } from '@/db/schema'
import { createTestDb } from './helpers/test-db'
import {
  archiveTeamMember,
  createTeamMember,
  getActiveStaffMember,
  listHumanMembers,
  listTeamMembers,
  updateTeamMember,
  usernameTaken,
  validateStaffCredentials,
  validateTeamMember,
} from '@/lib/api-team'
import { hashPassword } from '@/lib/staff-auth'

describe('validateTeamMember', () => {
  it('requires a name and a known type', () => {
    expect(validateTeamMember({ name: '', type: 'human' })).toBe('Nama wajib diisi')
    expect(validateTeamMember({ name: '   ', type: 'human' })).toBe('Nama wajib diisi')
    expect(validateTeamMember({ name: 'Janu', type: 'manager' })).toBe('Tipe harus human atau agent')
    expect(validateTeamMember({ name: 'Janu', type: 'staff' })).toMatch(/Tipe/) // retired value (dulu staff)
    expect(validateTeamMember({ name: 'Janu', type: 'human' })).toBeNull()
    expect(validateTeamMember({ name: 'Hermes', type: 'agent' })).toBeNull()
  })
})

describe('createTeamMember', () => {
  it('creates an active member; notes optional', async () => {
    const db = await createTestDb()
    const id = await createTeamMember(db, { name: '  Janu  ', type: 'human' })
    expect(id).toBeTruthy()

    const rows = await listTeamMembers(db)
    expect(rows).toHaveLength(1)
    expect(rows[0].name).toBe('Janu') // trimmed
    expect(rows[0].type).toBe('human')
    expect(rows[0].status).toBe('active') // default applied
    expect(rows[0].notes).toBeNull()
  })

  it('keeps duplicate names — attribution is by id, real people share names', async () => {
    const db = await createTestDb()
    const a = await createTeamMember(db, { name: 'Budi', type: 'human' })
    const b = await createTeamMember(db, { name: 'budi', type: 'human' })
    expect(a).toBeTruthy()
    expect(b).toBeTruthy()
    expect(a).not.toBe(b)
    expect(await listTeamMembers(db)).toHaveLength(2)
  })
})

describe('listHumanMembers', () => {
  it('returns only active humans — agents and inactive members are excluded', async () => {
    const db = await createTestDb()
    const humanActive = await createTeamMember(db, { name: 'Rina', type: 'human' })
    const humanInactive = await createTeamMember(db, { name: 'Sari', type: 'human' })
    const agent = await createTeamMember(db, { name: 'Hermes', type: 'agent' })
    await updateTeamMember(db, humanInactive!, { status: 'inactive' })

    const humans = await listHumanMembers(db)
    expect(humans.map((m) => m.id)).toEqual([humanActive]) // agent & inactive excluded
    void agent
  })
})

describe('updateTeamMember', () => {
  it('deactivates without deleting the row — history stays attributable', async () => {
    const db = await createTestDb()
    const id = await createTeamMember(db, { name: 'Sari', type: 'human' })
    await updateTeamMember(db, id!, { status: 'inactive' })

    const rows = await listTeamMembers(db)
    expect(rows).toHaveLength(1) // still there
    expect(rows[0].status).toBe('inactive')
  })

  it('renames, re-types, and edits notes', async () => {
    const db = await createTestDb()
    const id = await createTeamMember(db, { name: 'Budi', type: 'human' })
    await updateTeamMember(db, id!, { name: 'Budi Santoso', type: 'agent', notes: 'handle IG utama' })

    const row = (await listTeamMembers(db))[0]
    expect(row.name).toBe('Budi Santoso')
    expect(row.type).toBe('agent')
    expect(row.notes).toBe('handle IG utama')
  })
})

describe('archiveTeamMember', () => {
  it('archives (status → inactive) instead of deleting — references keep resolving', async () => {
    const db = await createTestDb()
    const id = await createTeamMember(db, { name: 'Temp', type: 'human' })

    await archiveTeamMember(db, id!)

    const rows = await listTeamMembers(db)
    expect(rows).toHaveLength(1) // row survives
    expect(rows[0].id).toBe(id)
    expect(rows[0].status).toBe('inactive')
    // An archived member drops out of the active-human PIC pool.
    expect(await listHumanMembers(db)).toHaveLength(0)
  })
})

describe('validateStaffCredentials', () => {
  it('accepts valid username/password/role and rejects malformed ones', () => {
    expect(validateStaffCredentials({ username: 'rina', password: 'password123', role: 'editor' })).toBeNull()
    expect(validateStaffCredentials({})).toBeNull() // nothing touched
    // username charset/length boundaries
    expect(validateStaffCredentials({ username: 'ab' })).toMatch(/Username/)
    expect(validateStaffCredentials({ username: 'a'.repeat(21) })).toMatch(/Username/)
    expect(validateStaffCredentials({ username: 'Rina' })).toMatch(/Username/) // must be pre-normalized
    expect(validateStaffCredentials({ username: 'ri na' })).toMatch(/Username/)
    expect(validateStaffCredentials({ username: 'rin.a_-1' })).toBeNull()
    // password
    expect(validateStaffCredentials({ password: '1234567' })).toMatch(/Password/)
    expect(validateStaffCredentials({ password: '12345678' })).toBeNull()
    // role
    expect(validateStaffCredentials({ role: 'manager' })).toMatch(/Peran/)
    expect(validateStaffCredentials({ role: 'admin' })).toBeNull()
  })

  it('rejects credentials on agent members', () => {
    expect(validateStaffCredentials({ type: 'agent', username: 'hermes' })).toMatch(/Agent/)
    expect(validateStaffCredentials({ type: 'agent', password: 'password123' })).toMatch(/Agent/)
    expect(validateStaffCredentials({ type: 'human', username: 'rina' })).toBeNull()
  })
})

describe('usernameTaken', () => {
  it('detects duplicates and honors excludeId', async () => {
    const db = await createTestDb()
    const a = await createTeamMember(db, { name: 'Rina', type: 'human', username: 'rina' })
    await createTeamMember(db, { name: 'Sari', type: 'human', username: 'sari' })

    expect(await usernameTaken(db, 'rina')).toBe(true)
    expect(await usernameTaken(db, 'rina', a!)).toBe(false) // own username is fine
    expect(await usernameTaken(db, 'budi')).toBe(false)
  })

  it('enforces uniqueness at the DB level — duplicate insert throws', async () => {
    const db = await createTestDb()
    await db.insert(teamMembers).values({ id: 'a', name: 'Rina', type: 'human', username: 'rina' })
    // Migration 0025 applied — the unique constraint exists.
    await expect(
      db.insert(teamMembers).values({ id: 'b', name: 'Rina Dua', type: 'human', username: 'rina' }),
    ).rejects.toThrow()
  })

  it('allows multiple NULL usernames (legacy rows, agents)', async () => {
    const db = await createTestDb()
    await db.insert(teamMembers).values({ id: 'a', name: 'Lama', type: 'human' })
    await db.insert(teamMembers).values({ id: 'b', name: 'Hermes', type: 'agent' })
    expect(await usernameTaken(db, 'lama')).toBe(false)
  })
})

describe('staff member views', () => {
  it('creates with username/passwordHash/role and defaults role to viewer', async () => {
    const db = await createTestDb()
    await createTeamMember(db, { name: 'Admin', type: 'human', username: 'admin', passwordHash: hashPassword('password123'), role: 'admin' })
    await createTeamMember(db, { name: 'Plain', type: 'human' })

    const rows = await listTeamMembers(db)
    const admin = rows.find((r) => r.username === 'admin')
    const plain = rows.find((r) => r.username === null)
    expect(admin?.role).toBe('admin')
    expect(plain?.role).toBe('viewer') // default applied
  })

  it('never exposes passwordHash in views', async () => {
    const db = await createTestDb()
    await createTeamMember(db, { name: 'Rina', type: 'human', username: 'rina', passwordHash: hashPassword('password123') })

    const rows = await listTeamMembers(db)
    expect(rows).toHaveLength(1)
    expect(Object.keys(rows[0])).not.toContain('passwordHash')
    expect(Object.keys(rows[0])).toContain('allowedPages') // page access rides the projection (ADR-0011)
    const humans = await listHumanMembers(db)
    expect(humans[0]).not.toHaveProperty('passwordHash')
  })

  it('getActiveStaffMember returns active member with role; null for inactive/unknown', async () => {
    const db = await createTestDb()
    const id = await createTeamMember(db, { name: 'Editor', type: 'human', username: 'editor', role: 'editor' })

    const found = await getActiveStaffMember(db, id!)
    expect(found?.name).toBe('Editor')
    expect(found?.role).toBe('editor')
    expect(found).not.toHaveProperty('passwordHash')

    await updateTeamMember(db, id!, { status: 'inactive' })
    expect(await getActiveStaffMember(db, id!)).toBeNull()
    expect(await getActiveStaffMember(db, 'nope')).toBeNull()
    expect(await getActiveStaffMember(db, '')).toBeNull()
  })

  it('updateTeamMember sets credential fields, including clearing', async () => {
    const db = await createTestDb()
    const id = await createTeamMember(db, { name: 'Rina', type: 'human', username: 'rina', passwordHash: hashPassword('password123'), role: 'editor' })

    await updateTeamMember(db, id!, { role: 'admin', passwordHash: hashPassword('newpassword') })
    let row = await getActiveStaffMember(db, id!)
    expect(row?.role).toBe('admin')

    // Clearing credentials: username null + passwordHash null
    await updateTeamMember(db, id!, { username: null, passwordHash: null })
    row = await getActiveStaffMember(db, id!)
    expect(row?.role).toBe('admin') // role survives
    // username now free again
    expect(await usernameTaken(db, 'rina')).toBe(false)
  })
})
