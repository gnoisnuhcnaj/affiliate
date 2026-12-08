import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { creators, creatorPortalProfiles, products, creatorSpaceSubmissionRevisions, teamMembers } from '@/db/schema'
import { createSubmission, reviewSubmission, submissionHistory } from '@/lib/creator-space-submissions'
import { postDiscussionMessage, listDiscussionMessages } from '@/lib/creator-space-discussion'
import { drivePreviewUrl, formatDiscussionTime, discussionClock, discussionDate, parseDiscussionFrameAttachment, type DiscussionFrameAttachment } from '@/lib/creator-space-types'
describe('versioned freelance discussion', () => {
  it('scopes ownership, permits approved discussion and deduplicates a retried send', async () => {
    const db = await createTestDb()
    await db.insert(creators).values({ id: 'c', name: 'Creator', nameKey: 'creator', employmentStatus: 'freelance', dateJoin: '2026-10-01' })
    await db.insert(creatorPortalProfiles).values({ id: 'a', creatorId: 'c', username: 'freelance', passwordHash: 'synthetic' })
    await db.insert(products).values({ id: 'p', name: 'Product', brand: 'Brand', photoFilename: 'p.jpg', shopeeLink: 'https://example.com', picName: 'PIC' })
    const row = await createSubmission(db, 'a', { title: 'Edited', brand: 'Brand', completedOn: '2026-10-01', driveUrl: 'https://drive.google.com/file/d/FILE_ID_001/view' })
    const revision = (await submissionHistory(db, row.id, 'a')).revisions[0]
    await db.insert(teamMembers).values({ id: 'staff-a', name: 'Admin', role: 'admin' })
    const author = { kind: 'creator' as const, id: 'a', name: 'Creator' }
    await reviewSubmission(db, row.id, { expectedRevision: 1, decision: 'approved', reason: '', reviewerId: 'staff-a', reviewerName: 'Admin', requestId: 'review-request-01' })
    await expect(listDiscussionMessages(db, row.id, { ownerId: 'b' })).rejects.toThrow()
    await expect(postDiscussionMessage(db, row.id, { revisionId: revision.id, body: 'Wrong', requestId: 'request-0002' }, { ...author, id: 'b' })).rejects.toThrow()
    const input = { revisionId: revision.id, body: '  Selesai ya  ', requestId: 'request-0001' }
    await postDiscussionMessage(db, row.id, input, author)
    await postDiscussionMessage(db, row.id, input, author)
    const page = await listDiscussionMessages(db, row.id, { ownerId: 'a' })
    expect(page.messages).toHaveLength(3)
    const mine = await listDiscussionMessages(db, row.id, { ownerId: 'a', viewer: { kind: 'creator', id: 'a' } })
    expect(mine.messages[0].isOwn).toBe(true)
    const otherIdentity = await listDiscussionMessages(db, row.id, { viewer: { kind: 'staff', id: 'a' } })
    expect(otherIdentity.messages[0].isOwn).toBe(false)
    expect(mine.messages[0]).not.toHaveProperty('authorKey')
    expect(page.messages[1]).toMatchObject({ body: 'Approve', sequence: 1, authorName: 'Admin', statusEvent: { status: 'approved', reason: null } })
    expect(page.messages[2]).toMatchObject({ body: 'Selesai ya', sequence: 1, authorName: 'Creator', statusEvent: null })
    const statusMessageId = page.messages[1].id
    await expect(postDiscussionMessage(db, row.id, { ...input, requestId: 'request-0003', revisionId: 'wrong' }, author)).rejects.toThrow()
    await expect(postDiscussionMessage(db, row.id, { ...input, body: '   ' }, author)).rejects.toThrow()
    await db.insert(creatorSpaceSubmissionRevisions).values({ id: 'version-two', submissionId: row.id, sequence: 2, driveUrl: revision.driveUrl, title: row.title, brand: row.brand, completedOn: row.completedOn })
    for (let i = 0; i < 51; i++) await postDiscussionMessage(db, row.id, { revisionId: 'version-two', body: `Second room ${i}`, requestId: `second-room-${i}` }, author)
    const firstRoom = await listDiscussionMessages(db, row.id, { ownerId: 'a', revisionId: revision.id })
    expect(firstRoom.messages).toHaveLength(3)
    expect(firstRoom.nextCursor).toBeNull()
    const secondRoom = await listDiscussionMessages(db, row.id, { ownerId: 'a', revisionId: 'version-two' })
    expect(secondRoom.messages).toHaveLength(50)
    expect(secondRoom.messages.every((message) => message.sequence === 2)).toBe(true)
    const older = await listDiscussionMessages(db, row.id, { ownerId: 'a', revisionId: 'version-two', cursor: secondRoom.nextCursor! })
    expect(older.messages).toHaveLength(1)
    expect(older.messages[0].sequence).toBe(2)
    await expect(listDiscussionMessages(db, row.id, { revisionId: 'wrong' })).rejects.toThrow()
    const reply = { revisionId: revision.id, body: 'Balasan', requestId: 'reply-request-001', replyToMessageId: page.messages[2].id }
    for (let i = 0; i < 51; i++) await postDiscussionMessage(db, row.id, { ...input, body: `More messages ${i}`, requestId: `pagination-message-${i}` }, author)
    const sent = await postDiscussionMessage(db, row.id, reply, author)
    expect(await postDiscussionMessage(db, row.id, reply, author)).toEqual(sent)
    expect((await listDiscussionMessages(db, row.id, { revisionId: revision.id })).messages.find((message) => message.id === sent.id)?.replyTo).toMatchObject({ id: page.messages[2].id, body: 'Selesai ya', authorName: 'Creator' })
    await expect(postDiscussionMessage(db, row.id, { ...reply, replyToMessageId: null }, author)).rejects.toThrow()
    await expect(postDiscussionMessage(db, row.id, { ...reply, requestId: 'reply-status-001', replyToMessageId: statusMessageId }, author)).rejects.toThrow()
    await expect(postDiscussionMessage(db, row.id, { ...reply, requestId: 'reply-request-002', revisionId: 'version-two' }, author)).rejects.toThrow()
    await expect(postDiscussionMessage(db, row.id, { ...reply, requestId: 'reply-request-003', replyToMessageId: 'missing' }, author)).rejects.toThrow()
    await db.update(teamMembers).set({ role: 'viewer', pagePermissions: { '/creator-space': 'edit' } }).where(eq(teamMembers.id, 'staff-a'))
    const staffAuthor = { kind: 'staff' as const, id: 'staff-a', name: 'Admin' }
    await expect(postDiscussionMessage(db, row.id, { ...input, body: 'Explicit editor', requestId: 'explicit-editor-chat' }, staffAuthor)).resolves.toHaveProperty('id')
    await db.update(teamMembers).set({ pagePermissions: { '/creator-space': 'view' } }).where(eq(teamMembers.id, 'staff-a'))
    await expect(postDiscussionMessage(db, row.id, { ...input, body: 'Read only', requestId: 'view-denied-chat' }, staffAuthor)).rejects.toThrow()

  })
  it('formats discussion timestamps in WIB without a year', () => {
    expect(discussionClock('2026-10-10T17:10:00Z')).toBe('00:10')
    expect(discussionDate('2026-10-10T17:10:00Z')).toBe('11 Oct 2026')
    expect(formatDiscussionTime('2026-10-11T03:10:00Z')).toBe('11 Oct, 10:10')
    expect(formatDiscussionTime('2026-10-10T17:10:00Z')).toBe('11 Oct, 00:10')
  })
  it('constructs only canonical Google Drive preview URLs', () => {
    expect(drivePreviewUrl('https://drive.google.com/file/d/FILE_ID_001/view')).toBe('https://drive.google.com/file/d/FILE_ID_001/preview')
    expect(() => drivePreviewUrl('https://evil.test/file')).toThrow()
  })

  it('persists non-destructive frame annotation attachments in messages and review status events while keeping historical rows null', async () => {
    const db = await createTestDb()
    await db.insert(creators).values({ id: 'c-att', name: 'Creator Att', nameKey: 'creator-att', employmentStatus: 'freelance', dateJoin: '2026-10-01' })
    await db.insert(creatorPortalProfiles).values({ id: 'a-att', creatorId: 'c-att', username: 'freelance-att', passwordHash: 'synthetic' })
    await db.insert(products).values({ id: 'p-att', name: 'Product Att', brand: 'Brand Att', photoFilename: 'p.jpg', shopeeLink: 'https://example.com', picName: 'PIC' })
    await db.insert(teamMembers).values({ id: 'staff-att', name: 'Reviewer', role: 'admin' })

    const row = await createSubmission(db, 'a-att', {
      title: 'Frame Annotation Test',
      brand: 'Brand Att',
      completedOn: '2026-10-01',
      driveUrl: 'https://drive.google.com/file/d/FILE_ATT_001/view',
    })
    const revision = (await submissionHistory(db, row.id, 'a-att')).revisions[0]
    const creatorAuthor = { kind: 'creator' as const, id: 'a-att', name: 'Creator Att' }

    // Initial auto-created review event has null attachment
    const initialPage = await listDiscussionMessages(db, row.id, { ownerId: 'a-att' })
    expect(initialPage.messages).toHaveLength(1)
    expect(initialPage.messages[0].attachment ?? null).toBeNull()

    const sampleAttachment: DiscussionFrameAttachment = {
      format: 'creator-space-attachment-v1',
      revisionSequence: revision.sequence,
      slideIndex: 0,
      mediaKind: 'video',
      sourceUrl: revision.driveUrl,
      brand: 'Brand Att',
      timestampLabel: '00:08',
      strokes: [
        {
          id: 'stroke-1',
          color: '#ff3b30',
          width: 4,
          points: [
            { x: 20, y: 35 },
            { x: 45, y: 55 },
          ],
        },
      ],
      texts: [
        {
          id: 'text-1',
          x: 50,
          y: 25,
          text: 'Perjelas label SPF 50',
          color: '#ffffff',
          bold: true,
          transparentBg: false,
        },
      ],
    }

    // Attachment-only chat message (empty body) succeeds, deduplicates on retry, and uses 'Lampiran frame' when quoted
    const attachedMsg = await postDiscussionMessage(
      db,
      row.id,
      {
        revisionId: revision.id,
        body: '   ',
        requestId: 'att-msg-001',
        attachment: sampleAttachment,
      },
      creatorAuthor,
    )
    const retriedMsg = await postDiscussionMessage(
      db,
      row.id,
      {
        revisionId: revision.id,
        body: '   ',
        requestId: 'att-msg-001',
        attachment: sampleAttachment,
      },
      creatorAuthor,
    )
    expect(retriedMsg).toEqual(attachedMsg)

    const quotedReply = await postDiscussionMessage(
      db,
      row.id,
      {
        revisionId: revision.id,
        body: 'Siap kak!',
        requestId: 'att-reply-001',
        replyToMessageId: attachedMsg.id,
      },
      creatorAuthor,
    )

    // Atomic review decision (`rejected` -> revise) also persists frame attachment on status message
    await reviewSubmission(db, row.id, {
      expectedRevision: 1,
      decision: 'rejected',
      reason: 'Tolong perbesar teks di detik ke-8.',
      reviewerId: 'staff-att',
      reviewerName: 'Reviewer',
      requestId: 'review-att-001',
      attachment: sampleAttachment,
    })

    const finalPage = await listDiscussionMessages(db, row.id, { ownerId: 'a-att' })
    expect(finalPage.messages).toHaveLength(4)
    expect(finalPage.messages[0].attachment ?? null).toBeNull()
    expect(finalPage.messages[1].attachment).toEqual(sampleAttachment)
    expect(
      finalPage.messages.find((m) => m.id === quotedReply.id)?.replyTo,
    ).toMatchObject({
      id: attachedMsg.id,
      body: 'Lampiran frame',
      authorName: 'Creator Att',
    })
    expect(finalPage.messages[2].attachment ?? null).toBeNull()
    expect(finalPage.messages[3]).toMatchObject({
      authorName: 'Reviewer',
      statusEvent: {
        status: 'rejected',
        reason: 'Tolong perbesar teks di detik ke-8.',
      },
      attachment: sampleAttachment,
    })

    // Reject unsafe URLs or out-of-bounds attachment payloads cleanly
    expect(
      parseDiscussionFrameAttachment({
        ...sampleAttachment,
        mediaUrl: 'https://evil.test/steal.png',
      }),
    ).toBeNull()
    expect(
      parseDiscussionFrameAttachment({
        ...sampleAttachment,
        strokes: [
          {
            id: 'bad',
            color: '#ff3b30',
            width: 4,
            points: [{ x: -50, y: 20 }],
          },
        ],
      }),
    ).toBeNull()
  })
})
