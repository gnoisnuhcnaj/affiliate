import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { accounts } from '@/db/schema'
import { linkAccountToIntegration, unlinkAccountIntegration } from '@/lib/api-auto-schedule'

type Db = Awaited<ReturnType<typeof createTestDb>>

async function seedAccount(db: Db, platform: string, username = 'janjushop'): Promise<string> {
  const id = nanoid()
  await db.insert(accounts).values({ id, platform, username })
  return id
}

async function read(db: Db, id: string) {
  const [row] = await db.select().from(accounts).where(eq(accounts.id, id)).limit(1)
  return row
}

describe('linkAccountToIntegration', () => {
  it('stores the mapping and clears any stale status', async () => {
    // A freshly linked account has NOT been verified yet, so leaving an old
    // "broken" status behind would show a failure that belongs to whatever was
    // mapped before.
    const db = await createTestDb()
    const id = await seedAccount(db, 'threads')
    await db.update(accounts).set({ postnifyStatus: 'broken', postnifyCheckedAt: '2026-09-01T00:00:00.000Z' })

    await linkAccountToIntegration(db, id, 'integ-1')
    const row = await read(db, id)
    expect(row?.postnifyIntegrationId).toBe('integ-1')
    expect(row?.postnifyStatus).toBe('unknown')
    expect(row?.postnifyCheckedAt).toBeNull()
  })

  it('refuses a blank integration id', async () => {
    const db = await createTestDb()
    const id = await seedAccount(db, 'threads')
    await expect(linkAccountToIntegration(db, id, '   ')).rejects.toThrow(/kosong|invalid/i)
    expect((await read(db, id))?.postnifyIntegrationId).toBeNull()
  })

  it('refuses to link an account that does not exist', async () => {
    const db = await createTestDb()
    await expect(linkAccountToIntegration(db, 'tidak-ada', 'integ-1')).rejects.toThrow(/tidak ditemukan/i)
  })
})

describe('unlinkAccountIntegration', () => {
  it('clears the mapping and resets the status', async () => {
    const db = await createTestDb()
    const id = await seedAccount(db, 'threads')
    await linkAccountToIntegration(db, id, 'integ-1')

    await unlinkAccountIntegration(db, id)
    const row = await read(db, id)
    expect(row?.postnifyIntegrationId).toBeNull()
    expect(row?.postnifyStatus).toBe('unknown')
    expect(row?.postnifyCheckedAt).toBeNull()
  })
})
