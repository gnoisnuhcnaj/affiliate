# Gallery + Collection Restructure — Design Doc

**Tanggal:** 2026-08-14
**Status:** Approved untuk implementation plan
**Lokasi:** `/Users/janchunsiong/thread-posting` (repo `thread-posting`, branch `main`)
**Konteks:** Perubahan model data pada dashboard yang sudah rilis (MVP 2026-08-13).

## 1. Latar Belakang & Tujuan

Pada MVP, foto terikat langsung ke satu koleksi dan satu koleksi punya satu affiliate link. User meminta perbaikan:

1. **Gallery bebas** — foto di-upload bebas ke sebuah gallery; setiap foto WAJIB punya Shopee affiliate link sendiri.
2. **Collection = album** — section collection tersendiri yang mengambil foto dari gallery dan mengelompokkannya menjadi album (collection hanya penggabungan beberapa foto).
3. **Tampilan foto 4:5** — foto di gallery (dan picker) ditampilkan rasio 4:5.

Keputusan kunci (hasil brainstorming 2026-08-14):

| Aspek | Keputusan |
|---|---|
| Link affiliate | Pindah ke level foto (wajib saat upload); collection tidak punya link lagi |
| Multi-album | Satu foto bisa masuk banyak collection (join table) |
| Link saat posting | Setiap foto membawa linknya sendiri ke agent; caption `{link}` memakai link foto pertama album |
| Alur upload | Batch: pilih banyak file → isi link per foto → simpan |

## 2. Data Model

Perubahan pada `db/schema.ts`:

### photos (diubah)
| Kolom | Tipe | Keterangan |
|---|---|---|
| `id` | text PK | |
| `filename` | text NOT NULL | path relatif di folder `photos/` |
| `affiliateLink` | text NOT NULL | Shopee affiliate link foto ini |
| `uploadedAt` | text NOT NULL | waktu upload |

`collectionId` dan `position` DIHAPUS dari tabel ini.

### collection_photos (baru)
| Kolom | Tipe | Keterangan |
|---|---|---|
| `collectionId` | text NOT NULL FK → collections.id (cascade) | |
| `photoId` | text NOT NULL FK → photos.id (cascade) | hapus foto → hilang dari semua album; hapus album → entry hilang |
| `position` | integer NOT NULL | urutan foto dalam album ini |
| PK | `(collectionId, photoId)` | satu foto maksimal 1x per album |

### collections (diubah)
`affiliateLink` DIHAPUS. Kolom tetap: `id`, `name`, `captionTemplate`, `status`, `notes`, `createdAt`, `updatedAt`.

### Tabel lain
`accounts`, `hunts`, `huntMetrics`, `tasks`, `postings`, `activityLog` TIDAK berubah. `tasks.collectionId` dan `postings.collectionId` tetap merefer `collections`.

### Migrasi
DB lokal kosong (semua tabel 0 baris saat desain ini dibuat) → migration baru via `pnpm db:generate` + `pnpm db:migrate`; drizzle melakukan recreate tabel `photos` (tanpa kolom lama) dan membuat `collection_photos`. Tidak ada data yang hilang.

## 3. Perilaku (Business Rules)

- **Upload gallery**: multipart field `photos` (multi-file) + field `links` (string affiliate link, sejajar index-nya dengan `photos`). Satu call tunggal: file + link tersimpan bersamaan sehingga tidak ada foto tanpa link (kolom `affiliateLink` tetap NOT NULL). Validasi per file tetap: jpg/png/webp, ≤10MB; jumlah `links` harus sama dengan jumlah file, setiap link wajib tidak kosong → jika melanggar, request ditolak 400 (client mencegahnya dengan menonaktifkan tombol Simpan sampai semua link terisi).
- **Hapus foto**: file fisik + baris `photos` dihapus; cascade join table menghapus foto dari semua album.
- **Collection picker**: menambah foto yang sudah ada di album → ditolak/dilewati (unique constraint); urutan album = `position` di join table; drag-reorder memperbarui `position`.
- **Task assignment (agent)**: payload per task berubah menjadi daftar foto dengan link masing-masing:
  ```json
  { "taskId": "...", "postUrl": "...", "photos": [{ "url": "http://localhost:3000/photos/xx.jpg", "affiliateLink": "https://shopee.ee/..." }, ...], "captionTemplate": "...", "affiliateLink": "<link foto pertama>", "accountUsername": "..." }
  ```
  `affiliateLink` top-level = link foto pertama album (untuk `{link}` di caption). Field `photoUrls` lama dihapus dari payload.
- **Automation rules** lain tidak berubah: daily cap, dedup hunt, stale recovery, skip koleksi paused & hunt skipped, round-robin.
- **Hapus koleksi** tidak lagi menghapus foto fisik (foto kini milik gallery); hanya join table + postings/tasks (perilaku cascade lama).

## 4. UI

