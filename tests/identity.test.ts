import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { teamMembers } from '@/db/schema'
import { resolveActiveMember } from '@/lib/identity'

type Db = Awaited<ReturnType<typeof createTestDb>>

async function seedMember(db: Db, over: Partial<typeof teamMembers.$inferInsert> = {}): Promise<string> {
  const id = nanoid()
  await db.insert(teamMembers).values({ id, name: 'Sinta', ...over })
  return id
}

describe('resolveActiveMember', () => {
  it('returns the member for a known active id', async () => {
    const db = await createTestDb()
    const id = await seedMember(db)
    const member = await resolveActiveMember(db, id)
    expect(member?.id).toBe(id)
    expect(member?.name).toBe('Sinta')
    expect(member?.status).toBe('active')
  })

  it('rejects an inactive member', async () => {
    const db = await createTestDb()
    const id = await seedMember(db, { status: 'inactive' })
    expect(await resolveActiveMember(db, id)).toBeNull()
  })

  it('rejects an unknown id', async () => {
    const db = await createTestDb()
    await seedMember(db)
    expect(await resolveActiveMember(db, nanoid())).toBeNull()
  })

  it('rejects an empty id', async () => {
    const db = await createTestDb()
    expect(await resolveActiveMember(db, undefined)).toBeNull()
    expect(await resolveActiveMember(db, '')).toBeNull()
  })
})
