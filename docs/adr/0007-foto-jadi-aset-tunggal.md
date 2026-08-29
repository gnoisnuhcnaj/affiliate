# Foto jadi satu-satunya library aset (unifikasi contents ke photos)

Tanggal: 2026-08-26
Status: diterima (direvisi 2026-08-28 — tabel `photos` di-rename menjadi `contents`; direvisi
2026-08-29 — koleksi dihapus, task menunjuk langsung ke Content, lihat
[ADR-0012](0012-task-langsung-ke-content-tanpa-koleksi.md))
Menggantikan: [ADR-0006](0006-content-koeksis-dengan-foto-koleksi.md)

> **Revisi 2026-08-29 (poin 4 di bawah tidak berlaku lagi).** Koleksi dihapus total
> (`collections`, `collection_contents`, halaman & API-nya). Task kini menunjuk langsung ke satu
> Content lewat `tasks.content_id`, dan **carousel ikut serta** bersama `single_photo` — payload
> `photos[]` berisi cover lalu slide 2..N. **Reel tetap difilter.** Caption bersumber dari
> template global di tabel `app_settings` dengan placeholder `{produk}` dan `{link}`, bukan lagi
> dari album. Lihat ADR-0012.

## Konteks

ADR-0006 memilih koeksi: entitas `contents` baru untuk aset siap publikasi (Unggahan menunjuknya),
sementara `photos`/`collections` tetap milik pipa agent. Setelah beberapa hari dipakai, tab ganda di
halaman `/content` terasa salah secara UX — staff harus tahu "mana yang perlu didaftarkan ke mana",
padahal keduanya adalah aset kreatif yang sama. Keputusan user (2026-08-25): **unify total**.

Fakta yang membuat unify jadi murah dibanding saat ADR-0006 ditulis:

- API agent Hermes **tidak pernah** menyentuh `contents` — pipa task/posting hanya konsumen
  `photos` + `collections`. Kontrak REST/MCP dan `docs/openapi.json` tidak berubah sama sekali.
- Metrics layer Unggahan hanya menyentuh id unggahan, bukan isi kontennya.
- Produksi sempat kehilangan seluruh history (2026-08-19), sehingga volume data `contents` yang
  harus dimigrasi minim.

## Keputusan

1. **`photos` menjadi satu-satunya library aset** (tabel + halaman `/content`). Kolom baru:
   - `jenis`: `single_photo` (default) | `carousel` | `reel`
   - `judul`: nama tampilan, wajib untuk carousel/reel; single photo tetap dikenali dari produknya
   - `video_filename`: storage key video reel; kolom lama `filename` tetap NOT NULL, reel menyimpan `''`
2. **Semantik carousel mengikuti pola produk (ADR-0004)**: cover = `photos.filename` (slide 1),
   slide 2..N di tabel baru `photo_slides` (`position`, cascade delete).
3. **`unggahans.content_id` → `photo_id`**, FK ke `photos` ON DELETE RESTRICT — item library yang
   masih dirujuk unggahan tidak boleh terhapus. Id konten lama dipakai ulang verbatim oleh
   migrasi sehingga tak ada remap.
4. **Guard pipa agent**: hanya `jenis = 'single_photo'` yang boleh masuk koleksi, payload task,
   dan tool MCP `listContentPhotos`. Carousel/reel tidak punya representasi komentar Threads.
5. **Registrasi lewat "+ New Content"**: field jenis pindah ke dialog galeri — satu form pane
   bersama dengan field kondisional per jenis.
   Upload tetap staging-first (objek masuk bucket sebelum row DB ditulis) via `/api/uploads/photo`
   dan trio multipart `/api/videos/{initiate,complete,abort}` (pindah dari `/api/contents/*`).
6. Tabel `contents`, `content_photos`, `content_products`, `lib/api-contents.ts`, dan route CRUD
   `/api/contents*` **dihapus**. Migrasi `0014` memetakan konten lama: single→filename,
   carousel→cover+slides, reel→video_filename; produk pertama (min product_id) menjadi snapshot
   produk foto, sisanya di-append ke `comment` ("Juga menampilkan produk: …").
7. **Revisi hari yang sama**: kolom `gdrive_link` (arsip file mentahan/editan, informasional)
   ikut dibuang lewat migrasi `0015` — ternyata tak pernah dipakai pipa mana pun dan hanya jadi
   beban form. Datanya hilang permanen.

## Konsekuensi yang diterima

- **Validasi PIC-staff hilang**: PIC kembali free-text seperti galeri (`photos.pic_name`),
  tidak lagi FK wajib anggota tim bertipe staff. Anggota tim bisa dihapus kapan saja.
- **Produk ekstra hasil migrasi** hidup di dalam teks `comment`, bukan relasi — tak bisa
  difilter/di-resolve live seperti snapshot produk utama.
- **Orphan staged-upload** (objek bucket tanpa row DB bila registrasi gagal di tengah) tetap
  risiko pre-existing dari desain staging-first; tidak berubah oleh ADR ini.

## Alternatif yang ditolak

- **Pertahankan koeksi (status quo ADR-0006)**: dua tempat upload untuk aset yang sama;
  UX terus membingungkan dan biaya pemeliharaan dua model aset berjalan terus.
- **Unify dengan tabel baru ketiga**: menambah entitas keempat justru memperparah masalah.

## Revisi 2026-08-28: rename `photos` → `contents`

Domain menyebut entitas ini "Content" sejak ADR-0006, tetapi implementasi sempat memakai nama
tabel `photos` demi stabilitas kontrak. Nama dua-duanya lama jadi sumber kebingungan (istilah
glosarium vs nama tabel/API tidak nyambung). Keputusan user (2026-08-28): **rename penuh** via
migrasi `0023` (murni `ALTER ... RENAME` — data dipertahankan):

- Tabel: `photos` → `contents`, `photo_products` → `content_products`, `photo_slides` →
  `content_slides`, `collection_photos` → `collection_contents`; kolom FK `photo_id` →
  `content_id` di empat tabel rujukan. Kolom legacy `comment` ikut dibuang (write-only sejak
  produk ekstra jadi snapshot `content_products`).
- CRUD internal ikut rename: route `/api/photos` → `/api/contents`, sub-route koleksi
  `/api/collections/[id]/photos` → `/contents`, body `{photoIds}` → `{contentIds}`.
- **Yang sengaja TIDAK berubah** (kontrak eksternal):
  - Byte route `/photos/[filename]` — URL objek sudah tersebar di komentar Threads.
  - Field `photos[]` di payload task agent + `docs/openapi.json` — Hermes membaca
    key ini persis; rename key payload akan memutus kontraknya, jadi tetap `photos`
    tanpa pemetaan (nama domain internal "Content" hanya hidup di tabel/CRUD).
