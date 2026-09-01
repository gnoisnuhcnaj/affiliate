# Deploy memakai Docker Compose di openship

Tanggal: 2026-08-31
Status: **digantikan** oleh [ADR-0016](0016-database-supabase-hanya-postgres.md)

> **Revisi 2026-09-01:** compose **tidak pernah dibaca openship**. Yang terbangun
> hanya container aplikasi, tanpa database — sehingga aplikasi diam-diam memakai
> PGlite dan data tidak permanen. ADR ini dibiarkan sebagai catatan apa yang
> sudah dicoba dan mengapa gagal; keputusan yang berlaku ada di ADR-0016.

## Konteks

Project openship dibuat ulang setelah service lama (app + postgres) dihapus.
Waktu memilih database, katalog openship ternyata **tidak punya template
Postgres polos**. Pilihan yang tersedia:

- **Supabase** — 11 container: db, kong, auth (gotrue), rest, realtime, storage,
  imgproxy, meta, studio. Padahal aplikasi hanya butuh Postgres.
- **Neon** — satu container, tetapi minimum **4 GB RAM / 2 core**.

Ukuran VPS diukur lewat `host-fit`: **3.659 MB RAM / 2 core**. Neon ditolak
karena butuh 4096 MB sementara yang tersedia 3659 MB.

Awalnya Supabase sempat dibuat (`proj_2qkdpRGXIwAcoZsM`), lalu dihapus sebelum
pernah di-deploy — 11 container di mesin yang sudah menjalankan openship sendiri
(api, dashboard, postgres, edge, redis) plus aplikasi, dinilai terlalu berat.

Catatan terpisah: endpoint MCP untuk menambah service ke project yang sudah ada
(`POST /api/projects/:id/services`) menolak dengan `service '*' not found`, jadi
menambah service satu per satu lewat API tidak bisa dilakukan.

## Keputusan

**Satu file `docker-compose.yml` berisi dua service**: aplikasi Next.js dan
`postgres:17-alpine`, dihubungkan ke openship lewat field **Compose file** pada
halaman deploy config (isi `docker-compose.yml`).

Alasan:

- Cukup dua container, bukan sebelas.
- Postgres punya volume persisten (`affiliate_pg_data`), jadi data tidak hilang
  saat redeploy.
- `DATABASE_URL` memakai nama host internal compose (`postgres`), sehingga
  aplikasi tidak perlu tahu alamat IP kontainer.
- `depends_on: service_healthy` membuat app menunggu Postgres benar-benar siap —
  penting karena migrasi Drizzle berjalan otomatis saat app start (`db/index.ts`)
  dan akan gagal bila menabrak database yang belum siap.

Dockerfile multi-stage memakai `node:22-alpine`, mengikuti image build bawaan
openship. Folder `drizzle` dan `db` ikut disalin ke stage runtime karena migrasi
dijalankan saat app start.

Environment variables **tidak ditulis** di compose — nilainya diisi dari
dashboard openship lewat placeholder `${...}`, dengan 6 nilai ditandai rahasia
(terenkripsi saat disimpan). Pengecualian: `POSTGRES_PASSWORD` dipakai dua kali
(service postgres dan `DATABASE_URL`), sehingga harus konsisten.

## Konsekuensi

- **Build image wajib diisi** (`node:22-alpine`). Tanpa itu deploy ditolak:
  `Pre-deploy checks failed: Missing required fields: build image`.
- Compose menjadi sumber kebenaran untuk topologi deploy, bukan konfigurasi
  dashboard. Mengubah service berarti mengubah file dan push ke GitHub.
- `docs/deploy-openship.md` diperbarui: bagian "Yang dibutuhkan" tidak lagi
  menyuruh membuat service Postgres terpisah di openship.

## Hal yang belum terverifikasi

Dockerfile belum pernah di-build di mesin pengembang (tidak ada Docker di
laptop). Build pertama di VPS adalah ujian pertamanya. Build Next.js 16 di
mesin 2 core / 3,6 GB RAM tergolong berat dan bisa saja gagal atau lambat.
