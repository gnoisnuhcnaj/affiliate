# Spec: Registry Akun Tunggal (/accounts)

Status: resolved (2026-12-24)
ADR: docs/adr/0009-registry-akun-tunggal.md
Tanggal keputusan: 2026-08-26 (sesi grilling — semua cabang design tree diputuskan user)

## Problem Statement

Tim mengelola akun platform di tiga registry terpisah (Akun Threads, Akun Affiliate, Akun Sosmed)
yang tidak menyimpan informasi login. Untuk memakai atau menyerahkan sebuah akun, orang harus
mencari kredensialnya di luar app (chat, catatan pribadi) dan tidak ada jejak siapa pernah
mengubah/membuka data sensitif itu.

## Solution

Satu tabel **Registry Akun** di /accounts (tanpa tab): setiap baris = satu Akun dengan platform,
username, email, password, persona, PIC. Password tersimpan terenkripsi dan hanya terbuka lewat
dialog konfirmasi yang mewajibkan pengetikan nama sendiri (tercatat di activity log). Setiap
perubahan nilai field tercatat di Riwayat Akun (nilai lama → baru, termasuk password lama).
Menghapus akun berarti mengarsipkannya. Ketiga registry lama dimigrasi masuk; tab-tab lama hilang.

## User Stories

1. Sebagai operator tim, saya ingin melihat SEMUA akun milik tim dalam satu tabel (platform,
   username, email, password tersamar, persona, PIC), sehingga saya tidak perlu bertanya-tanya
   akun apa saja yang kami punya.
2. Sebagai operator tim, saya ingin menambahkan akun baru dengan platform teks bebas (dengan
   saran threads/facebook/instagram/tiktok/shopee), sehingga layanan apa pun (mis. Gmail,
   Canva) bisa dicatat.
3. Sebagai operator tim, saya ingin duplikat login (platform + username sama, belum diarsipkan)
   ditolak dengan pesan jelas, sehingga registry bebas entri kembar.
4. Sebagai operator tim, saya ingin mengedit semua field akun dari satu dialog, sehingga
   koreksi data cepat.
5. Sebagai operator tim, saya ingin password tersamar (••••) secara default dengan tombol
   salin yang tetap bekerja tanpa membuka nilainya, sehingga screenshot/curahan mata tak
   langsung membocorkannya.
6. Sebagai operator tim, saat saya klik buka password saya harus melewati AlertDialog yang
   meminta saya mengetik nama saya sendiri sebelum tombol konfirmasi aktif, sehingga saya sadar
   akses ini tercatat atas nama saya.
7. Sebagai pemilik dashboard, saya ingin setiap pembukaan password tercatat di activity log
   (nama pembuka, akun mana, waktu — tanpa isi password), sehingga ada akuntabilitas.
8. Sebagai operator tim, saya ingin melihat Riwayat Akun per baris: daftar perubahan per field
   (nilai lama → baru + waktu), sehingga saya tahu kapan email/password/PIC diganti.
9. Sebagai operator tim, saya ingin nilai password LAMA pada riwayat ikut tersimpan (tersamar,
   bisa dibuka lewat alur konfirmasi yang sama), sehingga saya bisa memulihkan akses saat
   perangkat lain masih memakai sandi tua.
10. Sebagai operator tim, saya ingin mengarsipkan akun yang sudah tidak dipakai (konfirmasi
    AlertDialog), sehingga registry bersih tanpa kehilangan riwayatnya.
11. Sebagai operator tim, saya ingin toggle "Tampilkan arsip" untuk melihat kembali akun
    arsip beserta badge statusnya dan memulihkannya, sehingga arsip tidak lubang hitam.
12. Sebagai operator tim, saya ingin akun Threads-agent tetap punya dailyLimit & status
    aktif/paused di tabel yang sama, sehingga pengaturan komentar agent tidak berpindah tempat.
13. Sebagai Hermes agent (via API assignment), saya hanya di-assign akun yang punya dailyLimit
    dan aktif, sehingga akun non-komentar tidak pernah dipakai berkomentar.
14. Sebagai operator Unggahan, saya ingin picker akun publikasi membaca registry Akun yang
    belum diarsipkan, sehingga alur unggah organik tetap jalan seperti biasa.
15. Sebagai pengelola Link Affiliate produk, saya ingin picker pemilik link komisi membaca
    registry Akun, sehingga atribusi komisi tetap utuh setelah merge.
16. Sebagai operator tim, saya ingin data ketiga registry lama otomatis menjadi baris registry
    Akun setelah deploy (id & relasi task/posting/unggahan/link komisi tetap terhubung),
    sehingga tidak ada data hilang saat migrasi.
17. Sebagai developer, saya ingin endpoint social-accounts/affiliate-accounts dihapus bersih
    beserta konsumennya, sehingga tidak ada kode mati yang membaca tabel yang sudah tiada.

## Implementation Decisions

- **Satu tabel `accounts` diperluas** (bukan tabel baru): kolom baru `platform` (NOT NULL,
  default 'threads' untuk baris lama), `email` nullable, `passwordEncrypted` nullable,
  `persona` nullable, `pic` nullable, `handledBy` nullable, `archivedAt` timestamp nullable.
  Kolom lama (`username`, `dailyLimit`, `status`, `createdAt`) tetap.
- **Uniqueness**: constraint `username` UNIQUE global DILEPAS; diganti partial unique index
  `(platform, username) WHERE archived_at IS NULL`. Baris arsip boleh digantikan akun baru.
