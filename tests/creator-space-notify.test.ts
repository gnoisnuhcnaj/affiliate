import { describe, expect, it } from 'vitest'
import { sql } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { creators, creatorPortalProfiles, products } from '@/db/schema'
import { createSubmission } from '@/lib/creator-space-submissions'
import { postDiscussionMessage } from '@/lib/creator-space-discussion'
import { submissionHistory } from '@/lib/creator-space-submissions'
import { parseCreatorSpaceMessage, parseCreatorSpaceChange } from '@/lib/creator-space-events'

describe('Creator Space transaction notifications', () => {
  it('notifies after commit and never after rollback using the same PGlite runtime', async () => {
    const db = await createTestDb()
    const received: string[] = []
    const stop = await db.$client.listen('creator_space_changes', (payload) => received.push(payload))
    try {
      await db.insert(creators).values({ id: 'creator', name: 'Creator', nameKey: 'creator', employmentStatus: 'freelance', dateJoin: '2026-10-01' })
      await db.insert(creatorPortalProfiles).values({ id: 'owner', creatorId: 'creator', username: 'owner', passwordHash: 'synthetic' })
      await db.insert(products).values({ id: 'p', name: 'Product', brand: 'Brand', photoFilename: 'p.jpg', shopeeLink: 'https://example.com', picName: 'PIC' })
      const row = await createSubmission(db, 'owner', { brand: 'Brand', driveUrl: 'drive.google.com/file/d/FILE_ID_001/view' })
      await viWait(() => received.length > 0)
      expect(received.map(parseCreatorSpaceChange)).toContainEqual({ submissionId: row.id, ownerId: 'owner' })
      const count = received.length
      await expect(db.transaction(async (tx) => { await tx.execute(sql`update freelance_submissions set status = 'approved' where id = ${row.id}`); throw new Error('rollback') })).rejects.toThrow('rollback')
      await db.execute(sql`select 1`)
      expect(received).toHaveLength(count)
      expect(received.join('')).not.toContain('FILE_ID_001')
      const live: string[] = []
      const stopMessages = await db.$client.listen('creator_space_messages', payload => live.push(payload))
      try {
        const revision = (await submissionHistory(db, row.id)).revisions[0]
        const message = await postDiscussionMessage(db, row.id, { revisionId: revision.id, body: 'Private content', requestId: 'notify-request' }, { kind: 'freelancer', id: 'owner', name: 'Creator' })
        await viWait(() => live.length > 0)
        expect(live.map(parseCreatorSpaceMessage)).toContainEqual({ kind: 'message', messageId: message.id, submissionId: row.id, ownerId: 'owner' })
        expect(live.join('')).not.toContain('Private content')
      } finally { await stopMessages() }
    } finally { await stop() }
  })
  it('rejects malformed notification payloads', () => {
    expect(parseCreatorSpaceChange('invalid')).toBeNull()
    expect(parseCreatorSpaceChange('{"ownerId":4}')).toBeNull()
  })
})
async function viWait(check: () => boolean) {
  for (let i = 0; i < 20; i++) { if (check()) return; await new Promise((resolve) => setTimeout(resolve, 10)) }
  throw new Error('Notification not received')
}