### /gallery (baru; item sidebar "Gallery" di atas "Koleksi")
- Grid responsif foto **rasio 4:5** (`aspect-[4/5]`, `object-cover`, sudut membulat), urut terbaru.
- Setiap kartu: foto 4:5, domain/ikon link, tombol aksi.
- **Upload batch**: pilih banyak file → panel berisi thumbnail + input link per foto (placeholder `https://shopee.ee/...`) → tombol Simpan aktif hanya jika semua link terisi → POST → refresh.
- Klik foto → detail kecil (dialog): preview besar, edit link (PATCH), hapus (confirm).
- Empty state bila belum ada foto.

### /collections
- Grid album, thumbnail foto pertama **4:5** (atau placeholder), nama, `{n} foto · {n} komentar tersebar`, badge Aktif/Paused.
- Buat album: dialog nama + caption template saja (tanpa field link).

### /collections/[id]
- Header: back, nama (h2), badge status.
- **Isi album**: grid 4:5 urut posisi, drag-reorder (posisi disimpan ke join table), tombol hapus-dari-album (bukan hapus foto dari gallery).
- **Tombol "Tambah dari Gallery"** → modal picker: grid 4:5 semua foto gallery dengan checkbox + search input; foto yang sudah ada di album ini ditandai & tidak bisa dipilih; pilih → Tambahkan → masuk di posisi akhir → refresh.
- Settings: edit nama/caption template/notes, pause/aktifkan, hapus album. (Upload langsung ke album TIDAK ada lagi — semua lewat gallery.)

## 5. API

Perubahan/penambahan internal endpoints:

| Endpoint | Perilaku |
|---|---|
| `POST /api/photos` | upload batch: multipart `photos` (multi-file) + `links` (sejajar index) → `{added: [{id, filename, url, affiliateLink}], errors: []}`; 400 jika jumlah links ≠ jumlah file atau ada link kosong |
| `PATCH /api/photos/:id` | update `{affiliateLink}` → `{ok}` |
| `GET /api/photos` | daftar semua foto (dengan `affiliateLink`, `uploadedAt`) |
| `DELETE /api/photos/:id` | hapus foto (file + row; cascade keluar dari album) → `{ok}` |
| `GET /api/collections` | list album + `photoCount`, `thumbnail` (foto pertama), `postingsCount` |
| `POST /api/collections` | buat album `{name, captionTemplate, notes?}` (tanpa link) |
| `GET /api/collections/:id` | album + `photos: [{photoId, filename, affiliateLink, position}]` urut posisi |
| `POST /api/collections/:id/photos` | tambah foto ke album `{photoIds: string[]}` → posisi lanjut setelah max; skip yang sudah ada → `{added, skipped}` |
| `PATCH /api/collections/:id/photos` | reorder `{photos: [{photoId, position}]}` |
| `DELETE /api/collections/:id/photos/:photoId` | keluarkan foto dari album (foto tetap di gallery) |
| `DELETE /api/collections/:id` | hapus album + postings/tasks-nya; foto gallery TIDAK dihapus |

Agent endpoint yang berubah:
- `GET /api/agent/tasks` — payload baru sesuai §3 (foto + link per foto).

Endpoint lama yang dihapus/diganti: `POST /api/collections/:id/photos` versi multipart (upload langsung ke album) digantikan alur gallery.

## 6. Mock Agent, Overview, Docs

- `scripts/agent-mock.ts`: payload baru (tidak membaca struktur lama).
- Overview & Tracker: tidak berubah secara fungsional (tetap berbasis collection/posting).
- `docs/hermes-agent-brief.md`: update bagian eksekusi — carousel upload foto-foto dari `photos[].url`, caption `{link}` = `affiliateLink` top-level (link foto pertama), setiap foto membawa linknya sendiri.
- README: tambah baris fitur Gallery.

## 7. Testing

- Update test terdampak: `tests/schema.test.ts` (bentuk baru photos + join table), `tests/api-tasks.test.ts` (seed foto via join table; payload berisi link per foto).
- Test baru: gallery API (upload, set link, list, delete cascade keluar dari album), collection photos API (add/dedup/reorder/remove), payload agent berisi `affiliateLink` per foto + top-level = foto pertama.
- Manual: drag-reorder album, picker dedup, hapus foto hilang dari semua album, rasio 4:5 di semua grid.

## 8. Scope

**In scope:**
1. Schema + migration baru
2. Gallery page + upload batch dengan link per foto + edit/hapus
3. Collection picker dari gallery + reorder + keluarkan foto
4. Penyesuaian collections API (hapus link, hapus direct-upload)
5. Payload agent API + mock agent + hermes brief
6. Tests terdampak + baru

**Out of scope:** perubahan tracker/overview/accounts/hunting di luar dampak payload; dark mode; pagination gallery (jumlah foto kecil).

## 9. Risiko & Catatan

- Alur upload satu call (file + links sejajar) menutup celah foto tanpa link; user yang batal di dialog upload tidak meninggalkan file apa pun karena penyimpanan baru terjadi saat submit.
- Rasio 4:5 hanya tampilan (CSS crop); file asli tidak diubah.
- DB lokal kosong sehingga migration recreate aman; jika nanti sudah ada data, migration serupa butuh langkah backfill manual (di luar scope saat ini).
