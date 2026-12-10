import 'server-only'
import { NextResponse } from 'next/server'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import {
  creatorPortalProfiles,
  creators,
  creatorSpaceDiscussionMessages,
  creatorSpaceSubmissions,
  stagedMediaUploads,
  teamMembers,
} from '@/db/schema'
import { sameOriginMutation } from './auth/request-security'
import { memberToView } from './api-team'
import { hasPagePermission } from './pages'
import { discussionPrincipalKey } from './creator-space-storage'
import { mediaTypeFromHeader } from './drive-media-import'
import { ALLOWED_VIDEO_TYPES, PART_SIZE_BYTES, planParts, videoExtensionFor } from './video-upload'
import {
  abortVideoUpload,
  completeVideoUpload,
  createVideoUpload,
  deleteStorageObject,
  getVideoStream,
  objectStorageConfigured,
  presignVideoParts,
  uploadPhoto,
  type CompletedPart,
  type VideoObject,
} from './r2'
import { discussionFrameRoute, storedFrameSnapshotKey } from './discussion-frame-snapshot'
import {
  discussionMediaKindFromKey,
  parseDiscussionFrameAttachment,
  safeDiscussionMediaKey,
  type DiscussionFrameAttachment,
} from './creator-space-types'

export const DISCUSSION_MAX_PHOTO_BYTES = 10 * 1024 * 1024
export const DISCUSSION_MAX_VIDEO_BYTES = 100 * 1024 * 1024

type Transaction = Parameters<Parameters<DbConnection['transaction']>[0]>[0]
type DbOrTx = DbConnection | Transaction

export type DiscussionUploadAuthor = {
  kind: 'staff' | 'creator'
  id: string
}

export interface DiscussionMediaUploadDeps {
  storageConfigured?: () => boolean
  uploadPhoto?: (key: string, bytes: Uint8Array, contentType: string) => Promise<void>
  deleteObject?: (key: string) => Promise<void>
  createMultipart?: (key: string, contentType: string) => Promise<string>
  presignParts?: (key: string, uploadId: string, partNumbers: number[]) => Promise<string[]>
  completeMultipart?: (key: string, uploadId: string, parts: CompletedPart[]) => Promise<void>
  abortMultipart?: (key: string, uploadId: string) => Promise<void>
  getStream?: (key: string, rangeHeader?: string | null) => Promise<VideoObject | null>
}

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
}

export function discussionMediaObjectKey(extension: 'jpg' | 'png' | 'webp' | 'mp4' | 'mov' | 'webm'): string {
  return `discussion/media/${nanoid(21)}.${extension}`
}

export function storedUploadedMediaKey(value: unknown): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const key = (value as Record<string, unknown>).uploadedMediaKey
  return safeDiscussionMediaKey(key) ? key : null
}

export function discussionUploadedMediaRoute(
  mode: 'staff' | 'creator',
  submissionId: string,
  messageId: string,
): string {
  return `/api/creator-space/${mode === 'creator' ? 'submissions' : 'review'}/${encodeURIComponent(submissionId)}/messages/${encodeURIComponent(messageId)}/media`
}

/**
 * Projects a DB-stored discussion attachment into a public DTO: strips internal
 * object keys (`uploadedMediaKey`, `snapshotKey`) and populates authorized app
 * proxy URLs (`mediaUrl` or `snapshotUrl`).
 */
export function toPublicDiscussionAttachment(
  rawStored: unknown,
  mode: 'staff' | 'creator',
  submissionId: string,
  messageId: string,
): DiscussionFrameAttachment | null {
  const parsed = parseDiscussionFrameAttachment(rawStored)
  if (!parsed) return null

  const uploadedKey = storedUploadedMediaKey(rawStored) ?? parsed.uploadedMediaKey ?? null
  if (uploadedKey) {
    const rest: DiscussionFrameAttachment = { ...parsed }
    delete rest.uploadedMediaKey
    return {
      ...rest,
      attachmentOrigin: 'gallery',
      mediaKind: discussionMediaKindFromKey(uploadedKey) ?? rest.mediaKind,
      mediaUrl: discussionUploadedMediaRoute(mode, submissionId, messageId),
    }
  }

  const snapshotKey = storedFrameSnapshotKey(rawStored)
  if (snapshotKey) {
    return {
      ...parsed,
      snapshotUrl: discussionFrameRoute(mode, submissionId, messageId),
    }
  }

  return parsed
}

