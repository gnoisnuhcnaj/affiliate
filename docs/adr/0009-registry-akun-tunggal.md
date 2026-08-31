# 0009 — Registry Akun tunggal dengan kredensial terenkripsi

Tanggal: 2026-08-26
Status: diterima

Tiga entitas akun yang terpisah (`accounts` Akun Threads, `affiliate_accounts` Akun Affiliate,
`social_accounts` Akun Sosmed) digabung menjadi SATU registry **Akun** di tabel `accounts`:
platform, username, email, password, persona, PIC. Halaman /accounts menjadi satu tabel tanpa tab.
Dipilih karena tim mengelola kredensial login semua akun di satu tempat; peran lama (komentar
agent / pemilik link komisi / publikasi organik) tetap tersirat lewat kolom operasional, bukan
tabel berbeda.

## Keputusan

- **Password & history terenkripsi reversible** (AES-256-GCM, key dari env `CREDENTIALS_SECRET`).
  Registry ini justru untuk *mengambil* password kembali, jadi hash tidak mungkin; plaintext di
  DB membocorkan backup. Kehilangan key = seluruh password tak terbaca lagi (disengaja).
- **Riwayat perubahan** (`account_history`): per field `nilai lama → nilai baru` + waktu,
  termasuk nilai password lama (terenkripsi, level proteksi sama). Tanpa atribusi pengubah —
  auth dashboard adalah satu password bersama.
- **Buka password** wajib konfirmasi AlertDialog: pengguna harus mengetik namanya sendiri;
  nama itu dicatat ke activity log ("siapa yang membuka"). Endpoint reveal ada dua:
  `/api/accounts/[id]/reveal` (password live) dan `/api/account-history/[id]/reveal`
  (pasangan nilai lama/baru dari Riwayat Akun). Alur "salin tanpa membuka" memakai endpoint
  yang sama — nilai dikirim ke clipboard tanpa dirender, audit tetap tercatat.
- **Hapus = arsip** (`archivedAt`, soft delete). Riwayat tetap bisa dilihat dari akun arsip.
- **Penanda peran**: `dailyLimit` nullable (hanya akun komentar agent; mesin assignment
  melewati baris tanpa `dailyLimit`), `handledBy`, `status` aktif/paused.
- **Form = identitas murni; operasional lewat tabel** (revisi 2026-08-26). Tambah Akun hanya
  menanyakan platform, username, email, password — semuanya wajib. Persona/PIC/status
  dilengkapi belakangan via Edit; `dailyLimit` dikelola per-baris lewat aksi "Set batas
  harian…" di tabel (kosong = bukan akun komentar agent). Tabel menampilkan username dan
  email sebagai kolom terpisah plus tanggal dibuat.
- **Tipe (Team Type)** — revisi lanjutan hari yang sama: label "Ditangani" ternyata redundan
  dengan PIC, tapi pembedanya tetap perlu, jadi `handledBy` dipresentasikan ulang sebagai
  **Tipe**: `agent` (dijalankan Hermes) atau `human` (dioperasikan orang). Kolom kini NOT NULL
  default `human` (migration 0019 meremaps nilai lama `staff`/NULL → `human`); dipilih saat
  Edit, tidak di form daftar. Tipe berbeda dari peran Akun Threads: dailyLimit menentukan
  pemakaian berkomentar agent, Tipe hanya klasifikasi kepemilikan.
- **Migrasi masuk**: baris ketiga tabel lama di-backfill ke `accounts` dengan id asli
  dipertahankan sehingga FK `tasks`/`postings`/`unggahans`/`product_affiliate_links` tidak
  perlu remap data; dua tabel lama lalu di-drop.

## Consequences

- Unik login = kombinasi `(platform, username)` pada baris yang belum diarsipkan
  (partial unique index); constraint `username` unik global yang lama dilepas.
- Env baru `CREDENTIALS_SECRET` wajib ada untuk simpan/buka password; tanpa itu server menolak
  dengan pesan jelas (tidak ada fallback plaintext senyap).
- Endpoint `/api/social-accounts/*` dan `/api/affiliate-accounts/*` dihapus; konsumennya
  (Unggahan, Link Affiliate produk) pindah membaca registry Akun.
- Catatan migrasi (2026-08, tiket 03): handle legacy yang bentrok dengan akun registry yang
  sudah ada diganti suffix ` ·sosmed` / ` ·afiliasi`; kolom `notes` lama dipetakan ke `persona`
  (field registry terdekat — bisa diedit setelahnya). Tidak ada kolom notes baru di registry.
