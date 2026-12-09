import 'server-only'
import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { creatorSpaceDiscussionMessages, creatorSpaceSubmissions } from '@/db/schema'
import { mediaTypeFromHeader } from './drive-media-import'
import { deletePhoto, getPhoto, objectStorageConfigured, uploadPhoto } from './r2'
import type { DiscussionFrameAttachment } from './creator-space-types'

/**
 * Frame attachments follow the review-tool pattern: vector annotations live in
 * the database (message `attachment` JSON), while the base frame image is an
 * immutable snapshot in object storage. Preview playback itself stays on the
 * creator's Google Drive link; only the frame that was reviewed is copied, so
 * the review record survives the creator deleting or unsharing the file.
 */
const KEY_PATTERN = /^discussion\/frames\/[a-f0-9]{40}\.(jpg|png|webp)$/
const THUMBNAIL_HOSTS = new Set(['drive.google.com', 'lh3.googleusercontent.com'])
const MAX_SNAPSHOT_BYTES = 4 * 1024 * 1024
const DEFAULT_TIMEOUT_MS = 8_000
const EXTENSION_BY_MIME: Record<string, 'jpg' | 'png' | 'webp'> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }

export function safeDiscussionFrameKey(key: unknown): key is string {
  return typeof key === 'string' && KEY_PATTERN.test(key)
}

/** Deterministic per send: client retries of the same request reuse one object. */
export function discussionFrameObjectKey(input: { submissionId: string; authorKey: string; requestId: string; fileId: string }, extension: 'jpg' | 'png' | 'webp'): string {
  const digest = createHash('sha256').update(`${input.submissionId}\n${input.authorKey}\n${input.requestId}\n${input.fileId}`).digest('hex').slice(0, 40)
  return `discussion/frames/${digest}.${extension}`
}

/** Drive file id for a Drive-backed frame attachment, from its thumbnail or source link. */
export function frameAttachmentDriveFileId(attachment: DiscussionFrameAttachment): string | null {
  if (attachment.mediaKind !== 'drive') return null
  for (const value of [attachment.mediaUrl, attachment.sourceUrl]) {
    if (!value) continue
    try {
      const url = new URL(value)
      if (url.protocol !== 'https:' || url.hostname !== 'drive.google.com') continue
      const id = /\/file\/d\/([\w-]{10,})/.exec(url.pathname)?.[1] ?? url.searchParams.get('id')
      if (id && /^[\w-]{10,200}$/.test(id)) return id
    } catch { /* try next */ }
  }
  return null
}

export interface FrameSnapshotDeps {
  fetch?: typeof fetch
  upload?: (key: string, bytes: Uint8Array, contentType: string) => Promise<void>
  storageConfigured?: () => boolean
  timeoutMs?: number
}

/**
 * Downloads the public Drive thumbnail. Redirects are followed manually and
 * only to Google thumbnail hosts over HTTPS (no arbitrary server-side fetch).
 */
export async function fetchDriveThumbnail(fileId: string, deps: FrameSnapshotDeps = {}): Promise<{ bytes: Uint8Array; mime: string }> {
  const fetchImpl = deps.fetch ?? fetch
  const signal = AbortSignal.timeout(deps.timeoutMs ?? DEFAULT_TIMEOUT_MS)
  let url = new URL(`https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w1000`)
  for (let hop = 0; hop < 4; hop++) {
    if (url.protocol !== 'https:' || !THUMBNAIL_HOSTS.has(url.hostname) || url.port || url.username || url.password) throw new Error('Host thumbnail tidak diizinkan')
    const response = await fetchImpl(url, { redirect: 'manual', signal, headers: { Accept: 'image/*' } })
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location')
      if (!location) throw new Error('Redirect thumbnail tidak lengkap')
      url = new URL(location, url)
      continue
    }
    if (response.status !== 200 || !response.body) throw new Error('Thumbnail Drive tidak tersedia')
    const declared = Number(response.headers.get('content-length'))
    if (Number.isFinite(declared) && declared > MAX_SNAPSHOT_BYTES) throw new Error('Thumbnail terlalu besar')
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MAX_SNAPSHOT_BYTES) { await reader.cancel(); throw new Error('Thumbnail terlalu besar') }
      chunks.push(value)
    }
    const bytes = new Uint8Array(size)
    let offset = 0
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
    const media = mediaTypeFromHeader(bytes.subarray(0, 64))
    if (!media || media.kind !== 'photo') throw new Error('Thumbnail bukan gambar')
    return { bytes, mime: media.mime }
  }
  throw new Error('Terlalu banyak redirect thumbnail')
}

