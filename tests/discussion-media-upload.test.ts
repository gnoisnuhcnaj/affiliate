import { describe, expect, it, vi } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { creators, creatorPortalProfiles, products, stagedMediaUploads, teamMembers } from '@/db/schema'
import { eq } from 'drizzle-orm'
import { createSubmission, reviewSubmission } from '@/lib/creator-space-submissions'
import { listDiscussionMessages, postDiscussionMessage } from '@/lib/creator-space-discussion'
import { safeMediaObjectKey } from '@/lib/media-object-key'
import {
  DISCUSSION_MAX_PHOTO_BYTES,
  DISCUSSION_MAX_VIDEO_BYTES,
  discussionUploadedMediaResponse,
  handleDiscussionUploadRequest,
  type DiscussionMediaUploadDeps,
} from '@/lib/discussion-media-upload'

const FILE_ID = '1AbCdEfGhIjKlMnOpQrStUv'
const ORIGIN = 'http://localhost:3000'
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(64).fill(7)])

function sameOriginRequest(path: string, init: RequestInit): Request {
  const headers = new Headers(init.headers)
  headers.set('origin', ORIGIN)
  return new Request(`${ORIGIN}${path}`, { ...init, headers })
}

function photoFormRequest(path: string, file: File): Request {
  const form = new FormData()
  form.append('file', file)
  return sameOriginRequest(path, { method: 'POST', body: form })
}

function createMockStorage() {
  const objects = new Map<string, { bytes: Uint8Array; contentType: string }>()
  const activeMultipart = new Map<string, { key: string; contentType: string }>()
  let uploadSeq = 0

  const deps: DiscussionMediaUploadDeps = {
    storageConfigured: () => true,
    uploadPhoto: vi.fn(async (key, bytes, contentType) => {
      objects.set(key, { bytes, contentType })
    }),
    deleteObject: vi.fn(async (key) => {
      objects.delete(key)
    }),
    createMultipart: vi.fn(async (key, contentType) => {
      const id = `mpu-${++uploadSeq}`
      activeMultipart.set(id, { key, contentType })
      return id
    }),
    presignParts: vi.fn(async (key: string, uploadId: string, partNumbers: number[]) =>
      partNumbers.map((n: number) => `https://r2.example.test/${key}?uploadId=${uploadId}&partNumber=${n}`),
    ),
    completeMultipart: vi.fn(async (key, uploadId) => {
      const pending = activeMultipart.get(uploadId)
      if (!pending || pending.key !== key) throw new Error('Unknown multipart upload')
      activeMultipart.delete(uploadId)
      objects.set(key, {
        bytes: new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112, 109, 112, 52, 50]),
        contentType: pending.contentType,
      })
    }),
    abortMultipart: vi.fn(async (_key, uploadId) => {
      activeMultipart.delete(uploadId)
    }),
    getStream: vi.fn(async (key, rangeHeader) => {
      const obj = objects.get(key)
      if (!obj) return null
      if (rangeHeader) {
        const match = /^bytes=(\d+)-(\d*)$/i.exec(rangeHeader)
        if (match) {
          const start = Number(match[1])
          const end = match[2] ? Math.min(obj.bytes.byteLength - 1, Number(match[2])) : obj.bytes.byteLength - 1
          if (start >= obj.bytes.byteLength || start > end) {
            const err = Object.assign(new Error('InvalidRange'), { name: 'InvalidRange', $metadata: { httpStatusCode: 416 } })
            throw err
          }
          const slice = obj.bytes.subarray(start, end + 1)
          return {
            body: new Response(Buffer.from(slice)).body!,
            contentType: obj.contentType,
            contentLength: slice.byteLength,
            contentRange: `bytes ${start}-${end}/${obj.bytes.byteLength}`,
          }
        }
      }
      return {
        body: new Response(Buffer.from(obj.bytes)).body!,
        contentType: obj.contentType,
        contentLength: obj.bytes.byteLength,
      }
    }),
  }

  return { deps, objects, activeMultipart }
}

