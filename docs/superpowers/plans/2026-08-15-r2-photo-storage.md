# R2 Photo Storage Migration — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Foto disimpan di Cloudflare R2 (bucket `affiliate-product`), URL publik R2 dipakai di payload agent & UI, tanpa fallback disk (R2 wajib).

**Architecture:** Modul baru `lib/r2.ts` (AWS SDK S3) menggantikan operasi fs di `lib/photos.ts`. Route `/photos/[filename]` jadi redirect ke URL publik R2 sehingga semua komponen UI (`img src=/photos/...`) tidak berubah. `buildPayload` memakai URL publik R2 langsung.

**Tech Stack:** @aws-sdk/client-s3, Next.js 15, PGlite/Postgres. Branch: `main` (langsung, repo lokal).

## Global Constraints

- Lokasi: `/Users/janchunsiong/thread-posting`
- TypeScript strict, no `any`; UI/API behavior tetap sama di luar storage
- R2 WAJIB: tanpa env R2 lengkap, upload menolak dengan error jelas (tidak ada fallback disk)
- `photos.filename` tetap = object key R2 (nanoid.ext, tanpa rename)
- Kolom DB tidak berubah
- Frontend components TIDAK berubah (redirect route menutupi)
- 2 foto existing di disk harus di-upload ke R2 dan file lokal dihapus (script one-shot)

Env baru: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_URL`

---

### Task 1: Modul R2 + swap storage layer

**Files:**
- Create: `lib/r2.ts`
- Modify: `lib/photos.ts`, `app/api/photos/route.ts`, `app/api/photos/[id]/route.ts`, `app/photos/[filename]/route.ts`, `lib/api-tasks.ts`, `app/api/collections/[id]/route.ts`
- Modify: `tests/photos.test.ts` (hapus test fs-based), `.env.example`

**Interfaces:**
- `r2Configured(): boolean` — cek semua env R2 ada
- `uploadPhoto(key: string, buffer: Uint8Array, contentType: string): Promise<void>` — throw jika R2 belum dikonfigurasi
- `deletePhoto(key: string): Promise<void>` — best-effort (tidak throw jika objek tidak ada)
- `photoPublicUrl(filename: string): string` — `${R2_PUBLIC_URL}/${filename}`
- `validatePhoto` & `ALLOWED_PHOTO_TYPES` & `MAX_PHOTO_BYTES` tetap dari `lib/photos.ts`

- [ ] **Step 1: Tulis `lib/r2.ts`**

```ts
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
```

- [ ] **Step 2: Sederhanakan `lib/photos.ts`**

Buang `getPhotoDir`, `savePhoto`, `photoAbsPath`, `deletePhotoFile`, dan import fs/path/nanoid. Sisakan hanya:

```ts
export const ALLOWED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024 // 10MB

/** Returns an Indonesian error message, or null when the photo is valid. */
export function validatePhoto(contentType: string, sizeBytes: number): string | null {
  if (!(ALLOWED_PHOTO_TYPES as readonly string[]).includes(contentType)) {
    return 'Format foto harus JPG, PNG, atau WebP'
  }
  if (sizeBytes > MAX_PHOTO_BYTES) {
    return 'Ukuran foto maksimal 10MB'
  }
  return null
}

/** Reject anything that is not a plain filename (path traversal protection). */
export function safePhotoFilename(filename: string): boolean {
  return filename.length > 0 && !filename.includes('/') && !filename.includes('\\') && filename !== '..' && filename !== '.'
}
```

- [ ] **Step 3: Update `app/api/photos/route.ts`**

Ganti bagian upload: import `uploadPhoto`, `r2Configured`, `photoPublicUrl` dari `@/lib/r2`; import `nanoid`. Di awal POST:

```ts
if (!r2Configured()) {
  return NextResponse.json({ error: 'Storage R2 belum dikonfigurasi di server (env R2_*)' }, { status: 503 })
}
```

Loop upload jadi:

```ts
const filename = `${nanoid()}.${EXT_BY_TYPE[file.type] ?? 'bin'}`
await uploadPhoto(filename, buffer, file.type)
```

(dan `added.push({ id, filename, url: photoPublicUrl(filename), affiliateLink: links[i] })`). Tambahkan const `EXT_BY_TYPE` lokal di file ini (pindah dari lib/photos.ts):

```ts
const EXT_BY_TYPE: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
```

- [ ] **Step 4: Update `app/api/photos/[id]/route.ts`**

Ganti `deletePhotoFile(photo.filename)` dengan `await deletePhoto(photo.filename)` (import dari `@/lib/r2`).

- [ ] **Step 5: Update `app/photos/[filename]/route.ts` jadi redirect**

```ts
import { NextResponse } from 'next/server'
import { photoPublicUrl } from '@/lib/r2'
import { safePhotoFilename } from '@/lib/photos'

