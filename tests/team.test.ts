import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import {
  createTeamMember,
  deleteTeamMember,
  listStaffMembers,
  listTeamMembers,
  updateTeamMember,
  validateTeamMember,
} from '@/lib/api-team'

describe('validateTeamMember', () => {
  it('requires a name and a known type', () => {
    expect(validateTeamMember({ name: '', type: 'staff' })).toBe('Nama wajib diisi')
    expect(validateTeamMember({ name: '   ', type: 'staff' })).toBe('Nama wajib diisi')
    expect(validateTeamMember({ name: 'Janu', type: 'manager' })).toBe('Tipe harus staff atau agent')
    expect(validateTeamMember({ name: 'Janu', type: 'staff' })).toBeNull()
    expect(validateTeamMember({ name: 'Hermes', type: 'agent' })).toBeNull()
  })
})

describe('createTeamMember', () => {
  it('creates an active member; notes optional', async () => {
    const db = await createTestDb()
    const id = await createTeamMember(db, { name: '  Janu  ', type: 'staff' })
    expect(id).toBeTruthy()

    const rows = await listTeamMembers(db)
    expect(rows).toHaveLength(1)
    expect(rows[0].name).toBe('Janu') // trimmed
    expect(rows[0].type).toBe('staff')
    expect(rows[0].status).toBe('active') // default applied
    expect(rows[0].notes).toBeNull()
  })

  it('keeps duplicate names — attribution is by id, real people share names', async () => {
    const db = await createTestDb()
    const a = await createTeamMember(db, { name: 'Budi', type: 'staff' })
    const b = await createTeamMember(db, { name: 'budi', type: 'staff' })
    expect(a).toBeTruthy()
    expect(b).toBeTruthy()
    expect(a).not.toBe(b)
    expect(await listTeamMembers(db)).toHaveLength(2)
  })
})

describe('listStaffMembers', () => {
  it('returns only active staff — agents and inactive members are excluded', async () => {
    const db = await createTestDb()
    const staffActive = await createTeamMember(db, { name: 'Rina', type: 'staff' })
    const staffInactive = await createTeamMember(db, { name: 'Sari', type: 'staff' })
    const agent = await createTeamMember(db, { name: 'Hermes', type: 'agent' })
    await updateTeamMember(db, staffInactive!, { status: 'inactive' })

    const staff = await listStaffMembers(db)
    expect(staff.map((m) => m.id)).toEqual([staffActive]) // agent & inactive excluded
    void agent
  })
})

describe('updateTeamMember', () => {
  it('deactivates without deleting the row — history stays attributable', async () => {
    const db = await createTestDb()
    const id = await createTeamMember(db, { name: 'Sari', type: 'staff' })
    await updateTeamMember(db, id!, { status: 'inactive' })

    const rows = await listTeamMembers(db)
    expect(rows).toHaveLength(1) // still there
    expect(rows[0].status).toBe('inactive')
  })

  it('renames, re-types, and edits notes', async () => {
    const db = await createTestDb()
    const id = await createTeamMember(db, { name: 'Budi', type: 'staff' })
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
    const id = await createTeamMember(db, { name: 'Temp', type: 'staff' })
    expect((await listTeamMembers(db)).map((m) => m.id)).toContain(id)

    await deleteTeamMember(db, id!)
    expect(await listTeamMembers(db)).toHaveLength(0)
  })
})