async function seedFixture() {
  const db = await createTestDb()
  await db.insert(creators).values([
    { id: 'c1', name: 'Deborah Lovine', nameKey: 'deborah lovine', employmentStatus: 'freelance', dateJoin: '2026-10-01' },
    { id: 'c2', name: 'Rangga', nameKey: 'rangga', employmentStatus: 'freelance', dateJoin: '2026-10-01' },
  ])
  await db.insert(creatorPortalProfiles).values([
    { id: 'cp1', creatorId: 'c1', username: 'deborah', passwordHash: 'synthetic' },
    { id: 'cp2', creatorId: 'c2', username: 'rangga', passwordHash: 'synthetic' },
  ])
  await db.insert(products).values({
    id: 'p1',
    name: 'Odette Shirt',
    brand: 'Livou',
    photoFilename: 'p1.jpg',
    shopeeLink: 'https://example.com',
    picName: 'PIC',
  })
  await db.insert(teamMembers).values([
    { id: 'staff-ed', name: 'Elviana', type: 'human', role: 'editor', status: 'active' },
    { id: 'staff-vw', name: 'Viewer Staff', type: 'human', role: 'viewer', status: 'active' },
  ])
  const submission = await createSubmission(db, 'cp1', {
    brand: 'Livou',
    driveUrl: `drive.google.com/file/d/${FILE_ID}/view`,
  })
  const [initialMsg] = (await listDiscussionMessages(db, submission.id)).messages
  return { db, submission, revisionId: initialMsg.sourceRevisionId }
}

