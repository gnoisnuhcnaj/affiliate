import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CopyObjectCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { createReadStream } from 'node:fs'
import { encodedMediaKey, safeMediaObjectKey } from './media-object-key'

/**
 * Generic S3-compatible object storage — one client for every provider:
 * Cloudflare R2 today, MinIO / openship object storage later. The endpoint
 * decides where objects land, so switching providers is an env change only.
 *
 * Native OpenShip environment only (no credential aliases):
 *   S3_ENDPOINT          — S3 API endpoint
 *   S3_ACCESS_KEY_ID     — access key ID
 *   S3_SECRET_ACCESS_KEY — secret access key
 *   S3_BUCKET            — bucket name
 *   S3_PUBLIC_URL        — public base URL for agents/providers, managed separately
 *   S3_REGION            — region, defaults to auto
 *   S3_FORCE_PATH_STYLE  — true/false, defaults to false
 *
 * R2 mapping: endpoint https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com, region "auto".
 */
function storageEnv() {
  const endpoint = process.env.S3_ENDPOINT
  const accessKey = process.env.S3_ACCESS_KEY_ID
  const secretKey = process.env.S3_SECRET_ACCESS_KEY
  const bucket = process.env.S3_BUCKET
  const publicUrl = process.env.S3_PUBLIC_URL
  const region = process.env.S3_REGION
  const pathStyle = process.env.S3_FORCE_PATH_STYLE
  if (pathStyle !== undefined && pathStyle !== '' && pathStyle !== 'true' && pathStyle !== 'false') throw new Error('S3_FORCE_PATH_STYLE harus true atau false')
  const forcePathStyle = pathStyle === 'true'
  return { endpoint, accessKey, secretKey, bucket, publicUrl, region, forcePathStyle }
}

/** Private S3 reads/HEAD do not require a public download URL. */
export function objectStorageConfigured(): boolean {
  const { endpoint, accessKey, secretKey, bucket } = storageEnv()
  return Boolean(endpoint && accessKey && secretKey && bucket)
}

export type StorageProbe =
  | { status: 'available'; bytes?: number; contentType?: string }
  | { status: 'missing' }
  | { status: 'unverified'; reason: 'not_configured' | 'access_denied' | 'bucket_unavailable' | 'provider_unavailable' }

/** HEAD only. A missing bucket or denied request is not proof of object absence. */
export async function probeStorageObject(key: string): Promise<StorageProbe> {
  if (!objectStorageConfigured()) return { status: 'unverified', reason: 'not_configured' }
  const client = getClient(2)
  try {
    const response = await client.send(new HeadObjectCommand({ Bucket: storageEnv().bucket, Key: key }), {
      abortSignal: AbortSignal.timeout(8000),
    })
    return { status: 'available', bytes: response.ContentLength, contentType: response.ContentType }
  } catch (error) {
    const detail = error && typeof error === 'object'
      ? error as { name?: string; $metadata?: { httpStatusCode?: number } }
      : {}
    if (detail.name === 'NoSuchBucket') return { status: 'unverified', reason: 'bucket_unavailable' }
    if (detail.$metadata?.httpStatusCode === 403) return { status: 'unverified', reason: 'access_denied' }
    if (detail.name === 'NoSuchKey' || detail.name === 'NotFound' || detail.$metadata?.httpStatusCode === 404) return { status: 'missing' }
    return { status: 'unverified', reason: 'provider_unavailable' }
  } finally {
    client.destroy()
  }
}

export function r2Configured(): boolean {
  const { endpoint, accessKey, secretKey, bucket, publicUrl } = storageEnv()
  return Boolean(endpoint && accessKey && secretKey && bucket && publicUrl)
}

function getClient(maxAttempts?: number): S3Client {
  const { endpoint, accessKey, secretKey, region, forcePathStyle } = storageEnv()
  if (!endpoint || !accessKey || !secretKey) {
    throw new Error(
      'Object storage belum dikonfigurasi: isi S3_ENDPOINT, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_BUCKET, S3_PUBLIC_URL (lihat .env.example)',
    )
  }
  return new S3Client({
    ...(maxAttempts !== undefined ? { maxAttempts } : {}),
    region: region || 'auto',
    endpoint,
    credentials: { accessKeyId: accessKey, secretAccessKey: secretKey },
    forcePathStyle,
  })
}

export async function uploadPhoto(key: string, buffer: Uint8Array, contentType: string): Promise<void> {
  const { bucket } = storageEnv()
  if (!bucket) throw new Error('S3_BUCKET belum dikonfigurasi')
  await getClient().send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: buffer, ContentType: contentType }))
}

