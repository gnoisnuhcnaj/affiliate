import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { contents, creators, creatorPortalProfiles, teamMembers } from '@/db/schema'
import { createCreatorProfile, updateCreatorProfile } from '@/lib/api-creator-profiles'
import { assignCreator, listCreators } from '@/lib/api-creators'

describe('Team-owned Creator identities', () => {
  it('provisions duplicate names independently, scopes eligibility and retains legacy attribution', async () => {
    const db = await createTestDb()
    await db.insert(teamMembers).values([{ id: 'staff-a', name: 'Same Name', type: 'human' }, { id: 'staff-b', name: 'Same Name', type: 'human' }, { id: 'agent', name: 'Agent', type: 'agent' }])
    const rows = await listCreators(db)
    expect(rows.filter((row) => row.selectable)).toHaveLength(2)
    expect(new Set(rows.map((row) => row.id)).size).toBe(2)
    expect(rows.every((row) => row.dateJoin === null)).toBe(true)
    await db.insert(creators).values({ id: 'legacy', name: 'Legacy', nameKey: 'legacy', employmentStatus: 'fulltime', dateJoin: '2026-01-01' })
    await db.insert(contents).values({ id: 'old', filename: 'old.jpg', creatorId: 'legacy' })
    await db.insert(contents).values({ id: 'new', filename: 'new.jpg' })
    await expect(assignCreator(db, 'new', 'legacy')).rejects.toThrow()
    await assignCreator(db, 'old', 'legacy')
    expect((await db.select().from(contents).where(eq(contents.id, 'old')))[0].creatorId).toBe('legacy')
    const [staff] = await db.select().from(teamMembers).where(eq(teamMembers.id, 'staff-a'))
    const staffCreator = rows.find((row) => row.id === staff.creatorId)!
    await assignCreator(db, 'new', staffCreator.id)
    await db.update(teamMembers).set({ name: 'Renamed', status: 'inactive' }).where(eq(teamMembers.id, 'staff-a'))
    expect((await listCreators(db)).find((row) => row.id === staffCreator.id)).toMatchObject({ name: 'Renamed', selectable: false })
    expect((await listCreators(db)).find((row) => row.id === 'legacy')).toMatchObject({ name: 'Legacy', selectable: false })
    await assignCreator(db, 'old', 'legacy')
  })
  it('creates freelance identity atomically without staff access and rolls back duplicate login', async () => {
    const db = await createTestDb()
    const input = { name: 'Freelancer', dateJoin: '2026-10-01', username: 'freelancer', password: 'synthetic-password' }
    const profile = await createCreatorProfile(db, input)
    await expect(createCreatorProfile(db, input)).rejects.toThrow()
    expect(await db.select().from(creators)).toHaveLength(1)
    expect(await db.select().from(creatorPortalProfiles)).toHaveLength(1)
    expect(await db.select().from(teamMembers)).toHaveLength(0)
    expect((await listCreators(db))[0]).toMatchObject({ source: 'freelance', selectable: true })
    await db.insert(teamMembers).values({ id: 'staff', name: 'Staff', type: 'human' })
    const [freelancer] = await db.select().from(creatorPortalProfiles)
    await expect(db.update(teamMembers).set({ creatorId: freelancer.creatorId }).where(eq(teamMembers.id, 'staff'))).rejects.toThrow()
    const [staff] = await db.select().from(teamMembers)
    await expect(db.update(creatorPortalProfiles).set({ creatorId: staff.creatorId! }).where(eq(creatorPortalProfiles.id, profile.id))).rejects.toThrow()
    await updateCreatorProfile(db, profile.id, { expectedRevision: 1, name: 'Renamed Freelancer', archived: true })
    expect((await listCreators(db)).find((row) => row.id === freelancer.creatorId)).toMatchObject({ name: 'Renamed Freelancer', selectable: false })
  })
})
