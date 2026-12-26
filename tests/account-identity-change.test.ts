import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { autoScheduleQueue, contents } from '@/db/schema'
import { getIdentityCrossPostPrefs, setIdentityCrossPostPrefs } from '@/lib/account-crosspost-prefs'
import { createAccount, updateAccount } from '@/lib/api-accounts'
import { rebuildQueue } from '@/lib/api-auto-schedule'
import { createTestDb } from './helpers/test-db'

async function seedContent(db: DbConnection, accountUsername: string): Promise<string> {
  const id = nanoid()
  await db.insert(contents).values({
    id,
    contentCode: `P-${id}`,
    jenis: 'single_photo',
    filename: `${id}.jpg`,
    accountUsername,
  })
  return id
}

async function handleOf(db: DbConnection, id: string) {
  const [row] = await db.select().from(contents).where(eq(contents.id, id))
  return row?.accountUsername
}

async function queuePlatforms(db: DbConnection, contentId: string) {
  const rows = await db.select().from(autoScheduleQueue).where(eq(autoScheduleQueue.contentId, contentId))
  return rows.map((row) => row.platform).sort()
}

describe('existing Content follows its Akun when the identity changes', () => {
  it('keeps Content and queue rows attached after every handle joins a group', async () => {
    const db = await createTestDb()
    const ig = (await createAccount(db, { platform: 'instagram', username: '@livoudaily' })) as string
    const fb = (await createAccount(db, { platform: 'facebook', username: 'livoudaily' })) as string
    const contentId = await seedContent(db, 'livoudaily')
    await rebuildQueue(db)
    expect(await queuePlatforms(db, contentId)).toEqual(['facebook', 'instagram'])

    // The form edits one Akun at a time, so the group is briefly half-named.
    await updateAccount(db, ig, { groupName: 'Livou Daily' })
    await rebuildQueue(db)
    expect(await handleOf(db, contentId)).toBe('livoudaily')
    await updateAccount(db, fb, { groupName: 'Livou Daily' })
    await rebuildQueue(db)

    expect(await handleOf(db, contentId)).toBe('livou daily')
    expect(await queuePlatforms(db, contentId)).toEqual(['facebook', 'instagram'])
  })

  it('follows a plain username rename and carries the cross-post preference', async () => {
    const db = await createTestDb()
    const ig = (await createAccount(db, { platform: 'instagram', username: 'old.name' })) as string
    const contentId = await seedContent(db, 'old.name')
    const other = await seedContent(db, 'someone.else')
    await setIdentityCrossPostPrefs(db, { identity: 'old.name', instagramToFacebook: true })

    await updateAccount(db, ig, { username: 'new.name' })

    expect(await handleOf(db, contentId)).toBe('new.name')
    expect(await handleOf(db, other)).toBe('someone.else')
    expect((await getIdentityCrossPostPrefs(db, 'new.name')).instagramToFacebook).toBe(true)
    expect((await getIdentityCrossPostPrefs(db, 'old.name')).instagramToFacebook).toBe(false)
  })
})
