import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { creators, creatorPortalProfiles, products, teamMembers } from '@/db/schema'
import { createSubmission } from '@/lib/creator-space-submissions'
import { listDiscussionMessages, postDiscussionMessage } from '@/lib/creator-space-discussion'
import { parseDiscussionFrameAttachment, type DiscussionFrameAttachment } from '@/lib/creator-space-types'

const r2 = vi.hoisted(() => ({
  getPhoto: vi.fn(async () => ({ bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), contentType: 'image/jpeg' })),
  uploadPhoto: vi.fn(async () => {}),
  deletePhoto: vi.fn(async () => {}),
  objectStorageConfigured: vi.fn(() => true),
}))
vi.mock('@/lib/r2', () => r2)

const {
  discardDiscussionFrame,
  discussionFrameObjectKey,
  discussionFrameResponse,
  fetchDriveThumbnail,
  safeDiscussionFrameKey,
  snapshotDiscussionFrame,
} = await import('@/lib/discussion-frame-snapshot')

afterEach(() => vi.clearAllMocks())

const FILE_ID = '1AbCdEfGhIjKlMnOpQrStUv'
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(60).fill(0)])

function driveAttachment(): DiscussionFrameAttachment {
  return {
    format: 'creator-space-attachment-v1',
    revisionSequence: 1,
    timestampLabel: 'Frame',
    mediaKind: 'drive',
    mediaUrl: `https://drive.google.com/thumbnail?id=${FILE_ID}&sz=w1000`,
    sourceUrl: `https://drive.google.com/file/d/${FILE_ID}/view`,
    strokes: [{ id: 'st-1', color: '#ef4444', width: 2, points: [{ x: 10, y: 20 }, { x: 30, y: 40 }] }],
    texts: [],
  }
}

function redirect(location: string) {
  return new Response(null, { status: 302, headers: { location } })
}

describe('frame snapshot fetch', () => {
  it('follows the Drive redirect to Google image hosts and returns a validated image', async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(redirect('https://lh3.googleusercontent.com/abc=w1000'))
      .mockResolvedValueOnce(new Response(JPEG, { status: 200, headers: { 'content-type': 'image/jpeg' } }))
    const image = await fetchDriveThumbnail(FILE_ID, { fetch: fetchMock })
    expect(image.mime).toBe('image/jpeg')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(String(fetchMock.mock.calls[0][0])).toContain(`thumbnail?id=${FILE_ID}`)
  })

  it('refuses redirects to non-Google hosts and non-image bodies', async () => {
    await expect(fetchDriveThumbnail(FILE_ID, { fetch: vi.fn<typeof fetch>().mockResolvedValue(redirect('https://169.254.169.254/latest')) })).rejects.toThrow()
    await expect(fetchDriveThumbnail(FILE_ID, { fetch: vi.fn<typeof fetch>().mockResolvedValue(new Response('<html>login</html>', { status: 200 })) })).rejects.toThrow()
  })

  it('uploads one deterministic object per send and skips when storage or Drive is unavailable', async () => {
    const upload = vi.fn(async () => {})
    const fetchOk = () => vi.fn<typeof fetch>().mockResolvedValue(new Response(JPEG, { status: 200 }))
    const input = { attachment: driveAttachment(), submissionId: 'sub-1', authorKey: 'staff:s1', requestId: 'request-0001' }
    const key = await snapshotDiscussionFrame(input, { fetch: fetchOk(), upload, storageConfigured: () => true })
    expect(key && safeDiscussionFrameKey(key)).toBe(true)
    expect(key).toBe(discussionFrameObjectKey({ submissionId: 'sub-1', authorKey: 'staff:s1', requestId: 'request-0001', fileId: FILE_ID }, 'jpg'))
    expect(upload).toHaveBeenCalledWith(key, expect.any(Uint8Array), 'image/jpeg')
    expect(await snapshotDiscussionFrame(input, { fetch: fetchOk(), upload, storageConfigured: () => false })).toBeNull()
    expect(await snapshotDiscussionFrame({ ...input, attachment: { ...driveAttachment(), mediaKind: 'photo', mediaUrl: '/api/creator-space/x' } }, { fetch: fetchOk(), upload, storageConfigured: () => true })).toBeNull()
    expect(await snapshotDiscussionFrame(input, { fetch: vi.fn<typeof fetch>().mockRejectedValue(new Error('offline')), upload, storageConfigured: () => true })).toBeNull()
  })

  it('discards only snapshots that no stored message references', async () => {
    const key = discussionFrameObjectKey({ submissionId: 's', authorKey: 'staff:a', requestId: 'request-0001', fileId: FILE_ID }, 'jpg')
    await discardDiscussionFrame(key, key)
    expect(r2.deletePhoto).not.toHaveBeenCalled()
    await discardDiscussionFrame(key, null)
    expect(r2.deletePhoto).toHaveBeenCalledWith(key)
    await discardDiscussionFrame('contents/001-S/evil.jpg', null)
    expect(r2.deletePhoto).toHaveBeenCalledTimes(1)
  })
})

