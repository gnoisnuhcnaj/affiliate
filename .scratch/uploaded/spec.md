# Spec: Fitur Uploaded — Tracking Konten Produksi & Metrik Unggahan

Status: ready-for-human

## Problem Statement

Dashboard saat ini hanya melacak satu pipa kerja: komentar affiliate yang disebarkan Hermes agent
ke postingan Threads. Padahal tim produksi punya alur kerja lain yang sama pentingnya dan belum
terlacak sama sekali: staff mengedit konten (foto/carousel/reels), menguploadnya ke banyak platform
sosial (Threads, Facebook, Instagram, TikTok, Shopee Video), dan tidak ada tempat untuk:

- menyimpan & meregistrasikan aset konten final beserta metadata produksinya (PIC, tanggal selesai
  editing, file mentah),
- mencatat setiap unggahan per platform beserta akun sosmed yang dipakai,
- memantau metrik performa hasil unggahan — baik engagement publik maupun metrik commerce
  (sales, klik etalase, revenue).

Akibatnya performa konten organik tidak terukur, atribusi PIC tidak jelas, dan data tersebar di
chat/GDrive manual.

## Solution

Fitur **Uploaded**: pipeline dua dunia yang saling terhubung.

1. **`/content` menjadi rumah registrasi Content** — dialog "+ Register Content" menerima judul,
   jenis (single photo / carousel / reel), media final (upload ke object storage), produk yang
   difeature (multi-select), PIC, dan link GDrive mentah opsional. Saat registrasi, tanggal &
   PIC otomatis terdata — registrasi dianggap sebagai "selesai editing". Section **Library
   Content** menampilkan daftarnya.
2. **`/uploaded` menjadi ruang distribusi & hasil** — staff mendaftarkan Unggahan dengan memilih
   Content yang sudah terdaftar, lalu platform (auto-terdeteksi dari URL), akun sosmed
   (disarankan dari handle di URL), link upload, dan tanggal upload. Table super-lengkap
   menampilkan semua Unggahan dengan metrik latest, delta vs pengukuran sebelumnya, dan waktu
   update terakhir. Kolom produksi (PIC/GDrive/tanggal editing) sengaja TIDAK tampil di sini.
3. **Master data pendukung**: tab ketiga **Akun Sosmed** di `/accounts` (dengan penanda
   ditangani agent/staff) dan halaman baru **`/team`** untuk Anggota Tim (staff & nama agent).
4. **Metrik engagement** diambil oleh Hermes agent lewat tombol refresh manual (per baris/bulk);
   **metrik commerce** (sales, klikEtalase, revenue) diinput manual dari dashboard SHO.

## User Stories

1. Sebagai staff, saya ingin meregistrasi Content dengan jenis single photo, carousel, atau reel,
   supaya aset final tersimpan rapi dalam satu library.
2. Sebagai staff, saya ingin tanggal dan PIC tercatat otomatis saat registrasi, supaya tidak ada
   langkah "tandai selesai editing" terpisah.
3. Sebagai staff, saya ingin meng-upload file video reel langsung dari form registrasi, supaya
   aset final tersimpan di object storage tanpa proses manual.
4. Sebagai staff, saya ingin menyimpan link GDrive file mentah pada Content, supaya arsip
   produksi tetap bisa diakses tanpa menggandakan file besar.
5. Sebagai staff, saya ingin mem-feature lebih dari satu Produk pada satu Content, supaya satu
   video review multi-produk tetap teratribusi ke semua produknya.
6. Sebagai staff, saya ingin mendaftarkan Unggahan hanya dengan memilih Content yang sudah
   terdaftar, supaya input tetap minimal dan konsisten.
7. Sebagai staff, saya ingin platform otomatis terdeteksi dari URL upload yang saya tempel,
   supaya saya tidak perlu memilih platform manual.
8. Sebagai staff, saya ingin akun sosmed disarankan otomatis dari handle yang terbaca di URL,
   supaya pemilihan akun nyaris tanpa usaha.
9. Sebagai staff, saya ingin melihat semua Unggahan dalam satu table lengkap (Content, platform,
   akun, tanggal upload, link, metrik), supaya status distribusi terlihat sekilas.
10. Sebagai admin, saya ingin melihat metrik latest tiap Unggahan beserta delta vs pengukuran
    sebelumnya, supaya tren naik/turun terbaca tanpa membuka detail.