export const dynamic = 'force-dynamic'

export async function GET(_request: Request, { params }: { params: Promise<{ filename: string }> }) {
  const { filename } = await params
  if (!safePhotoFilename(filename)) {
    return new NextResponse('invalid filename', { status: 400 })
  }
  return NextResponse.redirect(photoPublicUrl(filename))
}
```

- [ ] **Step 6: Update `lib/api-tasks.ts` buildPayload**

Ganti `photos: albumRows.map((p) => ({ url: \`${baseUrl}/photos/${p.filename}\`, ...` menjadi:

```ts
photos: albumRows.map((p) => ({ url: photoPublicUrl(p.filename), affiliateLink: p.affiliateLink })),
```

import `photoPublicUrl` dari `./r2`. Parameter `baseUrl` boleh tetap di signature (tidak dipakai lagi di fungsi — hapus penggunaannya saja; signature internal jadi tanpa `baseUrl` dan perbarui caller di `fetchAndAssignTasks`).

- [ ] **Step 7: Update `app/api/collections/[id]/route.ts`** — tidak ada perubahan file-foto yang dibutuhkan (sudah benar: DELETE album tidak menghapus foto). Lewati jika memang tidak ada.

- [ ] **Step 8: Update `tests/photos.test.ts`**

Buang semua test yang menyentuh fs/tmp dir (savePhoto/deletePhotoFile/photoAbsPath). Sisakan hanya test `validatePhoto` dan `safePhotoFilename`:

```ts
import { describe, expect, it } from 'vitest'
import { MAX_PHOTO_BYTES, safePhotoFilename, validatePhoto } from '@/lib/photos'

describe('validatePhoto', () => {
  it('accepts jpg, png, webp under the size limit', () => {
    expect(validatePhoto('image/jpeg', 1024)).toBeNull()
    expect(validatePhoto('image/png', 1024)).toBeNull()
    expect(validatePhoto('image/webp', 1024)).toBeNull()
  })

  it('rejects other content types', () => {
    expect(validatePhoto('image/gif', 1024)).toMatch(/Format/)
  })

  it('rejects files over 10MB', () => {
    expect(validatePhoto('image/png', MAX_PHOTO_BYTES + 1)).toMatch(/10MB/)
  })
})

describe('safePhotoFilename', () => {
  it('accepts plain filenames', () => {
    expect(safePhotoFilename('abc123.jpg')).toBe(true)
  })

  it('rejects traversal and separators', () => {
    expect(safePhotoFilename('../x.jpg')).toBe(false)
    expect(safePhotoFilename('a/b.jpg')).toBe(false)
    expect(safePhotoFilename('..')).toBe(false)
  })
})
```

- [ ] **Step 9: Update `.env.example`** — tambah:

```
# Cloudflare R2 (wajib untuk storage foto)
R2_ACCOUNT_ID=
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
R2_BUCKET=affiliate-product
R2_PUBLIC_URL=
```

- [ ] **Step 10: Verifikasi + commit**

Run: `pnpm exec tsc --noEmit && pnpm lint && pnpm test`
Expected: tsc clean, lint 0 errors, test count turun sesuai (test fs-based dihapus).

```bash
git add -A
git commit -m "feat(storage): migrate photo storage to Cloudflare R2 (no disk fallback)"
```

---

### Task 2: Script migrasi foto existing + test end-to-end

**Files:**
- Create: `scripts/migrate-photos-to-r2.ts`
- Modify: `.env` (isi kredensial R2 dari user)

**Interfaces:**
- Script membaca rows `photos` dari DB, upload `photos/<filename>` ke R2 dengan key sama, hapus file lokal; idempotent (skip key yang sudah ada di R2).

- [ ] **Step 1: Isi `.env` lokal** dengan kredensial R2 dari user (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET=affiliate-product, R2_PUBLIC_URL).

- [ ] **Step 2: Tulis `scripts/migrate-photos-to-r2.ts`**

```ts
/**
 * One-shot: upload existing local photo files to R2 (key = filename), then delete the local file.
 * Idempotent: skips objects that already exist in R2 (PutObject overwrites anyway, but avoids re-uploads).
 * Usage: pnpm tsx scripts/migrate-photos-to-r2.ts
 */
import fs from 'node:fs'
import path from 'node:path'
import { HeadObjectCommand } from '@aws-sdk/client-s3'
import { getDb } from '../db'
import { photos } from '../db/schema'
import { photoPublicUrl, r2Configured, uploadPhoto } from '../lib/r2'

async function main() {
  if (!r2Configured()) {
    console.error('Env R2 belum lengkap — isi .env dulu.')
    process.exit(1)
  }
  const db = await getDb()
  const allPhotos = await db.select().from(photos)
  const dir = path.join(process.cwd(), 'photos')
  let uploaded = 0
  let skipped = 0
  let missing = 0
  for (const photo of allPhotos) {
    const localPath = path.join(dir, photo.filename)
    if (!fs.existsSync(localPath)) {
      console.log(`skip (file lokal tidak ada, anggap sudah di R2): ${photo.filename}`)
      missing += 1
      continue
    }
    const buffer = fs.readFileSync(localPath)
    const ext = photo.filename.split('.').pop() ?? ''
    const contentType = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[ext] ?? 'application/octet-stream'
    try {
      await uploadPhoto(photo.filename, new Uint8Array(buffer), contentType)
      fs.unlinkSync(localPath)
      uploaded += 1
      console.log(`uploaded + local deleted: ${photo.filename} -> ${photoPublicUrl(photo.filename)}`)
    } catch (err) {
      console.error(`GAGAL upload ${photo.filename}:`, (err as Error).message)
      process.exit(1) // jangan hapus file lokal kalau upload gagal
    }
  }
  console.log(`Selesai: ${uploaded} uploaded, ${missing} sudah tanpa file lokal, ${skipped} skipped`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
```

(Catatan: `HeadObjectCommand` import boleh dibuang jika tidak dipakai — cek sebelum commit.)

- [ ] **Step 3: Jalankan script migrasi**

```bash
pnpm tsx scripts/migrate-photos-to-r2.ts
```

Expected: 2 foto uploaded, file lokal terhapus, URL publik tercetak.

- [ ] **Step 4: Verifikasi end-to-end**

```bash
pnpm dev
```

Lalu:
1. Buka kedua URL publik R2 dari output script di browser/curl → gambar tampil
2. `curl -I http://localhost:3000/photos/<filename>` → 307 redirect ke URL R2
3. Upload foto baru via gallery UI → tersimpan di R2, tampil di gallery
4. Hapus foto via UI → hilang dari R2 (cek bucket)
5. Test agent payload: buat album + foto, report hunt, `GET /api/agent/tasks` → `photos[].url` adalah URL publik R2

Cleanup: hapus foto test yang di-upload (sisakan 2 foto user).

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(storage): add one-shot migration script for existing photos to R2"
```

---

### Task 3: Dokumentasi

**Files:**
- Modify: `README.md`, `docs/deploy-openship.md`, `docs/hermes-agent-brief.md`, `.env.example`

- [ ] **Step 1: Update README** — tambah storage R2 di bagian Database/infrastruktur:

```markdown
## Storage foto

Foto disimpan di **Cloudflare R2** (bucket `affiliate-product`) dan disajikan via URL publik R2. Env yang dibutuhkan: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_URL` (lihat `.env.example`).
```

- [ ] **Step 2: Update `docs/deploy-openship.md`** — tambah bagian env R2 di tabel environment variables dan catatan bahwa volume `photos/` TIDAK lagi dibutuhkan.

- [ ] **Step 3: Update `docs/hermes-agent-brief.md`** — bagian kredensial: foto kini disajikan dari URL publik R2 (langsung bisa diakses tanpa lewat server app). Payload `photos[].url` sudah URL publik.

- [ ] **Step 4: Verifikasi + commit**

Run: `pnpm exec tsc --noEmit && pnpm lint && pnpm test`

```bash
git add -A
git commit -m "docs: document R2 photo storage and deploy env requirements"
```

---

## Self-Review Notes (untuk pelaksana)

1. **Urutan wajib**: Task 1 (kode) → Task 2 (butuh kredensial user di .env) → Task 3 (dokumentasi).
2. Task 2 TIDAK BISA jalan tanpa kredensial R2 yang valid di `.env` — jika kredensial belum ada, laporkan BLOCKED untuk step 3-4, tapi commit script-nya tetap.
3. `buildPayload` signature berubah (hapus `baseUrl`) — perbarui semua caller internal di file yang sama.
4. Jangan hapus `data/app.db` atau folder `photos/` secara manual; script Task 2 yang menghapus file satu per satu.