/**
 * Best-effort snapshot before the message is persisted. Returns the object key,
 * or null when the attachment is not Drive-backed, storage is not configured,
 * or Drive refuses; the message is still sent and falls back to the live link.
 */
export async function snapshotDiscussionFrame(input: { attachment: DiscussionFrameAttachment | null; submissionId: string; authorKey: string; requestId: string }, deps: FrameSnapshotDeps = {}): Promise<string | null> {
  if (!input.attachment) return null
  const fileId = frameAttachmentDriveFileId(input.attachment)
  if (!fileId || !(deps.storageConfigured ?? objectStorageConfigured)()) return null
  try {
    const image = await fetchDriveThumbnail(fileId, deps)
    const key = discussionFrameObjectKey({ submissionId: input.submissionId, authorKey: input.authorKey, requestId: input.requestId, fileId }, EXTENSION_BY_MIME[image.mime] ?? 'jpg')
    await (deps.upload ?? uploadPhoto)(key, image.bytes, image.mime)
    return key
  } catch (error) {
    console.warn('[discussion-frame] snapshot skipped:', error instanceof Error ? error.message : 'unknown error')
    return null
  }
}

/** Removes a snapshot that no stored message references (failed or replayed send). */
export async function discardDiscussionFrame(key: string | null, storedKey: string | null = null): Promise<void> {
  if (!key || key === storedKey || !safeDiscussionFrameKey(key)) return
  try { await deletePhoto(key) } catch { /* orphan is harmless; never fail the request */ }
}

/** Server-only field on the stored attachment JSON; never sent to clients. */
export function storedFrameSnapshotKey(value: unknown): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const key = (value as Record<string, unknown>).snapshotKey
  return safeDiscussionFrameKey(key) ? key : null
}

export function withFrameSnapshotKey(attachment: DiscussionFrameAttachment | null, snapshotKey: string | null | undefined): (DiscussionFrameAttachment & { snapshotKey?: string }) | null {
  if (!attachment) return null
  return safeDiscussionFrameKey(snapshotKey) ? { ...attachment, snapshotKey } : attachment
}

/** Authorized route that proxies the snapshot; public DTOs never carry bucket keys. */
export function discussionFrameRoute(mode: 'staff' | 'creator', submissionId: string, messageId: string): string {
  return `/api/creator-space/${mode === 'creator' ? 'submissions' : 'review'}/${encodeURIComponent(submissionId)}/messages/${encodeURIComponent(messageId)}/frame`
}

export async function discussionFrameResponse(db: DbConnection, submissionId: string, messageId: string, ownerId?: string) {
  const headers = new Headers({ 'X-Content-Type-Options': 'nosniff' })
  if (!/^[A-Za-z0-9_-]{1,200}$/.test(submissionId) || !/^[A-Za-z0-9_-]{1,200}$/.test(messageId)) return new NextResponse('Frame tidak ditemukan', { status: 404, headers })
  const [row] = await db.select({ attachment: creatorSpaceDiscussionMessages.attachment })
    .from(creatorSpaceDiscussionMessages)
    .innerJoin(creatorSpaceSubmissions, eq(creatorSpaceSubmissions.id, creatorSpaceDiscussionMessages.submissionId))
    .where(and(eq(creatorSpaceDiscussionMessages.id, messageId), eq(creatorSpaceDiscussionMessages.submissionId, submissionId), ...(ownerId ? [eq(creatorSpaceSubmissions.creatorProfileId, ownerId)] : [])))
    .limit(1)
  const key = storedFrameSnapshotKey(row?.attachment)
  if (!key) return new NextResponse('Frame tidak ditemukan', { status: 404, headers })
  try {
    const photo = await getPhoto(key)
    if (!photo) return new NextResponse('Frame tidak ditemukan', { status: 404, headers })
    headers.set('Content-Type', photo.contentType)
    // The object key is immutable per message, so the browser may cache it privately.
    headers.set('Cache-Control', 'private, max-age=31536000, immutable')
    return new NextResponse(Buffer.from(photo.bytes), { headers })
  } catch {
    headers.set('Cache-Control', 'no-store')
    return new NextResponse('Frame belum dapat dibaca dari storage', { status: 502, headers })
  }
}
