/**
 * One-shot: upload existing local photo files to R2 (key = filename), then delete the local file.
 * Skips photos whose local file is already gone (assumed already in R2).
 * Fails hard (keeps the local file) if an upload fails.
 * Usage: pnpm tsx scripts/migrate-photos-to-r2.ts
 */
import fs from 'node:fs'
import path from 'node:path'
import { getDb } from '../db'
import { photos } from '../db/schema'
import { photoPublicUrl, r2Configured, uploadPhoto } from '../lib/r2'

// Load .env (tsx does not auto-load it like Next.js does)
const envPath = path.join(process.cwd(), '.env')
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/)
    if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2].trim()
  }
}

const CONTENT_TYPE_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

async function main() {
  if (!r2Configured()) {
    console.error('Env R2 belum lengkap — isi .env dulu (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_PUBLIC_URL).')
    process.exit(1)
  }
  const db = await getDb()
  const allPhotos = await db.select().from(photos)
  const dir = path.join(process.cwd(), 'photos')
  let uploaded = 0
  let alreadyRemote = 0
  for (const photo of allPhotos) {
    const localPath = path.join(dir, photo.filename)
    if (!fs.existsSync(localPath)) {
      console.log(`skip (file lokal tidak ada, anggap sudah di R2): ${photo.filename}`)
      alreadyRemote += 1
      continue
    }
    const buffer = new Uint8Array(fs.readFileSync(localPath))
    const ext = photo.filename.split('.').pop()?.toLowerCase() ?? ''
    const contentType = CONTENT_TYPE_BY_EXT[ext] ?? 'application/octet-stream'
    try {
      await uploadPhoto(photo.filename, buffer, contentType)
      fs.unlinkSync(localPath)
      uploaded += 1
      console.log(`uploaded + local deleted: ${photo.filename} -> ${photoPublicUrl(photo.filename)}`)
    } catch (err) {
      console.error(`GAGAL upload ${photo.filename} (file lokal dipertahankan):`, (err as Error).message)
      process.exit(1)
    }
  }
  console.log(`Selesai: ${uploaded} uploaded, ${alreadyRemote} sudah tanpa file lokal, total ${allPhotos.length} foto di DB`)
  process.exit(0)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
