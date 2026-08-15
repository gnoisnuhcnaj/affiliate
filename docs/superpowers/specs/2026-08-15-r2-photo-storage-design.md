# R2 Photo Storage Migration — Design Doc

**Tanggal:** 2026-08-15
**Status:** Approved untuk implementation plan
**Lokasi:** `/Users/janchunsiong/thread-posting`

## 1. Tujuan

Foto dipindah dari disk lokal ke **Cloudflare R2** (bucket `affiliate-product`) supaya:
- Deploy VPS tidak butuh volume foto
- Agent dapat URL publik R2 langsung untuk komentar Threads
- Foto backup terpisah dari server

## 2. Keputusan

| Aspek | Keputusan |
|---|---|
| Bucket | `affiliate-product` (akun `fe3a946e8e3467010def962f62b25796`) |
| Pendekatan | **R2 wajib** — tanpa env R2, upload gagal (tidak ada fallback disk) |
| Object key | nilai `photos.filename` yang sudah ada (nanoid.ext) — tanpa rename |
| URL publik | `R2_PUBLIC_URL` (subdomain `pub-xxxx.r2.dev`, public access enabled) |
| Foto existing | 2 foto di disk di-upload ke R2 via script one-shot, file lokal dihapus setelahnya |

## 3. Perubahan teknis

1. **`lib/r2.ts` (baru)**: S3 client (`@aws-sdk/client-s3`) — `uploadPhoto(key, buffer, contentType)`, `deletePhoto(key)`, `photoPublicUrl(filename)` = `${R2_PUBLIC_URL}/${filename}`, `r2Configured()` cek env. Env: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_URL`.
2. **`lib/photos.ts`**: `savePhoto`/`deletePhotoFile` dihapus (diganti `lib/r2.ts`); `validatePhoto` & konstanta tetap.
3. **`app/api/photos/route.ts`**: upload → `uploadPhoto` ke R2; response `url` = URL publik R2.
4. **`app/api/photos/[id]/route.ts`**: DELETE → `deletePhoto` di R2.
5. **`app/photos/[filename]/route.ts`**: jadi **redirect** ke URL publik R2 (komponen UI tidak berubah).
6. **`lib/api-tasks.ts` buildPayload**: `url` foto = URL publik R2 (bukan `${baseUrl}/photos/...`).
7. **Script migrasi** `scripts/migrate-photos-to-r2.ts`: baca rows `photos`, upload file lokal ke R2 dengan key sama, hapus file lokal; idempotent (skip yang sudah ada di R2).
8. **Tests**: `tests/photos.test.ts` → hanya `validatePhoto` yang di-unit-test; operasi R2 diuji manual (butuh kredensial nyata).
9. **`.env.example`** + `docs/deploy-openship.md` + README: tambah env R2.

## 4. Yang tidak berubah

- Schema DB (kolom `filename` = object key, tidak ada kolom baru)
- Semua UI components (menerima URL via route redirect)
- Alur gallery/collection/agent API selain URL foto

## 5. Risiko

- Tanpa `R2_PUBLIC_URL`, foto tidak bisa diakses publik → upload divalidasi menolak jika env R2 belum lengkap (error jelas).
- Objek R2 tanpa lifecycle — untuk skala kecil tidak masalah.