function isDiscussionMediaMetadata(
  metadata: unknown,
  submissionId: string,
  expectedKind?: 'photo' | 'video',
): boolean {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return false
  const meta = metadata as Record<string, unknown>
  if (meta.purpose !== 'discussion-media' || meta.submissionId !== submissionId) return false
  if (expectedKind && meta.kind !== expectedKind) return false
  return true
}

async function verifyDiscussionUploadAccess(
  db: DbConnection,
  submissionId: string,
  author: DiscussionUploadAuthor,
): Promise<{ ok: true; authorKey: string } | { ok: false; response: NextResponse }> {
  if (!/^[A-Za-z0-9_-]{1,200}$/.test(submissionId)) {
    return { ok: false, response: NextResponse.json({ error: 'Kiriman tidak ditemukan' }, { status: 404 }) }
  }

  const [submission] = await db
    .select({ id: creatorSpaceSubmissions.id, creatorProfileId: creatorSpaceSubmissions.creatorProfileId })
    .from(creatorSpaceSubmissions)
    .where(
      and(
        eq(creatorSpaceSubmissions.id, submissionId),
        ...(author.kind === 'creator' ? [eq(creatorSpaceSubmissions.creatorProfileId, author.id)] : []),
      ),
    )
    .limit(1)

  if (!submission) {
    return { ok: false, response: NextResponse.json({ error: 'Kiriman tidak ditemukan' }, { status: 404 }) }
  }

  if (author.kind === 'creator') {
    const [row] = await db
      .select({ profile: creatorPortalProfiles, creator: creators })
      .from(creatorPortalProfiles)
      .innerJoin(creators, eq(creators.id, creatorPortalProfiles.creatorId))
      .where(eq(creatorPortalProfiles.id, author.id))
      .limit(1)
    if (!row || row.profile.archivedAt || row.creator.archivedAt || row.creator.employmentStatus !== 'freelance') {
      return { ok: false, response: NextResponse.json({ error: 'Creator tidak aktif' }, { status: 403 }) }
    }
  } else {
    const [staff] = await db.select().from(teamMembers).where(eq(teamMembers.id, author.id)).limit(1)
    if (!staff || staff.type !== 'human' || staff.status !== 'active' || !hasPagePermission(memberToView(staff), '/creator-space', 'edit')) {
      return { ok: false, response: NextResponse.json({ error: 'Reviewer tidak aktif' }, { status: 403 }) }
    }
  }

  return { ok: true, authorKey: discussionPrincipalKey(author.kind, author.id) }
}

/**
 * Unified handler for Creator Space discussion gallery uploads:
 * - `POST .../uploads` (multipart/form-data) → direct photo upload (<= 10 MB, magic-byte verified)
 * - `POST .../uploads?action=initiate` → start presigned multipart video upload (<= 100 MB)
 * - `POST .../uploads?action=complete` → complete multipart video upload
 * - `POST .../uploads?action=abort` → abort in-flight multipart video upload
 * - `POST .../uploads?action=discard` → discard an unclaimed staged photo/video
 */
