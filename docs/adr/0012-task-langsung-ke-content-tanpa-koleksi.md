# Task agent langsung dari Content (koleksi dihapus)

Tanggal: 2026-08-29
Status: diterima
Menggantikan: bagian berbasis koleksi di [ADR-0007](0007-foto-jadi-aset-tunggal.md) (poin 4) dan
[ADR-0008](0008-multi-produk-per-content.md) (sumber caption)

## Konteks

ADR-0007 menyatukan seluruh aset ke satu tabel `contents` dengan tiga jenis: `single_photo`,
`carousel`, dan `reel`. Setelah itu **Koleksi** (`collections` + `collection_contents`) menjadi
lapisan perantara yang tidak lagi memberi nilai:

- Koleksi hanya membawa dua hal: template caption per album, dan daftar foto yang akan dikirim.
  Setelah ADR-0008, **setiap Content sudah memegang daftar produknya sendiri** (tabel
  `content_products`, berurutan, dengan link yang di-resolve live per ADR-0003) — jadi kedua hal
  itu sudah tersedia tanpa album.
- Carousel membuat album jadi ambigu: satu album bisa berisi item carousel, tapi agen hanya
  dikirimi foto `single_photo` (poin 4 ADR-0007). Staff harus mengerti aturan "carousel tidak
  ikut" yang tidak lagi punya alasan setelah Content menjadi aset tunggal.
- Biaya pemeliharaan nyata: 4 route API, 2 halaman, 3 komponen, plus join table, semuanya demi
  memilih himpunan foto yang kini identik dengan "satu Content".

Keputusan user (2026-08-29): **hapus koleksi total** — UI, API, skema DB, dan semua logika task
yang bergantung padanya. Task menunjuk langsung ke satu Content.

## Keputusan

1. **Tabel `collections` dan `collection_contents` dihapus** (migrasi `0027`). Halaman
   `/collections`, route `/api/collections*`, dan komponen `collection-collage`,
   `new-collection-dialog`, `collection-settings`, `photo-grid`, `gallery-picker` ikut dihapus.
2. **`tasks.collection_id` → `tasks.content_id`** (nullable, FK ke `contents` ON DELETE CASCADE).
   Satu task = satu Content dikomentari ke satu postingan viral.
   - **Nullable, bukan NOT NULL.** Postgres menolak `ADD COLUMN NOT NULL` pada tabel berisi, dan
     tidak ada pemetaan yang bisa dipertanggungjawabkan untuk semua baris lama (koleksi bisa
     kosong). Migrasi mengisi mundur: foto `single_photo` ber-`position` terendah di koleksi itu,
     kalau tidak ada maka foto pertama jenis apa pun. Sisanya tetap `NULL`.
   - **Task dengan `content_id` NULL tidak pernah di-assign**: `fetchAndAssignTasks` melakukan
     `INNER JOIN contents`, sehingga baris warisan ini diam di `pending` — hasil akhirnya sama
     dengan skip "album kosong" pada model lama.
3. **`postings.collection_id` dihapus seluruhnya.** Atribusi koleksi pada postingan adalah jalan
   buntu setelah koleksi hilang; Tracker menampilkan **ID Content** (kode `NNN-S/C/R`) lewat join
   `postings.task_id → tasks.content_id → contents.content_code`.
4. **Jenis yang eligible untuk task: `single_photo` dan `carousel` saja** (`POSTABLE_JENIS` di
   `lib/task-generation.ts`).
   - **Reel difilter** — Hermes belum bisa mengirim komentar ber-video. Reel tetap aset library
     yang sah (dan tetap bahan Unggahan); ia hanya tidak pernah jadi task.
   - **Carousel kini ikut**: `photos[]` = cover (`contents.filename`) lalu slide 2..N dari
     `content_slides` urut `position`.
   - Dua lapis penjaga yang sama: `generateTasks` hanya memilih Content eligible, dan
     `fetchAndAssignTasks` menyaring ulang saat mengambil. Content yang kehilangan produk di
     antara dua langkah itu tidak jadi dikirim tanpa link.
5. **Setiap foto membawa link affiliate yang valid.** Slide ke-N dipasangkan ke produk ke-N
   (`content_products.position`); slide yang melebihi jumlah produk jatuh ke **Produk Utama**
   (position 1). Tanpa fallback ini, slide ekstra akan dikirim tanpa link.
6. **Caption bersumber dari template global yang bisa diedit**, bukan lagi per album:
   - Tabel baru **`app_settings`** (`key` PK, `value`, `updated_at`) — wadah generik untuk
     pengaturan aplikasi. Kunci pertama: `caption_template`.
   - Placeholder: **`{produk}`** (daftar nama produk Content, dipisah koma) dan **`{link}`**
     (Link Efektif Produk Utama). Default: `Cek {produk} di sini: {link}`.
   - Helper di `lib/settings.ts`: `getCaptionTemplate`, `setCaptionTemplate`, `renderCaption`.
   - Diedit admin lewat `CaptionTemplateDialog` di halaman `/Content` (PATCH
     `/api/settings/caption`, `requireRole('admin')`); GET-nya `requireAuth()`.
   - **Kontrak payload tidak berubah**: `caption` tetap caption yang sudah jadi dan siap
     di-copy, `captionTemplate` tetap template mentahnya. Agen Hermes tidak perlu diubah.
7. **`generateTasks` round-robin langsung atas Content eligible** (urut `uploaded_at`, `id`),
   dengan kursor yang disemai dari `count(*)` task yang sudah ada supaya rotasi berlanjut antar
   pemanggilan. Content tanpa produk dilewati — tak ada link untuk diposting.
8. **`scripts/seed-demo.ts`** tidak lagi membuat album; ia menyetel template caption global via
   API sebagai gantinya.

## Konsekuensi yang diterima

- **Satu komentar = satu Content.** Album yang dulu menggabungkan beberapa foto kini tidak bisa
  direpresentasikan; kalau variasi dibutuhkan lagi, itu harus datang dari jenis Content
  (carousel), bukan dari album terpisah.
- **Task warisan dengan `content_id` NULL** menumpuk di `pending` tanpa pernah selesai. Ini
  disengaja (lebih aman daripada menebak Content-nya), dan pembersihannya manual bila perlu.
- **Caption jadi global untuk semua Content**, bukan per album. Variasi antar Content hanya
  datang dari `{produk}`/`{link}` dan parafrase agen.
- **`app_settings` adalah wadah generik** — pengaturan berikutnya cukup menambah kunci, tanpa
  migrasi.

## Alternatif yang ditolak

- **`content_id` NOT NULL**: Postgres menolaknya pada tabel berisi, dan memaksa pemetaan untuk
  baris yang koleksinya kosong berarti mengarang Content. Baris NULL yang tak pernah di-assign
  memberi hasil yang sama dengan skip lama, tanpa mengarang data.
- **Pertahankan koleksi sebagai "album kurasi"**: koleksi memang hanya memilih himpunan foto kini
  identik dengan satu Content, jadi lapisannya tidak menyimpan informasi apa pun.
- **Hardcode format caption**: `{produk}`/`{link}` perlu diubah tim tanpa deploy; template di DB
  dengan dialog admin lebih murah daripada varian hardcoded.
- **Ikut sertakan reel di payload**: agen belum bisa memposting komentar video — mengirimkannya
  hanya akan menghasilkan task gagal.