/** Upload a bounded local import without buffering the entire video in memory. */
export async function uploadImportedMedia(key: string, filename: string, contentType: string, size: number): Promise<void> {
  const { bucket } = storageEnv()
  if (!bucket) throw new Error('S3_BUCKET belum dikonfigurasi')
  const stream = createReadStream(filename)
  try { await getClient().send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: stream, ContentType: contentType, ContentLength: size }), { abortSignal: AbortSignal.timeout(120_000) }) }
  finally { stream.destroy() }
}

/** Read a photo's bytes + content type from storage — used to proxy photos through the app. */
export async function getPhoto(key: string): Promise<{ bytes: Uint8Array; contentType: string } | null> {
  const { bucket } = storageEnv()
  if (!bucket) return null
  let res
  try {
    res = await getClient().send(new GetObjectCommand({ Bucket: bucket, Key: key }))
  } catch (err) {
    // A missing object is a clean 404 upstream, not a server error.
    if ((err as { name?: string }).name === 'NoSuchKey') return null
    throw err
  }
  if (!res.Body) return null
  return { bytes: await res.Body.transformToByteArray(), contentType: res.ContentType ?? 'application/octet-stream' }
}

export interface MediaObjectIdentity { etag: string; size: number; contentType: string; sourceEtag?: string; sourceKey?: string }

export async function mediaObjectIdentity(key: string): Promise<MediaObjectIdentity | null> {
  if (!safeMediaObjectKey(key)) throw new Error('Key media tidak valid')
  try {
    const object = await getClient().send(new HeadObjectCommand({ Bucket: storageEnv().bucket, Key: key }), { abortSignal: AbortSignal.timeout(8000) })
    if (!object.ETag || !object.ContentLength || !object.ContentType) throw new Error('Identitas media belum dapat diverifikasi')
    return { etag: object.ETag, size: object.ContentLength, contentType: object.ContentType, ...(object.Metadata?.['source-etag'] ? { sourceEtag: object.Metadata['source-etag'], sourceKey: object.Metadata['source-key'] } : {}) }
  } catch (error) {
    if ((error as { name?: string }).name === 'NotFound' || (error as { name?: string }).name === 'NoSuchKey') return null
    throw error
  }
}

export async function copyMediaObject(sourceKey: string, targetKey: string, expected?: MediaObjectIdentity): Promise<void> {
  if (!safeMediaObjectKey(sourceKey) || !safeMediaObjectKey(targetKey) || sourceKey === targetKey) throw new Error('Key promosi media tidak valid')
  const { bucket } = storageEnv()
  if (!bucket || !objectStorageConfigured()) throw new Error('Object storage belum dikonfigurasi')
  const client = getClient()
  const before = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: sourceKey }))
  if (!before.ETag || !before.ContentLength) throw new Error('Media sumber belum dapat diverifikasi')
  if (expected && (before.ETag !== expected.etag || before.ContentLength !== expected.size || before.ContentType !== expected.contentType)) throw new Error('Media sumber berubah sejak operasi dimulai')
  await client.send(new CopyObjectCommand({ Bucket: bucket, Key: targetKey, CopySource: `${encodeURIComponent(bucket)}/${encodedMediaKey(sourceKey)}`, CopySourceIfMatch: before.ETag, MetadataDirective: 'REPLACE', ContentType: before.ContentType, Metadata: { ...before.Metadata, 'source-etag': before.ETag, 'source-key': sourceKey } }), { abortSignal: AbortSignal.timeout(120_000) })
  const after = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: targetKey }))
  if (after.ContentLength !== before.ContentLength || after.ContentType !== before.ContentType) throw new Error('Hasil promosi media belum dapat diverifikasi')
}

export async function deletePhoto(key: string): Promise<void> {
  const { bucket } = storageEnv()
  if (!bucket || !r2Configured()) return // best-effort: tanpa konfigurasi, tidak ada yang dihapus
  await getClient().send(new DeleteObjectCommand({ Bucket: bucket, Key: key }))
}

/** Delete a private storage object without requiring S3_PUBLIC_URL. */
export async function deleteStorageObject(key: string): Promise<void> {
  const { bucket } = storageEnv()
  if (!bucket || !objectStorageConfigured()) return
  await getClient().send(new DeleteObjectCommand({ Bucket: bucket, Key: key }))
}