11. Sebagai admin, saya ingin tombol refresh metrik per baris dan secara bulk, supaya pengambilan
    angka terbaru bisa dipicu kapan saja tanpa menunggu jadwal.
12. Sebagai admin, saya ingin menginput metrik commerce (sales, klik etalase, revenue) secara
    manual per Unggahan, supaya data privat dashboard SHO tetap tercatat di sistem.
13. Sebagai admin, saya ingin melihat riwayat snapshot metrik sebuah Unggahan di halaman detail,
    supaya pertumbuhan performa bisa ditelusuri.
14. Sebagai admin, saya ingin mengelola master Akun Sosmed (handle, platform, penangan agent/
    staff, status), supaya atribusi unggahan konsisten.
15. Sebagai admin, saya ingin Akun Sosmed menjadi tab ketiga di halaman Akun, supaya semua master
    identitas berkumpul di satu tempat.
16. Sebagai admin, saya ingin mengelola Anggota Tim (nama, tipe staff/agent, status aktif),
    supaya PIC dan penanda penanganan selalu merujuk orang yang benar.
17. Sebagai admin, saya ingin dropdown PIC hanya menampilkan Anggota Tim bertipe staff, supaya
    atribusi produksi tidak salah sasaran.
18. Sebagai Hermes agent, saya ingin mengambil daftar Unggahan yang perlu diukur dan melaporkan
    hasilnya via REST/MCP, supaya metrik engagement terisi tanpa intervensi copy-paste manual.
19. Sebagai admin, saya ingin hapus Content yang masih punya Unggahan diblokir dengan pesan jelas,
    supaya riwayat metrik bisnis tidak hilang karena kelalaian.
20. Sebagai admin, saya ingin menghapus Content tanpa Unggahan beserta file storage-nya, supaya
    tidak ada objek yatim di bucket.
21. Sebagai admin, saya ingin memfilter dan mensortir table Uploaded (platform, tanggal), supaya
    analisis per periode/per platform cepat.
22. Sebagai user, saya ingin navigasi Uploaded di grup Monitoring dan Tim di grup Sistem, supaya
    kedua fungsi itu mudah ditemukan sesuai perannya.

## Implementation Decisions

### Model data (5 tabel baru; tabel lama tidak diubah)

- `team_members` — Anggota Tim: nama, tipe (`staff`|`agent`), status aktif/nonaktif, catatan.
- `social_accounts` — Akun Sosmed: nama/handle, platform (`threads`|`facebook`|`instagram`|
  `tiktok`|`shopee`), handledBy (`agent`|`staff`), status, catatan; dedupe case-insensitive per
  kombinasi nama+platform di level API.
- `contents` — Content: nama/judul, jenis (`single_photo`|`carousel`|`reel`), filename foto
  (jenis single), filename video (jenis reel), link GDrive mentah opsional, picId → team_members
  (wajib, tipe staff), createdAt = **tanggal selesai editing** (registrasi ≡ selesai editing;
  tidak ada kolom status), catatan.
- `content_photos` — slide carousel berurutan (position 1..N), pola sama seperti foto produk
  tambahan pada Produk.
- `unggahans` — Unggahan: contentId, platform, socialAccountId, linkUpload, uploadedAt (default
  hari ini, editable), catatan, plus kolom read-optimal `latestMetrics` (jsonb) + `measuredAt`
  agar table render tanpa agregasi. Satu Content boleh banyak Unggahan, termasuk repost di
  platform yang sama (tanpa unique constraint contentId+platform).
- `unggahan_metrics` — snapshot riwayat: unggahanId, metrics jsonb fleksibel (views, likes,
  comments, shares, saves, sales, klikEtalase, revenue — nullable sesuai platform), measuredAt.
  Insert snapshot baru + update kolom latest + hitung delta vs snapshot sebelumnya dalam satu
  operasi servis.

### Relasi & koeksis

- Content ↔ Produk many-to-many via join table; Unggahan tidak menduplikasi daftar produk.
- Entitas baru **koeksis** dengan `photos`/`collections`; pipa agent (tasks/postings) tidak
  disentuh. Latar belakang & trade-off: ADR-0006.
- Unggahan hanya boleh menunjuk Content yang sudah terdaftar (FK).

### Aturan bisnis

- Hapus Content yang masih punya Unggahan → **ditolak** dengan pesan jumlah unggahan; hapus
  Content tanpa Unggahan → ikut menghapus objek storage media-nya.
