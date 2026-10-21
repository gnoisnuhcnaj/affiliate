import { describe, expect, it } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { contents, teamMembers } from '@/db/schema'
import { createCreator, updateCreator, assignCreator } from '@/lib/api-creators'
import { businessDateToday } from '@/lib/day-window'
import { validateCreator } from '@/lib/creators'

describe('registered Content Creator', () => {
  it('validates calendar dates/status and preserves archived historical assignment', async () => {
    const db = await createTestDb()
    await db.insert(contents).values([{ id: 'c', filename: 'a.jpg' }, { id: 'other', filename: 'b.jpg' }])
    expect(() => validateCreator({ name: 'Name', employmentStatus: 'fulltime', dateJoin: '2025-02-29' })).toThrow()
    await expect(createCreator(db, { name: 'Name', employmentStatus: 'invalid', dateJoin: '2024-02-29' })).rejects.toThrow()
    const creator = await createCreator(db, { name: ' Creator  One ', employmentStatus: 'fulltime', dateJoin: '2024-02-29' })
    expect(creator.name).toBe('Creator One')
    expect(creator.dateJoin).toBe(businessDateToday())
    await db.insert(teamMembers).values({ id: 'staff', name: 'Creator One', type: 'human', creatorId: creator.id })
    await assignCreator(db, 'c', creator.id)
    await updateCreator(db, creator.id, { archived: true, expectedRevision: 1 })
    await assignCreator(db, 'c', creator.id)
    await expect(assignCreator(db, 'other', creator.id)).rejects.toThrow(/Team aktif/)
    await expect(assignCreator(db, 'c', '')).rejects.toThrow()
    expect((await db.select().from(contents)).find((row) => row.id === 'other')?.creatorId).toBeNull()
  })
})
