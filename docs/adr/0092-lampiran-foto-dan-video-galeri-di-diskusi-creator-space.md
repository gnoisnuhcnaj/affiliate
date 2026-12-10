# ADR-0092: Lampiran foto dan video galeri di diskusi Creator Space ke object storage privat

- **Status:** Diterima
- **Tanggal:** 2026-12-10
- **Melengkapi:** ADR-0043 (diskusi review berversi), ADR-0090 (lampiran snapshot frame diskusi)

## Konteks

Pada diskusi Creator Space, baik reviewer (staff dengan izin `/creator-space: edit`) maupun creator pemilik kiriman membutuhkan cara cepat untuk mengunggah referensi foto atau rekaman layar/video langsung dari galeri HP maupun komputer melalui tombol `+` di komposer diskusi. Sebelumnya tombol `+` hanya membuka daftar *Template Cepat*, sedangkan lampiran visual terbatas pada tangkapan frame dari stage preview Google Drive (ADR-0090).

File referensi diskusi bersifat internal (catatan revisi, contoh kompetitor, potongan rekaman layar) sehingga tidak boleh terekspos melalui route publik `/photos/[...key]` atau `/videos/[...key]`, dan upload video berukuran puluhan megabyte tidak boleh membebani RAM atau batas body request server aplikasi di VPS.

## Keputusan

1. **Namespace object storage terpisah & privat (`lib/discussion-media-upload.ts`).**
   - File biner disimpan ke object storage S3-compatible (Cloudflare R2) di bawah prefix `discussion/media/<nanoid-21>.<jpg|png|webp|mp4|mov|webm>`.
   - Prefix `discussion/media/` sengaja **tidak** diizinkan oleh `safeMediaObjectKey` (`lib/media-object-key.ts`), sehingga route publik `/photos` dan `/videos` selalu menolak aksesnya.

2. **Batas ukuran, format, dan jalur transport.**
   - **Foto (maks 10 MB):** `image/jpeg`, `image/png`, `image/webp`. Diunggah lewat `POST /api/creator-space/{review|submissions}/[id]/uploads` (`multipart/form-data`) dengan progress bar `XMLHttpRequest`, divalidasi magic bytes server-side (`mediaTypeFromHeader`).
   - **Video (maks 100 MB):** `video/mp4`, `video/quicktime` (`.mov`), `video/webm`. Diunggah langsung dari browser ke Cloudflare R2 memakai **presigned multipart PUT** (`?action=initiate`, `?action=complete`, `?action=abort`) berukuran part 8 MB (`uploadVideoMultipart`), sehingga payload video tidak melewati memori server aplikasi. File picker iOS/Android yang mengosongkan `file.type` pada `.mov` dinormalisasi dari ekstensi file sebelum inisiasi.

3. **Staging & klaim transaksi tanpa migration DDL baru.**
   - Setiap upload dicatat di tabel existing `staged_media_uploads` dengan `ownerId = discussionPrincipalKey(author.kind, author.id)` (`staff:<id>` atau `creator:<id>`) dan `metadata: { purpose: 'discussion-media', submissionId, kind, mime, size }`.
   - Saat pengguna membatalkan lampiran di tray komposer sebelum dikirim, klien memanggil `?action=discard` (atau `?action=abort` bila multipart masih berjalan) untuk menghapus objek storage secara best-effort.
   - Saat pesan diskusi (`postDiscussionMessage`) atau keputusan `Approve` / `Revisi` (`reviewSubmission`) disimpan, `claimDiscussionUploadedMedia` mengklaim baris `staged_media_uploads` milik pengirim secara atomik di dalam transaksi DB (`status = 'ready' AND operationId IS NULL` → `status = 'consumed', operationId = messageId`). Pengguna lain atau kiriman lain tidak dapat mengklaim key tersebut, dan satu key tidak dapat dipakai ulang pada dua pesan. Retry idempoten dengan `requestId` yang sama tetap mengembalikan pesan awal.

4. **Pemisahan key internal vs DTO publik & streaming HTTP `Range`.**
   - Kolom `freelance_discussion_messages.attachment` menyimpan `uploadedMediaKey` dan `attachmentOrigin: 'gallery'`.
   - `toPublicDiscussionAttachment` menghapus `uploadedMediaKey` dari seluruh response API dan menggantinya dengan `mediaUrl` terotorisasi:
     - Staff (`/creator-space: view`): `GET /api/creator-space/review/[id]/messages/[messageId]/media`
     - Creator pemilik kiriman: `GET /api/creator-space/submissions/[id]/messages/[messageId]/media`
   - Endpoint pembacaan memverifikasi kepemilikan pesan terhadap `submissionId` (serta `creatorProfileId` untuk creator), meneruskan header HTTP `Range` ke storage (`206 Partial Content`, `Accept-Ranges: bytes`) agar pemutaran & scrubbing `<video>` mulus, dan mengirim `Cache-Control: private, max-age=31536000, immutable` + `X-Content-Type-Options: nosniff`.

## Konsekuensi

- Staff maupun creator dapat melampirkan foto referensi (≤ 10 MB) atau video/screen-recording (≤ 100 MB) langsung dari tombol `+` komposer, baik sebagai pesan mandiri, bersama teks, maupun bersama aksi `Approve` / `Revisi`.
- Tidak ada perubahan skema/migration database baru; seluruh alur memakai `staged_media_uploads` dan `freelance_discussion_messages.attachment` yang sudah ada.
- Privasi kiriman terjaga karena media diskusi tidak pernah punya URL publik tanpa otorisasi sesi.
