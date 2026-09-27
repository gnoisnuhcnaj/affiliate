import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import {
  accounts,
  autoScheduleQueue,
  autoScheduleStages,
  contents,
  unggahans,
} from '@/db/schema'
import { listUnggahans } from '@/lib/api-unggahan'

type Db = Awaited<ReturnType<typeof createTestDb>>

const PLATFORM = 'threads'
const POST_URL = 'https://www.threads.net/@a/post/P1'
const COMMENT_URL = 'https://www.threads.net/@a/post/P1/C2'

/**
 * The `linkComment` column reads the Komentar Sendiri URL from the `comment`
 * stage. Two things it must never do: drop a real recorded link, or invent one
 * where none exists — a "—" that means "no comment stage" has to stay a "—".
 */

async function seedWithQueue(db: Db, comment: { url: string | null; at: string | null }): Promise<string> {
  const contentId = nanoid()
  const accountId = nanoid()
  const queueId = nanoid()
  const unggahanId = nanoid()

  await db.insert(contents).values({ id: contentId, filename: `f-${contentId}.jpg` })
  await db.insert(accounts).values({ id: accountId, platform: PLATFORM, username: `@u${accountId.slice(0, 6)}` })
  await db.insert(unggahans).values({
    id: unggahanId,
    contentId,
    platform: PLATFORM,
    socialAccountId: accountId,
    linkUpload: POST_URL,
    uploadedAt: '2026-09-25T14:30',
  })
  await db
    .insert(autoScheduleQueue)
    .values({
      id: queueId,
      contentId,
      platform: PLATFORM,
      accountId,
      caption: 'caption uji',
      scheduledFor: '2026-09-26',
      unggahanId,
    })
  await db.insert(autoScheduleStages).values([
    { id: nanoid(), queueId, kind: 'main', status: 'completed', resultUrl: POST_URL, resultAt: '2026-09-25T07:30:00.000Z' },
    {
      id: nanoid(),
      queueId,
      kind: 'comment',
      status: comment.url ? 'completed' : 'pending',
      resultUrl: comment.url,
      resultAt: comment.at,
    },
  ])
  return unggahanId
}

async function seedWithoutQueue(db: Db): Promise<string> {
  const id = nanoid()
  const contentId = nanoid()
  const accountId = nanoid()
  await db.insert(contents).values({ id: contentId, filename: `f-${contentId}.jpg` })
  await db.insert(accounts).values({ id: accountId, platform: 'tiktok', username: `@t${accountId.slice(0, 6)}` })
  await db.insert(unggahans).values({
    id,
    contentId,
    platform: 'tiktok',
    socialAccountId: accountId,
    linkUpload: 'https://www.tiktok.com/@a/video/1',
    uploadedAt: '2026-09-25T14:30',
  })
  return id
}

describe('Unggahan linkComment', () => {
  it('surfaces the comment stage URL with the time it went out', async () => {
    const db = await createTestDb()
    const id = await seedWithQueue(db, { url: COMMENT_URL, at: '2026-09-25T08:10:00.000Z' })

    const row = (await listUnggahans(db)).find((u) => u.id === id)

    expect(row?.linkUpload).toBe(POST_URL)
    expect(row?.linkComment?.url).toBe(COMMENT_URL)
    expect(row?.linkComment?.at).toBe('2026-09-25T08:10:00.000Z')
  })

  it('stays null for a comment stage that exists but was never recorded', async () => {
    const db = await createTestDb()
    const id = await seedWithQueue(db, { url: null, at: null })

    const row = (await listUnggahans(db)).find((u) => u.id === id)

    // "Belum tayang" must read as absent, not as an empty link.
    expect(row?.linkComment).toBeNull()
  })

  it('stays null for an Unggahan with no queue row at all', async () => {
    const db = await createTestDb()
    const id = await seedWithoutQueue(db)

    const row = (await listUnggahans(db)).find((u) => u.id === id)

    // Every TikTok and Quick Report publication lands here.
    expect(row?.linkComment).toBeNull()
  })
})