export function photoPublicUrl(filename: string): string {
  const { publicUrl } = storageEnv()
  if (!publicUrl) throw new Error('S3_PUBLIC_URL belum dikonfigurasi')
  return `${publicUrl.replace(/\/$/, '')}/${encodedMediaKey(filename)}`
}

// --- Multipart video upload (reel) -----------------------------------------
//
// Videos are too big for the server body limit, so the client PUTs parts
// straight to the bucket using presigned URLs. The server only orchestrates:
// create, hand out signed part URLs, complete or abort.

export async function createVideoUpload(key: string, contentType: string): Promise<string> {
  const { bucket } = storageEnv()
  if (!bucket) throw new Error('S3_BUCKET belum dikonfigurasi')
  const res = await getClient().send(
    new CreateMultipartUploadCommand({ Bucket: bucket, Key: key, ContentType: contentType }),
  )
  if (!res.UploadId) throw new Error('Provider tidak mengembalikan UploadId')
  return res.UploadId
}

/** Presigned PUT URLs, one per part number (1-based), valid for 6 hours. */
export async function presignVideoParts(key: string, uploadId: string, partNumbers: number[]): Promise<string[]> {
  const { bucket } = storageEnv()
  if (!bucket) throw new Error('S3_BUCKET belum dikonfigurasi')
  const client = getClient()
  return Promise.all(
    partNumbers.map((partNumber) =>
      getSignedUrl(client, new UploadPartCommand({ Bucket: bucket, Key: key, UploadId: uploadId, PartNumber: partNumber }), {
        expiresIn: 6 * 60 * 60,
      }),
    ),
  )
}

export interface CompletedPart {
  ETag: string
  PartNumber: number
}

export async function completeVideoUpload(key: string, uploadId: string, parts: CompletedPart[]): Promise<void> {
  const { bucket } = storageEnv()
  if (!bucket) throw new Error('S3_BUCKET belum dikonfigurasi')
  await getClient().send(new CompleteMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId: uploadId, MultipartUpload: { Parts: parts } }))
}

/** Best-effort abort — leftover parts would otherwise be billed forever. */
export async function abortVideoUpload(key: string, uploadId: string): Promise<void> {
  const { bucket } = storageEnv()
  if (!bucket) return
  try {
    await getClient().send(new AbortMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId: uploadId }))
  } catch (error) {
    console.error('abortVideoUpload failed:', error)
  }
}

export interface VideoObject {
  body: ReadableStream
  contentType: string
  contentLength?: number
  contentRange?: string
}

export interface MediaStreamObject {
  body: ReadableStream
  contentType: string
  contentLength?: number
  etag?: string
}

/**
 * Stream any stored media object (photo or video) directly from S3/R2 without
 * buffering the whole payload in memory. Returns null when the object is missing.
 */
export async function getMediaStream(key: string): Promise<MediaStreamObject | null> {
  if (!safeMediaObjectKey(key)) return null
  const { bucket } = storageEnv()
  if (!bucket) return null
  let res
  try {
    res = await getClient().send(new GetObjectCommand({ Bucket: bucket, Key: key }))
  } catch (err) {
    const detail = err as { name?: string; $metadata?: { httpStatusCode?: number } }
    if (detail.name === 'NoSuchKey' || detail.name === 'NotFound' || detail.$metadata?.httpStatusCode === 404) {
      return null
    }
    throw err
  }
  if (!res.Body) return null
  return {
    body: res.Body as ReadableStream,
    contentType: res.ContentType ?? 'application/octet-stream',
    contentLength: res.ContentLength,
    etag: res.ETag,
  }
}

/**
 * Read a video object as a stream, optionally honoring a Range header so the
 * browser can seek while streaming through the app proxy. Returns null when
 * the object does not exist.
 */
export async function getVideoStream(key: string, rangeHeader?: string | null): Promise<VideoObject | null> {
  const { bucket } = storageEnv()
  if (!bucket) return null
  let res
  try {
    res = await getClient().send(new GetObjectCommand({ Bucket: bucket, Key: key, Range: rangeHeader ?? undefined }))
  } catch (err) {
    const detail = err as { name?: string; $metadata?: { httpStatusCode?: number } }
    if (detail.name === 'NoSuchKey' || detail.name === 'NotFound' || detail.$metadata?.httpStatusCode === 404) {
      return null
    }
    throw err
  }
  if (!res.Body) return null
  return {
    body: res.Body as ReadableStream,
    contentType: res.ContentType ?? 'application/octet-stream',
    contentLength: res.ContentLength,
    contentRange: res.ContentRange,
  }
}