export async function handleDiscussionUploadRequest(
  request: Request,
  db: DbConnection,
  submissionId: string,
  author: DiscussionUploadAuthor,
  deps: DiscussionMediaUploadDeps = {},
): Promise<NextResponse> {
  if (!sameOriginMutation(request)) {
    return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  }

  const access = await verifyDiscussionUploadAccess(db, submissionId, author)
  if (!access.ok) return access.response
  const { authorKey } = access

  if (!(deps.storageConfigured ?? objectStorageConfigured)()) {
    return NextResponse.json({ error: 'Object storage belum dikonfigurasi di server' }, { status: 503 })
  }

  const action = new URL(request.url).searchParams.get('action') ?? 'photo'

  if (action === 'photo') {
    const formData = await request.formData().catch(() => null)
    const entry = formData?.get('file')
    if (!(entry instanceof File)) {
      return NextResponse.json({ error: 'File foto wajib dipilih' }, { status: 400 })
    }
    if (entry.size <= 0) {
      return NextResponse.json({ error: 'File foto kosong' }, { status: 400 })
    }
    if (entry.size > DISCUSSION_MAX_PHOTO_BYTES) {
      return NextResponse.json({ error: 'Ukuran foto maksimal 10 MB' }, { status: 400 })
    }

    const bytes = new Uint8Array(await entry.arrayBuffer())
    if (bytes.byteLength <= 0 || bytes.byteLength > DISCUSSION_MAX_PHOTO_BYTES) {
      return NextResponse.json({ error: 'Ukuran foto maksimal 10 MB' }, { status: 400 })
    }

    const detected = mediaTypeFromHeader(bytes.subarray(0, 64))
    if (!detected || detected.kind !== 'photo' || !['jpg', 'png', 'webp'].includes(detected.extension)) {
      return NextResponse.json({ error: 'Format foto harus JPG, PNG, atau WebP' }, { status: 400 })
    }

    const ext = detected.extension as 'jpg' | 'png' | 'webp'
    const key = discussionMediaObjectKey(ext)
    await db.insert(stagedMediaUploads).values({
      key,
      ownerId: authorKey,
      status: 'uploading',
      metadata: {
        purpose: 'discussion-media',
        submissionId,
        kind: 'photo',
        mime: detected.mime,
        size: bytes.byteLength,
      },
    })

    try {
      await (deps.uploadPhoto ?? uploadPhoto)(key, bytes, detected.mime)
      await db
        .update(stagedMediaUploads)
        .set({ status: 'ready', updatedAt: new Date().toISOString() })
        .where(eq(stagedMediaUploads.key, key))
    } catch {
      await db.delete(stagedMediaUploads).where(eq(stagedMediaUploads.key, key)).catch(() => {})
      return NextResponse.json({ error: 'Gagal mengunggah foto ke storage' }, { status: 502 })
    }

    return NextResponse.json({ key, mediaKind: 'photo' }, { status: 201 })
  }

  if (action === 'initiate') {
    const body = (await request.json().catch(() => null)) as { size?: unknown; contentType?: unknown } | null
    const contentType = typeof body?.contentType === 'string' ? body.contentType.trim() : ''
    const size = typeof body?.size === 'number' ? body.size : NaN

    if (!(ALLOWED_VIDEO_TYPES as readonly string[]).includes(contentType)) {
      return NextResponse.json({ error: 'Format video harus MP4, WebM, atau MOV' }, { status: 400 })
    }
    if (!Number.isSafeInteger(size) || size <= 0) {
      return NextResponse.json({ error: 'File video kosong' }, { status: 400 })
    }
    if (size > DISCUSSION_MAX_VIDEO_BYTES) {
      return NextResponse.json({ error: 'Ukuran video maksimal 100 MB' }, { status: 400 })
    }

    const ext = videoExtensionFor(contentType)
    if (ext !== 'mp4' && ext !== 'mov' && ext !== 'webm') {
      return NextResponse.json({ error: 'Format video harus MP4, WebM, atau MOV' }, { status: 400 })
    }

    const key = discussionMediaObjectKey(ext)
    await db.insert(stagedMediaUploads).values({
      key,
      ownerId: authorKey,
      status: 'initiating',
      metadata: {
        purpose: 'discussion-media',
        submissionId,
        kind: 'video',
        mime: contentType,
        size,
      },
    })

    try {
      const uploadId = await (deps.createMultipart ?? createVideoUpload)(key, contentType)
      await db
        .update(stagedMediaUploads)
        .set({ uploadId, status: 'uploading', updatedAt: new Date().toISOString() })
        .where(eq(stagedMediaUploads.key, key))
      const parts = planParts(size)
      const urls = await (deps.presignParts ?? presignVideoParts)(
        key,
        uploadId,
        parts.map((part) => part.partNumber),
      )
      return NextResponse.json({ key, uploadId, partSize: PART_SIZE_BYTES, urls }, { status: 201 })
    } catch {
      await db.delete(stagedMediaUploads).where(eq(stagedMediaUploads.key, key)).catch(() => {})
      return NextResponse.json({ error: 'Gagal memulai upload video' }, { status: 502 })
    }
  }

  if (action === 'complete') {
    const body = (await request.json().catch(() => null)) as {
      key?: unknown
      uploadId?: unknown
      parts?: unknown
    } | null

    if (
      !body ||
      !safeDiscussionMediaKey(body.key) ||
      discussionMediaKindFromKey(body.key) !== 'video' ||
      typeof body.uploadId !== 'string' ||
      !body.uploadId.trim() ||
      !Array.isArray(body.parts)
    ) {
      return NextResponse.json({ error: 'Payload complete tidak valid' }, { status: 400 })
    }

    const seenPartNumbers = new Set<number>()
    const parts: CompletedPart[] = []
    for (const rawPart of body.parts) {
      if (!rawPart || typeof rawPart !== 'object') {
        return NextResponse.json({ error: 'Daftar part tidak valid' }, { status: 400 })
      }
      const p = rawPart as { partNumber?: unknown; etag?: unknown }
      if (
        typeof p.partNumber !== 'number' ||
        !Number.isInteger(p.partNumber) ||
        p.partNumber < 1 ||
        p.partNumber > 10000 ||
        seenPartNumbers.has(p.partNumber) ||
        typeof p.etag !== 'string' ||
        !p.etag.trim()
      ) {
        return NextResponse.json({ error: 'Daftar part tidak valid' }, { status: 400 })
      }
      seenPartNumbers.add(p.partNumber)
      parts.push({ PartNumber: p.partNumber, ETag: p.etag.trim() })
    }
    if (parts.length === 0) {
      return NextResponse.json({ error: 'Daftar part tidak valid' }, { status: 400 })
    }
    parts.sort((a, b) => a.PartNumber - b.PartNumber)

    const [row] = await db
      .select()
      .from(stagedMediaUploads)
      .where(and(eq(stagedMediaUploads.key, body.key), eq(stagedMediaUploads.ownerId, authorKey)))
      .limit(1)

    if (
      !row ||
      row.uploadId !== body.uploadId ||
      row.operationId !== null ||
      !isDiscussionMediaMetadata(row.metadata, submissionId, 'video')
    ) {
      return NextResponse.json({ error: 'Upload tidak dapat diakses' }, { status: 403 })
    }

    const claimed = await db
      .update(stagedMediaUploads)
      .set({ status: 'completing', updatedAt: new Date().toISOString() })
      .where(
        and(
          eq(stagedMediaUploads.key, body.key),
          eq(stagedMediaUploads.ownerId, authorKey),
          eq(stagedMediaUploads.status, 'uploading'),
          isNull(stagedMediaUploads.operationId),
        ),
      )
      .returning()

    if (claimed.length !== 1) {
      return NextResponse.json({ error: 'Upload sedang diproses atau sudah selesai' }, { status: 409 })
    }

    try {
      await (deps.completeMultipart ?? completeVideoUpload)(body.key, body.uploadId, parts)
      await db
        .update(stagedMediaUploads)
        .set({ status: 'ready', updatedAt: new Date().toISOString() })
        .where(eq(stagedMediaUploads.key, body.key))
    } catch {
      await db
        .update(stagedMediaUploads)
        .set({ status: 'uploading', updatedAt: new Date().toISOString() })
        .where(and(eq(stagedMediaUploads.key, body.key), eq(stagedMediaUploads.status, 'completing')))
        .catch(() => {})
      return NextResponse.json({ error: 'Provider menolak penyelesaian upload video' }, { status: 400 })
    }

    return NextResponse.json({ key: body.key, mediaKind: 'video' }, { status: 201 })
  }

  if (action === 'abort') {
    const body = (await request.json().catch(() => null)) as { key?: unknown; uploadId?: unknown } | null
    if (
      !body ||
      !safeDiscussionMediaKey(body.key) ||
      typeof body.uploadId !== 'string' ||
      !body.uploadId.trim()
    ) {
      return NextResponse.json({ error: 'Payload abort tidak valid' }, { status: 400 })
    }

    const [row] = await db
      .select()
      .from(stagedMediaUploads)
      .where(and(eq(stagedMediaUploads.key, body.key), eq(stagedMediaUploads.ownerId, authorKey)))
      .limit(1)

    if (
      !row ||
      row.uploadId !== body.uploadId ||
      row.operationId !== null ||
      !isDiscussionMediaMetadata(row.metadata, submissionId, 'video')
    ) {
      return NextResponse.json({ error: 'Upload tidak dapat diakses' }, { status: 403 })
    }

    const claimed = await db
      .update(stagedMediaUploads)
      .set({ status: 'aborting', updatedAt: new Date().toISOString() })
      .where(
        and(
          eq(stagedMediaUploads.key, body.key),
          eq(stagedMediaUploads.ownerId, authorKey),
          inArray(stagedMediaUploads.status, ['initiating', 'uploading']),
          isNull(stagedMediaUploads.operationId),
        ),
      )
      .returning()

    if (claimed.length !== 1) {
      return NextResponse.json({ error: 'Upload sedang dipakai' }, { status: 409 })
    }

    await (deps.abortMultipart ?? abortVideoUpload)(body.key, body.uploadId)
    await db.delete(stagedMediaUploads).where(eq(stagedMediaUploads.key, body.key)).catch(() => {})
    return NextResponse.json({ ok: true })
  }

  if (action === 'discard') {
    const body = (await request.json().catch(() => null)) as { key?: unknown } | null
    if (!body || !safeDiscussionMediaKey(body.key)) {
      return NextResponse.json({ error: 'Kunci media tidak valid' }, { status: 400 })
    }

    const [row] = await db
      .select()
      .from(stagedMediaUploads)
      .where(and(eq(stagedMediaUploads.key, body.key), eq(stagedMediaUploads.ownerId, authorKey)))
      .limit(1)

    if (
      !row ||
      row.operationId !== null ||
      !isDiscussionMediaMetadata(row.metadata, submissionId)
    ) {
      return NextResponse.json({ error: 'Upload tidak dapat dihapus' }, { status: 403 })
    }

    const claimed = await db
      .update(stagedMediaUploads)
      .set({ status: 'discarding', updatedAt: new Date().toISOString() })
      .where(
        and(
          eq(stagedMediaUploads.key, body.key),
          eq(stagedMediaUploads.ownerId, authorKey),
          eq(stagedMediaUploads.status, 'ready'),
          isNull(stagedMediaUploads.operationId),
        ),
      )
      .returning()

    if (claimed.length !== 1) {
      return NextResponse.json({ error: 'Lampiran sedang dipakai' }, { status: 409 })
    }

    try {
      await (deps.deleteObject ?? deleteStorageObject)(body.key)
    } catch {
      /* orphan cleanup is best-effort; never block composer discard */
    }
    await db.delete(stagedMediaUploads).where(eq(stagedMediaUploads.key, body.key)).catch(() => {})
    return NextResponse.json({ ok: true })
  }

  return NextResponse.json({ error: 'Aksi upload tidak dikenal' }, { status: 400 })
}

