import { describe, expect, it } from 'vitest'
import { createTestDb } from './helpers/test-db'
import {
  createTeamMember,
  deleteTeamMember,
  listHumanMembers,
  listTeamMembers,
  updateTeamMember,
  validateTeamMember,
} from '@/lib/api-team'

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

describe('deleteTeamMember', () => {
  it('removes the member outright when unused', async () => {
    const db = await createTestDb()
    const id = await createTeamMember(db, { name: 'Temp', type: 'human' })
    expect((await listTeamMembers(db)).map((m) => m.id)).toContain(id)

    await deleteTeamMember(db, id!)
    expect(await listTeamMembers(db)).toHaveLength(0)
  })
})