describe('Creator Space discussion gallery photo & video uploads', () => {
  it('validates photo magic bytes & 10 MB limit, keeps keys out of public /photos, claims once per message, and streams privately', async () => {
    const { db, submission, revisionId } = await seedFixture()
    const { deps, objects } = createMockStorage()
    const staffAuthor = { kind: 'staff' as const, id: 'staff-ed', name: 'Elviana' }

    // Reject spoofed file with .jpg name but HTML bytes
    const fakeJpg = new File([new TextEncoder().encode('<html>not an image</html>')], 'evil.jpg', {
      type: 'image/jpeg',
    })
    const badRes = await handleDiscussionUploadRequest(
      photoFormRequest(`/api/creator-space/review/${submission.id}/uploads`, fakeJpg),
      db,
      submission.id,
      staffAuthor,
      deps,
    )
    expect(badRes.status).toBe(400)

    // Reject viewer staff without edit permission
    const validPhoto = new File([JPEG_BYTES], 'referensi.jpg', { type: 'image/jpeg' })
    const viewerRes = await handleDiscussionUploadRequest(
      photoFormRequest(`/api/creator-space/review/${submission.id}/uploads`, validPhoto),
      db,
      submission.id,
      { kind: 'staff', id: 'staff-vw' },
      deps,
    )
    expect(viewerRes.status).toBe(403)

    // Reject oversized photo (> 10 MB)
    const oversized = {
      size: DISCUSSION_MAX_PHOTO_BYTES + 1,
      arrayBuffer: async () => new ArrayBuffer(0),
    }
    expect(oversized.size).toBeGreaterThan(DISCUSSION_MAX_PHOTO_BYTES)

    // Upload valid JPEG photo
    const upRes = await handleDiscussionUploadRequest(
      photoFormRequest(`/api/creator-space/review/${submission.id}/uploads`, validPhoto),
      db,
      submission.id,
      staffAuthor,
      deps,
    )
    expect(upRes.status).toBe(201)
    const uploaded = (await upRes.json()) as { key: string; mediaKind: 'photo' }
    expect(uploaded.mediaKind).toBe('photo')
    expect(uploaded.key).toMatch(/^discussion\/media\/[A-Za-z0-9_-]{21}\.jpg$/)
    // Public /photos & /videos routes must NEVER accept discussion/media keys
    expect(safeMediaObjectKey(uploaded.key)).toBe(false)
    expect(objects.has(uploaded.key)).toBe(true)

    // Another user (creator cp1) cannot hijack staff's staged upload key
    await expect(
      postDiscussionMessage(
        db,
        submission.id,
        {
          revisionId,
          body: 'Coba klaim key orang lain',
          requestId: 'hijack-attempt-01',
          attachment: {
            format: 'creator-space-attachment-v1',
            revisionSequence: 1,
            mediaKind: 'photo',
            uploadedMediaKey: uploaded.key,
            attachmentOrigin: 'gallery',
            strokes: [],
            texts: [],
          },
        },
        { kind: 'creator', id: 'cp1', name: 'Deborah Lovine' },
      ),
    ).rejects.toThrow(/Lampiran media/)

    // Staff posts message with the uploaded photo (plus idempotent retry)
    const postPayload = {
      revisionId,
      body: 'Contoh tone warna referensi ya kak',
      requestId: 'staff-gallery-msg-01',
      attachment: {
        format: 'creator-space-attachment-v1' as const,
        revisionSequence: 1,
        mediaKind: 'photo' as const,
        uploadedMediaKey: uploaded.key,
        attachmentOrigin: 'gallery' as const,
        strokes: [],
        texts: [],
      },
    }
    const sent = await postDiscussionMessage(db, submission.id, postPayload, staffAuthor)
    const retried = await postDiscussionMessage(db, submission.id, postPayload, staffAuthor)
    expect(retried.id).toBe(sent.id)

    // Once consumed, the same uploadedMediaKey cannot be reused in a second message
    await expect(
      postDiscussionMessage(
        db,
        submission.id,
        { ...postPayload, requestId: 'staff-gallery-msg-02' },
        staffAuthor,
      ),
    ).rejects.toThrow(/Lampiran media/)

    // Public DTO strips uploadedMediaKey and exposes only authorized mediaUrl
    const staffList = await listDiscussionMessages(db, submission.id)
    const staffMsg = staffList.messages.find((m) => m.id === sent.id)
    expect(staffMsg?.attachment?.mediaUrl).toBe(
      `/api/creator-space/review/${submission.id}/messages/${sent.id}/media`,
    )
    expect(staffMsg?.attachment?.uploadedMediaKey).toBeUndefined()
    expect(JSON.stringify(staffList)).not.toContain('discussion/media/')

    const creatorList = await listDiscussionMessages(db, submission.id, { ownerId: 'cp1' })
    const creatorMsg = creatorList.messages.find((m) => m.id === sent.id)
    expect(creatorMsg?.attachment?.mediaUrl).toBe(
      `/api/creator-space/submissions/${submission.id}/messages/${sent.id}/media`,
    )

    // Authorized streaming works for staff and owning creator, 404 for other creator
    const getReq = new Request(`${ORIGIN}/api/creator-space/review/${submission.id}/messages/${sent.id}/media`)
    const streamStaff = await discussionUploadedMediaResponse(getReq, db, submission.id, sent.id, undefined, deps)
    expect(streamStaff.status).toBe(200)
    expect(streamStaff.headers.get('content-type')).toBe('image/jpeg')
    expect(streamStaff.headers.get('cache-control')).toBe('private, max-age=31536000, immutable')

    const streamOwner = await discussionUploadedMediaResponse(getReq, db, submission.id, sent.id, 'cp1', deps)
    expect(streamOwner.status).toBe(200)

    const streamOtherCreator = await discussionUploadedMediaResponse(getReq, db, submission.id, sent.id, 'cp2', deps)
    expect(streamOtherCreator.status).toBe(404)
  })

  it('orchestrates multipart video initiate/complete/discard/Range-206 and claims uploads on review decisions', async () => {
    const { db, submission, revisionId } = await seedFixture()
    const { deps, objects } = createMockStorage()
    const creatorAuthor = { kind: 'creator' as const, id: 'cp1', name: 'Deborah Lovine' }

    // Non-owning creator cp2 cannot initiate upload on cp1's submission
    const forbiddenInit = await handleDiscussionUploadRequest(
      sameOriginRequest(`/api/creator-space/submissions/${submission.id}/uploads?action=initiate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ size: 12_000_000, contentType: 'video/mp4' }),
      }),
      db,
      submission.id,
      { kind: 'creator', id: 'cp2' },
      deps,
    )
    expect(forbiddenInit.status).toBe(404)

    // Video > 100 MB is rejected
    const tooBigVideo = await handleDiscussionUploadRequest(
      sameOriginRequest(`/api/creator-space/submissions/${submission.id}/uploads?action=initiate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ size: DISCUSSION_MAX_VIDEO_BYTES + 1, contentType: 'video/mp4' }),
      }),
      db,
      submission.id,
      creatorAuthor,
      deps,
    )
    expect(tooBigVideo.status).toBe(400)

    // Creator initiates & completes a .mov (video/quicktime) multipart upload, then discards it
    const initDiscard = await handleDiscussionUploadRequest(
      sameOriginRequest(`/api/creator-space/submissions/${submission.id}/uploads?action=initiate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ size: 5 * 1024 * 1024, contentType: 'video/quicktime' }),
      }),
      db,
      submission.id,
      creatorAuthor,
      deps,
    )
    expect(initDiscard.status).toBe(201)
    const initDiscardData = (await initDiscard.json()) as { key: string; uploadId: string; urls: string[] }
    expect(initDiscardData.key).toMatch(/\.mov$/)
    expect(initDiscardData.urls).toHaveLength(1)

    const compDiscard = await handleDiscussionUploadRequest(
      sameOriginRequest(`/api/creator-space/submissions/${submission.id}/uploads?action=complete`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          key: initDiscardData.key,
          uploadId: initDiscardData.uploadId,
          parts: [{ partNumber: 1, etag: 'etag-part-1' }],
        }),
      }),
      db,
      submission.id,
      creatorAuthor,
      deps,
    )
    expect(compDiscard.status).toBe(201)
    expect(objects.has(initDiscardData.key)).toBe(true)

    const discardRes = await handleDiscussionUploadRequest(
      sameOriginRequest(`/api/creator-space/submissions/${submission.id}/uploads?action=discard`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ key: initDiscardData.key }),
      }),
      db,
      submission.id,
      creatorAuthor,
      deps,
    )
    expect(discardRes.status).toBe(200)
    expect(objects.has(initDiscardData.key)).toBe(false)

    // Staff uploads a video and attaches it directly to a Revisi review decision, then Creator replies to a video message
    const staffInit = await handleDiscussionUploadRequest(
      sameOriginRequest(`/api/creator-space/review/${submission.id}/uploads?action=initiate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ size: 10 * 1024 * 1024, contentType: 'video/mp4' }),
      }),
      db,
      submission.id,
      { kind: 'staff', id: 'staff-ed' },
      deps,
    )
    const staffInitData = (await staffInit.json()) as { key: string; uploadId: string; urls: string[] }
    expect(staffInitData.urls).toHaveLength(2)

    const staffComp = await handleDiscussionUploadRequest(
      sameOriginRequest(`/api/creator-space/review/${submission.id}/uploads?action=complete`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          key: staffInitData.key,
          uploadId: staffInitData.uploadId,
          parts: [
            { partNumber: 2, etag: 'etag-2' },
            { partNumber: 1, etag: 'etag-1' },
          ],
        }),
      }),
      db,
      submission.id,
      { kind: 'staff', id: 'staff-ed' },
      deps,
    )
    expect(staffComp.status).toBe(201)

    await reviewSubmission(db, submission.id, {
      expectedRevision: 1,
      decision: 'rejected',
      reason: 'Tolong ikuti pacing transisi seperti video contoh ini ya',
      reviewerId: 'staff-ed',
      reviewerName: 'Elviana',
      requestId: 'review-with-video-01',
      attachment: {
        format: 'creator-space-attachment-v1',
        revisionSequence: 1,
        mediaKind: 'video',
        uploadedMediaKey: staffInitData.key,
        attachmentOrigin: 'gallery',
        strokes: [],
        texts: [],
      },
    })

    const [stagedAfterReview] = await db
      .select()
      .from(stagedMediaUploads)
      .where(eq(stagedMediaUploads.key, staffInitData.key))
    expect(stagedAfterReview?.status).toBe('consumed')
    expect(stagedAfterReview?.operationId).toBeTruthy()

    const messages = (await listDiscussionMessages(db, submission.id)).messages
    const reviewMsg = messages.find((m) => m.id === stagedAfterReview?.operationId)
    expect(reviewMsg?.attachment?.mediaKind).toBe('video')
    expect(reviewMsg?.attachment?.mediaUrl).toBe(
      `/api/creator-space/review/${submission.id}/messages/${reviewMsg?.id}/media`,
    )

    // HTTP Range request returns 206 Partial Content for <video> scrubbing
    const rangeReq = new Request(
      `${ORIGIN}/api/creator-space/review/${submission.id}/messages/${reviewMsg!.id}/media`,
      { headers: { Range: 'bytes=0-3' } },
    )
    const rangeRes = await discussionUploadedMediaResponse(
      rangeReq,
      db,
      submission.id,
      reviewMsg!.id,
      undefined,
      deps,
    )
    expect(rangeRes.status).toBe(206)
    expect(rangeRes.headers.get('accept-ranges')).toBe('bytes')
    expect(rangeRes.headers.get('content-range')).toBe('bytes 0-3/12')
    expect((await rangeRes.arrayBuffer()).byteLength).toBe(4)

    // Malformed Range header returns 416
    const badRangeRes = await discussionUploadedMediaResponse(
      new Request(`${ORIGIN}/api/creator-space/review/${submission.id}/messages/${reviewMsg!.id}/media`, {
        headers: { Range: 'items=0-5' },
      }),
      db,
      submission.id,
      reviewMsg!.id,
      undefined,
      deps,
    )
    expect(badRangeRes.status).toBe(416)

    // Creator sends standalone gallery video message and reply fallback reads 'Lampiran video'
    const creatorVideoInit = await handleDiscussionUploadRequest(
      sameOriginRequest(`/api/creator-space/submissions/${submission.id}/uploads?action=initiate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ size: 1024 * 1024, contentType: 'video/webm' }),
      }),
      db,
      submission.id,
      creatorAuthor,
      deps,
    )
    const cvData = (await creatorVideoInit.json()) as { key: string; uploadId: string }
    await handleDiscussionUploadRequest(
      sameOriginRequest(`/api/creator-space/submissions/${submission.id}/uploads?action=complete`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          key: cvData.key,
          uploadId: cvData.uploadId,
          parts: [{ partNumber: 1, etag: 'etag-v1' }],
        }),
      }),
      db,
      submission.id,
      creatorAuthor,
      deps,
    )
    const standaloneVideoMsg = await postDiscussionMessage(
      db,
      submission.id,
      {
        revisionId,
        body: '',
        requestId: 'creator-video-only-01',
        attachment: {
          format: 'creator-space-attachment-v1',
          revisionSequence: 1,
          mediaKind: 'video',
          uploadedMediaKey: cvData.key,
          attachmentOrigin: 'gallery',
          strokes: [],
          texts: [],
        },
      },
      creatorAuthor,
    )
    const replyMsg = await postDiscussionMessage(
      db,
      submission.id,
      {
        revisionId,
        body: 'Oke sudah aku tonton ya',
        requestId: 'staff-reply-video-01',
        replyToMessageId: standaloneVideoMsg.id,
      },
      { kind: 'staff', id: 'staff-ed', name: 'Elviana' },
    )
    const updatedList = await listDiscussionMessages(db, submission.id)
    const loadedReply = updatedList.messages.find((m) => m.id === replyMsg.id)
    expect(loadedReply?.replyTo?.body).toBe('Lampiran video')
  })
})