describe('frame snapshot storage and access', () => {
  it('stores the key server-side only, exposes authorized routes, and scopes creator access', async () => {
    const db = await createTestDb()
    await db.insert(creators).values([
      { id: 'c', name: 'Creator', nameKey: 'creator', employmentStatus: 'freelance', dateJoin: '2026-10-01' },
      { id: 'c2', name: 'Other', nameKey: 'other', employmentStatus: 'freelance', dateJoin: '2026-10-01' },
    ])
    await db.insert(creatorPortalProfiles).values([
      { id: 'f', creatorId: 'c', username: 'creator', passwordHash: 'synthetic' },
      { id: 'f2', creatorId: 'c2', username: 'other', passwordHash: 'synthetic' },
    ])
    await db.insert(products).values({ id: 'p', name: 'Product', brand: 'Brand', photoFilename: 'p.jpg', shopeeLink: 'https://example.com', picName: 'PIC' })
    await db.insert(teamMembers).values({ id: 'staff', name: 'Reviewer', type: 'human', role: 'editor', status: 'active' })
    const row = await createSubmission(db, 'f', { brand: 'Brand', driveUrl: `drive.google.com/file/d/${FILE_ID}/view` })
    const [revision] = (await listDiscussionMessages(db, row.id)).messages
    const snapshotKey = discussionFrameObjectKey({ submissionId: row.id, authorKey: 'staff:staff', requestId: 'frame-request-01', fileId: FILE_ID }, 'jpg')

    // A client cannot smuggle a storage key through the public attachment parser.
    expect(parseDiscussionFrameAttachment({ ...driveAttachment(), snapshotKey: 'contents/001-S/x.jpg' })).not.toHaveProperty('snapshotKey')

    const input = { revisionId: revision.sourceRevisionId, body: 'Cek bagian ini', requestId: 'frame-request-01', attachment: driveAttachment(), snapshotKey }
    const author = { kind: 'staff' as const, id: 'staff', name: 'Reviewer' }
    const sent = await postDiscussionMessage(db, row.id, input, author)
    expect(sent.storedSnapshotKey).toBe(snapshotKey)
    expect((await postDiscussionMessage(db, row.id, input, author)).storedSnapshotKey).toBe(snapshotKey)

    const staffView = (await listDiscussionMessages(db, row.id)).messages.find((m) => m.id === sent.id)
    expect(staffView?.attachment?.snapshotUrl).toBe(`/api/creator-space/review/${row.id}/messages/${sent.id}/frame`)
    expect(JSON.stringify(staffView)).not.toContain('discussion/frames/')
    const creatorView = (await listDiscussionMessages(db, row.id, { ownerId: 'f' })).messages.find((m) => m.id === sent.id)
    expect(creatorView?.attachment?.snapshotUrl).toBe(`/api/creator-space/submissions/${row.id}/messages/${sent.id}/frame`)

    const staffResponse = await discussionFrameResponse(db, row.id, sent.id)
    expect(staffResponse.status).toBe(200)
    expect(staffResponse.headers.get('content-type')).toBe('image/jpeg')
    expect(r2.getPhoto).toHaveBeenCalledWith(snapshotKey)
    expect((await discussionFrameResponse(db, row.id, sent.id, 'f')).status).toBe(200)
    expect((await discussionFrameResponse(db, row.id, sent.id, 'f2')).status).toBe(404)
    expect((await discussionFrameResponse(db, row.id, revision.id)).status).toBe(404)
  })
})
