import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'

function r2Env() {
  const accountId = process.env.R2_ACCOUNT_ID
  const accessKeyId = process.env.R2_ACCESS_KEY_ID
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY
  const bucket = process.env.R2_BUCKET
  const publicUrl = process.env.R2_PUBLIC_URL
  return { accountId, accessKeyId, secretAccessKey, bucket, publicUrl }
}

export function r2Configured(): boolean {
  const { accountId, accessKeyId, secretAccessKey, bucket, publicUrl } = r2Env()
  return Boolean(accountId && accessKeyId && secretAccessKey && bucket && publicUrl)
}

function getClient(): S3Client {
  const { accountId, accessKeyId, secretAccessKey } = r2Env()
  if (!accountId || !accessKeyId || !secretAccessKey) {
    throw new Error('R2 belum dikonfigurasi: isi R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_PUBLIC_URL')
  }
  return new S3Client({
    region: 'auto',
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey },
  })
}

export async function uploadPhoto(key: string, buffer: Uint8Array, contentType: string): Promise<void> {
  const { bucket } = r2Env()
  if (!bucket) throw new Error('R2_BUCKET belum dikonfigurasi')
  await getClient().send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: buffer, ContentType: contentType }))
}

export async function deletePhoto(key: string): Promise<void> {
  const { bucket } = r2Env()
  if (!bucket || !r2Configured()) return // best-effort: tanpa konfigurasi, tidak ada yang dihapus
  await getClient().send(new DeleteObjectCommand({ Bucket: bucket, Key: key }))
}

export function photoPublicUrl(filename: string): string {
  const { publicUrl } = r2Env()
  if (!publicUrl) throw new Error('R2_PUBLIC_URL belum dikonfigurasi')
  return `${publicUrl.replace(/\/$/, '')}/${filename}`
}