- Hapus Unggahan → cascade snapshot metriknya (riwayat ikut hilang bersama induknya — sadar
  dua langkah lewat AlertDialog).
- Platform Unggahan terdeteksi dari host/pola URL upload; suggestion Akun Sosmed dari handle
  (@username / pola path) bila dikenali — keduanya UX assist, tetap bisa dioverride manual.

### Metrik pipeline

- Engagement: tombol refresh (per baris + bulk) menandai Unggahan masuk antrean pengukuran;
  Hermes mengambil antrean dan melaporkan angka via endpoint REST/MCP baru. Endpoint ingest
  dirancang generik (sumber-agnostik) agar nanti bisa digantikan automation lain.
- Commerce: input manual (sales, klikEtalase, revenue) dari dashboard SHO; struktur jsonb
  extensible tanpa migration untuk key baru.
- Delta dihitung server-side saat snapshot baru masuk (latest − snapshot sebelumnya).
- ⚠️ Kewajiban docs: tool agent baru wajib masuk `docs/openapi.json` + tabel tools di
  `docs/hermes-agent-brief.md`.

### Storage

- Semua media final (foto, slide carousel, video reel) → object storage R2 yang sudah ada.
- Reel (file besar) via presigned multipart upload langsung ke bucket, batas praktis ±500MB;
  playback memakai pola proxy yang sama dengan foto.
- Link GDrive hanyalah teks opsional — app tidak berintegrasi dengan GDrive API.

### Halaman & UI (100% shadcn/ui native)

- `/content`: dialog "+ Register Content" (pola dialog registrasi Produk yang ada: validasi
  attempted-flag + FieldError, bukan disabled button) + section Library Content berupa kartu/
  daftar Content (jenis badge, preview media, produk, PIC).
- `/uploaded`: table shadcn baris = Unggahan dengan kolom: Content, platform badge, Akun Sosmed
  (+badge ditangani siapa), tanggal upload, link (buka/salin), views/likes/comments/shares +
  commerce, delta, latest update (waktu relatif). Filter platform & rentang tanggal (pola
  DatePicker range yang ada). Detail Sheet/Drawer untuk edit Unggahan, input metrik manual, dan
  riwayat snapshot.
- `/accounts`: tab ketiga Akun Sosmed (tabel + dialog baru, pola tab Akun Affiliate yang ada).
- `/team`: CRUD Anggota Tim (table + dialog).
- Navigasi: `/uploaded` label "Uploaded" di grup Monitoring; `/team` label "Tim" di grup Sistem.

## Testing Decisions

- **Satu seam**: lapisan servis data di `lib/` diuji langsung terhadap PGlite sungguhan (per-test
  database segar) — persis prior art `tests/api-affiliate-accounts.test.ts`. Yang dites adalah
  perilaku eksternal fungsi servis (hasil create/list/delete, pesan error bisnis), bukan detail
  implementasi.
- Cakupan test di seam tersebut: validasi registrasi per jenis media, M:N produk, blokir hapus
  Content berunggahan, insert snapshot + update latest + delta, dedupe Akun Sosmed, filter PIC
  bertipe staff, deteksi platform dari URL.
- Invarian skema mengikuti pola `tests/schema.test.ts`.
- UI tidak di-unit-test — diverifikasi QC browser (task space Affiliate-QC, DOM assertion +
  screenshot) sesuai aturan keras repo.

## Out of Scope

- Migrasi Foto/Koleksi lama menjadi Content, serta redesign penuh halaman `/content`.
- Penjadwalan otomatis pengukuran metrik (scheduler) — v1 manual-trigger.
- Otomatisasi metrik commerce via API resmi Shopee.
- Identitas login multi-staff (PIC dipilih manual dari Anggota Tim; belum ada auto-identity).
- Caption/captionTemplate untuk Content (konten organik ditulis langsung di platform).
- Integrasi GDrive API apa pun.

## Further Notes

- Istilah kanonik sudah direkam di `CONTEXT.md`: Content, Unggahan, Akun Sosmed, Anggota Tim —
  hindari sinonim terdaftar ("Materi", "post", dsb.).
- Keputusan koeksis Content vs Foto/Koleksi didokumentasikan di ADR-0006.
- Pengembangan dilakukan di worktree `feat/uploaded` (branch sama), basis d391786.

## Comments

- 2026-12-24: kode semua tiket selesai; yang tersisa hanya QC browser tiket 04–06 dengan object storage aktif.