/**
 * Atomically binds an uploaded gallery object to a persisted discussion message
 * inside the caller's DB transaction. Prevents cross-user or cross-submission
 * key reuse and guarantees each upload is attached to at most one message.
 */
export async function claimDiscussionUploadedMedia(
  tx: DbOrTx,
  input: {
    attachment: DiscussionFrameAttachment | null
    submissionId: string
    authorKey: string
    operationId: string
  },
): Promise<void> {
  const key = input.attachment?.uploadedMediaKey
  if (!key) return

  const expectedKind = discussionMediaKindFromKey(key)
  if (!expectedKind || input.attachment?.mediaKind !== expectedKind) {
    throw new Error('Lampiran media tidak valid')
  }

  const [row] = await tx
    .select()
    .from(stagedMediaUploads)
    .where(and(eq(stagedMediaUploads.key, key), eq(stagedMediaUploads.ownerId, input.authorKey)))
    .limit(1)

  if (
    !row ||
    row.status !== 'ready' ||
    row.operationId !== null ||
    !isDiscussionMediaMetadata(row.metadata, input.submissionId, expectedKind)
  ) {
    throw new Error('Lampiran media belum siap atau sudah digunakan')
  }

  const claimed = await tx
    .update(stagedMediaUploads)
    .set({
      operationId: input.operationId,
      status: 'consumed',
      updatedAt: new Date().toISOString(),
    })
    .where(
      and(
        eq(stagedMediaUploads.key, key),
        eq(stagedMediaUploads.ownerId, input.authorKey),
        eq(stagedMediaUploads.status, 'ready'),
        isNull(stagedMediaUploads.operationId),
      ),
    )
    .returning()

  if (claimed.length !== 1) {
    throw new Error('Lampiran media belum siap atau sudah digunakan')
  }
}

