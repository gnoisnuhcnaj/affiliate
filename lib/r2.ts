import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'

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

export function r2Configured(): boolean {
  const { endpoint, accessKey, secretKey, bucket, publicUrl } = storageEnv()
  return Boolean(endpoint && accessKey && secretKey && bucket && publicUrl)
}

function getClient(): S3Client {
  const { endpoint, accessKey, secretKey, region } = storageEnv()
  if (!endpoint || !accessKey || !secretKey) {
    throw new Error(
      'Object storage belum dikonfigurasi: isi S3_ENDPOINT, S3_ACCESS_KEY, S3_SECRET_KEY, S3_BUCKET, S3_PUBLIC_URL (lihat .env.example)',
    )
  }
  return new S3Client({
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