- **Enkripsi**: helper murni AES-256-GCM (node:crypto), key = scrypt dari env
  `CREDENTIALS_SECRET`; format tersimpan `v1:<iv>:<tag>:<ciphertext>` base64. Tanpa env:
  simpan/reveal password ditolak 503 dengan pesan konfigurasi (TIDAK ada fallback plaintext).
  Env baru didokumentasikan di .env.example.
- **Riwayat**: tabel `account_history` {id, accountId FK CASCADE, field, oldValue nullable,
  newValue nullable, changedAt}. Satu PATCH menulis satu baris per field yang benar-benar
  berubah (diff server-side). Perubahan password menyimpan nilai lama & baru TERENKRIPSI;
  field lain plaintext. Arsip/pulihkan tercatat sebagai perubahan field `archivedAt`.
  Tidak ada atribusi editor (auth bersama).
- **Reveal password**: POST reveal menerima `revealedBy` (nama bebas, wajib non-kosong,
  divalidasi server), mengembalikan password terdekripsi, dan menulis activity log event
  `account_password_revealed` (detail: accountId, username, revealedBy). UI memakai
  AlertDialog + Input wajib diisi sebelum tombol konfirmasi aktif (pola `attempted`/FieldError).
- **Arsip**: DELETE endpoint TIDAK ADA; ganti POST archive & restore (set/hapus `archivedAt`,
  validasi unique saat restore bila bentrok dengan akun aktif).
- **API baru** `/api/accounts` (+ `[id]`): GET list (password TIDAK pernah dikirim; hanya flag
  `hasPassword`), POST create, PATCH edit (menulis history), archive/restore/reveal sub-route.
  Semua di balik requireAuth. Endpoint `/api/social-accounts/*` dan
  `/api/affiliate-accounts/*` DIHAPUS beserta lib-nya; konsumen (unggahan panel/picker,
  product affiliate-links) membaca registry Akun (filter `archivedAt IS NULL`, plus filter
  platform shopee/tiktok untuk pemilik link komisi).
- **Assignment engine** (`lib/api-tasks.ts`): predicate tambah `dailyLimit IS NOT NULL`
  selain `status='active'`.
- **UI /accounts**: halaman tunggal tanpa Tabs. Card berisi Table shadcn: kolom Platform |
  Username | Email | Password (mask + DropdownMenu/salin/buka) | Persona | PIC | Status
  (badge; dailyLimit ringkas) | Aksi ⋯ (Edit, Riwayat, Arsip/Pulihkan). Toolbar: "+ Akun"
  (Dialog form) + toggle "Tampilkan arsip". Dialog riwayat menampilkan daftar perubahan.
  Komponen panel/dialog/actions milik 3 tab lama dihapus. Konfirmasi destruktif memakai
  AlertDialog sesuai aturan repo.
- **Migration satu file** (pola hand-edited seperti 0014/0016): ALTER accounts, backfill
  INSERT..SELECT dari social_accounts & affiliate_accounts (name→username; id asli
  dipertahankan; platform dari sumber), repoint FK `unggahans.social_account_id` dan
  `product_affiliate_links.affiliate_account_id` menuju accounts (aman karena id dipertahankan),
  drop kedua tabel lama, lepaskan UNIQUE(username), buat partial unique index.

## Testing Decisions

- Test hanya perilaku eksternal: respons HTTP route handler + efek DB yang terlihat (baris,
  history, activity log), bukan detail internal.
- Seam utama = route handler level, prior art `tests/api-affiliate-accounts.test.ts`
  (invoke handler langsung dengan Request). Suite in-memory PGlite yang sudah menjalankan
  rantai migration otomatis menguji migrasi (backfill, repoint FK, partial unique).
  **Catatan implementasi (2026-08):** seam yang dipakai adalah level lib (`lib/api-accounts.ts`,
  prior art `api-tasks`/`api-content`) karena handler tipis (validasi + mapping status) dan
  lib-lah yang memuat logika; guard route (400/503/409) tercakup sebagian via test schema/lib.
  Deviasi disetujui diam-diam saat review tiket 01 — dicatat di sini agar spec jujur.
- Modul yang dites: crypto helper (roundtrip + format + key salah gagal jelas);
  /api/accounts CRUD + diff-history (satu baris per field berubah; password old/new
  terenkripsi); reveal (validasi revealedBy, dekripsi benar, activity log tertulis);
  archive/restore (unique index vs arsip; restore bentrok → 409); assignment skip akun tanpa
  dailyLimit (extend tests/api-tasks.test.ts); schema test untuk FK baru + partial unique.
- Prior art lain: tests/schema.test.ts (FK/cascade/index), tests/api-tasks.test.ts
  (assignment usage counter).

## Out of Scope

- Atribusi "siapa yang mengedit" pada Riwayat Akun (butuh multi-user auth — belum ada).
- Permission/role per staff; semua pengguna dashboard setara.
- Rotasi/masa kedaluwarsa password; generator password.
- Import massal CSV; ekspor kredensial.
- Perubahan payload/tools Hermes agent (openapi.json tidak menyentuh accounts — diverifikasi).

## Further Notes

- Kehilangan `CREDENTIALS_SECRET` produksi = seluruh password tidak dapat dibaca lagi; key
  disimpan aman terpisah dari backup DB. Catatan deploy masuk spec tiket terakhir.
- Istilah domain (Akun, Persona, PIC, Arsip Akun, Riwayat Akun, Buka Password) sudah dirawat
  di CONTEXT.md; keputusan arsitektur di ADR-0009.

## Comments

- 2026-12-24: semua tiket (01–06) selesai; registry tunggal hidup di `/accounts` (ADR-0009). Dicocokkan dengan kode; kriteria di atas tidak diuji ulang satu per satu.