/**
 * Authorized proxy streaming a message's uploaded gallery photo or video from
 * private object storage, honoring HTTP `Range` for `<video>` scrubbing.
 */
export async function discussionUploadedMediaResponse(
  request: Request,
  db: DbConnection,
  submissionId: string,
  messageId: string,
  ownerId?: string,
  deps: DiscussionMediaUploadDeps = {},
): Promise<NextResponse> {
  const headers = new Headers({
    'X-Content-Type-Options': 'nosniff',
    'Accept-Ranges': 'bytes',
  })

  if (!/^[A-Za-z0-9_-]{1,200}$/.test(submissionId) || !/^[A-Za-z0-9_-]{1,200}$/.test(messageId)) {
    return new NextResponse('Media lampiran tidak ditemukan', { status: 404, headers })
  }

  const [row] = await db
    .select({ attachment: creatorSpaceDiscussionMessages.attachment })
    .from(creatorSpaceDiscussionMessages)
    .innerJoin(
      creatorSpaceSubmissions,
      eq(creatorSpaceSubmissions.id, creatorSpaceDiscussionMessages.submissionId),
    )
    .where(
      and(
        eq(creatorSpaceDiscussionMessages.id, messageId),
        eq(creatorSpaceDiscussionMessages.submissionId, submissionId),
        ...(ownerId ? [eq(creatorSpaceSubmissions.creatorProfileId, ownerId)] : []),
      ),
    )
    .limit(1)

  const key = storedUploadedMediaKey(row?.attachment)
  if (!key) {
    return new NextResponse('Media lampiran tidak ditemukan', { status: 404, headers })
  }

  const rawRange = request.headers.get('range')
  if (rawRange !== null && !/^bytes=\d*-\d*(?:,\s*\d*-\d*)*$/i.test(rawRange.trim())) {
    headers.set('Cache-Control', 'no-store')
    return new NextResponse('Range tidak valid', { status: 416, headers })
  }

  try {
    const streamObj = await (deps.getStream ?? getVideoStream)(key, rawRange?.trim() || null)
    if (!streamObj) {
      return new NextResponse('Media lampiran tidak ditemukan', { status: 404, headers })
    }
    const ext = key.split('.').pop() ?? ''
    const fallbackMime = MIME_BY_EXTENSION[ext] ?? 'application/octet-stream'
    const contentType =
      streamObj.contentType && streamObj.contentType !== 'application/octet-stream'
        ? streamObj.contentType
        : fallbackMime

    headers.set('Content-Type', contentType)
    if (streamObj.contentLength !== undefined) {
      headers.set('Content-Length', String(streamObj.contentLength))
    }
    if (streamObj.contentRange) {
      headers.set('Content-Range', streamObj.contentRange)
    }
    headers.set('Cache-Control', 'private, max-age=31536000, immutable')
    return new NextResponse(streamObj.body, {
      status: streamObj.contentRange ? 206 : 200,
      headers,
    })
  } catch (err) {
    const detail = err as { name?: string; $metadata?: { httpStatusCode?: number } }
    if (detail.name === 'InvalidRange' || detail.$metadata?.httpStatusCode === 416) {
      headers.set('Cache-Control', 'no-store')
      return new NextResponse('Range tidak valid', { status: 416, headers })
    }
    headers.set('Cache-Control', 'no-store')
    return new NextResponse('Media belum dapat dibaca dari storage', { status: 502, headers })
  }
}
