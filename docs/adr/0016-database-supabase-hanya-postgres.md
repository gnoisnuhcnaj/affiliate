# Database produksi: Supabase, tetapi hanya Postgres-nya

Tanggal: 2026-09-01
Status: diterima
Menggantikan: [ADR-0015](0015-deploy-docker-compose-di-openship.md) (compose)

## Konteks

[ADR-0015](0015-deploy-docker-compose-di-openship.md) memilih `docker-compose.yml`
berisi app + `postgres:17-alpine`. Pilihan itu **gagal**: openship tidak pernah
membaca file compose. Tiga bukti independen:

- `composePath` tetap `null`
- `volumes` berisi `[]` — tidak ada volume persisten
- dashboard melaporkan **"No services connected"**

Yang terbangun hanya container aplikasi. Tanpa database, `db/index.ts` memilih
PGlite — database di dalam container yang lenyap setiap redeploy. Aplikasi
terlihat sehat (hampir semua endpoint menjawab 200) sehingga kegagalan ini tidak
segera terdeteksi.

Katalog openship tidak punya template Postgres polos. Pilihan yang tersedia:

- **Supabase** — 10 service: db, kong, auth (gotrue), rest, realtime, storage,
  imgproxy, meta, studio, analytics
- **Neon** — satu container, tetapi minimum **4 GB RAM / 2 core**

Ukuran VPS terukur: **3.659 MB RAM / 2 core**. Neon ditolak `host-fit check`
karena butuh 4096 MB sementara yang tersedia 3659 MB.

Ada juga jalur ketiga: database di luar openship (mis. Neon cloud). Tetapi itu
berarti data staff tersimpan di layanan pihak ketiga, dan menambah satu akun
yang harus dikelola.

## Keputusan

**Pasang service Supabase, lalu hubungkan hanya output `DATABASE_URL`-nya ke
project aplikasi** (lewat *Use in a project → DATABASE_URL → mode Internal*).

Dari 10 service Supabase, **hanya `db` yang dipakai**. Sisanya dibiarkan
menganggur karena aplikasi tidak membutuhkannya, dan sebagian bisa dimatikan
untuk menghemat RAM.

Yang penting: **aplikasi tidak memakai SDK Supabase sama sekali.** Tidak ada
`@supabase/supabase-js` di `package.json`, tidak ada kode websocket, dan tidak
ada env `SUPABASE_URL` / `ANON_KEY`. Konsekuensinya:

- **Login bukan punya Supabase.** Sesi dihitung sendiri dengan HMAC-SHA256 dari
  `SESSION_SECRET` (`proxy.ts`); data staff tersimpan di tabel `team_members`
  milik aplikasi, bukan di `auth.users` milik Supabase.
- **Foto tidak di Supabase Storage**, melainkan di Cloudflare R2.
- **Pindah penyedia database = ganti `DATABASE_URL` saja**, tanpa menyentuh kode.

Mode **Internal** dipilih agar database tidak terekspos ke internet — kredensial
di connection string adalah akses superuser, yang bisa melewati aplikasi bila
jatuh ke tangan yang salah.

## Konsekuensi

- `DATABASE_URL` beralamat di host internal Docker (`db`), sehingga **perintah
  yang butuh koneksi database langsung dari laptop tidak bisa dipakai** —
  termasuk `pnpm staff:create --env prod`. Ini memunculkan masalah ayam-dan-telur
  yang diselesaikan `POST /api/setup/bootstrap-admin` (dikunci
  `BOOTSTRAP_ADMIN_TOKEN`, dan menutup diri begitu satu member tercatat).
- **Redeploy manual bisa melewatkan lampiran jaringan database.** Gejalanya
  `getaddrinfo EAI_AGAIN db`. Solusinya: putuskan lalu sambungkan kembali
  koneksi service di **Apps & Services** — redeploy bertipe `service-connection`
  yang melampirkan jaringan dengan benar.
- Supabase **tidak menyediakan backup** untuk kita; `pg_dump` tetap perlu
  dipasang dengan cron.
- Kegagalan koneksi kini mencetak penanda `[db] DATABASE CONNECTION FAILED`
  (lihat commit "Buat kegagalan koneksi database terlihat"). Sebelumnya kegagalan
  disembunyikan oleh `getDb()` yang mengembalikan `null`.

## Yang belum selesai

- Koneksi jaringan database belum stabil: redeploy terakhir masih menghasilkan
  `EAI_AGAIN db`, sehingga aplikasi masih berjalan di PGlite.
- Service Supabase yang menganggur belum dimatikan.
- MCP openship tidak bisa membaca project Supabase (bisa membuat, tidak bisa
  membaca), sehingga verifikasi dilakukan lewat endpoint aplikasi, bukan API
  openship.
