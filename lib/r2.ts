import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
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

/**
 * Generic S3-compatible object storage — one client for every provider:
 * Cloudflare R2 today, MinIO / openship object storage later. The endpoint
 * decides where objects land, so switching providers is an env change only.
 *
 * Env vars (first alias that is set wins):
 *   S3_ENDPOINT          — S3 API endpoint, e.g. https://<account>.r2.cloudflarestorage.com
 *   S3_ACCESS_KEY        — also S3_ACCESS_KEY_ID / AWS_ACCESS_KEY_ID
 *   S3_SECRET_KEY        — also S3_SECRET_ACCESS_KEY / AWS_SECRET_ACCESS_KEY
 *   S3_BUCKET            — also S3_BUCKET_NAME
 *   S3_PUBLIC_URL        — public base URL used to build photo URLs for agents/UI
 *   S3_REGION            — optional (also AWS_REGION); most providers accept any value
 *
 * R2 mapping: endpoint https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com, region "auto".
 */
function storageEnv() {
  const endpoint = process.env.S3_ENDPOINT
  const accessKey = process.env.S3_ACCESS_KEY ?? process.env.S3_ACCESS_KEY_ID ?? process.env.AWS_ACCESS_KEY_ID
  const secretKey = process.env.S3_SECRET_KEY ?? process.env.S3_SECRET_ACCESS_KEY ?? process.env.AWS_SECRET_ACCESS_KEY
  const bucket = process.env.S3_BUCKET ?? process.env.S3_BUCKET_NAME
  const publicUrl = process.env.S3_PUBLIC_URL
  const region = process.env.S3_REGION ?? process.env.AWS_REGION
  return { endpoint, accessKey, secretKey, bucket, publicUrl, region }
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
  const { endpoint, accessKey, secretKey, region } = storageEnv()
  if (!endpoint || !accessKey || !secretKey) {
    throw new Error(
      'Object storage belum dikonfigurasi: isi S3_ENDPOINT, S3_ACCESS_KEY, S3_SECRET_KEY, S3_BUCKET, S3_PUBLIC_URL (lihat .env.example)',
    )
  }
  return new S3Client({
    ...(maxAttempts !== undefined ? { maxAttempts } : {}),
    region: region || 'auto',
    endpoint,
    credentials: { accessKeyId: accessKey, secretAccessKey: secretKey },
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

export async function deletePhoto(key: string): Promise<void> {
  const { bucket } = storageEnv()
  if (!bucket || !r2Configured()) return // best-effort: tanpa konfigurasi, tidak ada yang dihapus
  await getClient().send(new DeleteObjectCommand({ Bucket: bucket, Key: key }))
}

export function photoPublicUrl(filename: string): string {
  const { publicUrl } = storageEnv()
  if (!publicUrl) throw new Error('S3_PUBLIC_URL belum dikonfigurasi')
  return `${publicUrl.replace(/\/$/, '')}/${filename}`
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
    if ((err as { name?: string }).name === 'NoSuchKey') return null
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
