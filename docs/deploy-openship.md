# Deploy ke VPS dengan Openship

Panduan deploy dashboard Affiliate LivouGroup ke VPS via [openship](https://github.com/oblien/openship). Produksi berjalan di `https://affiliate.livougroup.com`.

## Yang dibutuhkan

1. **Service app** — deploy repo ini dari GitHub. Build memakai `Dockerfile` (bukan compose — lihat catatan di bawah).
2. **Database** — service **Supabase** di openship, disambungkan ke project ini lewat **Use in a project → DATABASE_URL → Internal**. Yang dipakai cuma Postgres-nya.

> **Kenapa Supabase, bukan compose?** Compose pernah dicoba dan **tidak dibaca** openship: `composePath` tetap `null`, `volumes` kosong, dan dashboard melaporkan "No services connected". Satu-satunya yang terbangun adalah container aplikasi sendiri — tanpa database, sehingga aplikasi diam-diam memakai PGlite.
>
> Katalog openship juga tidak punya template Postgres polos. Pilihan yang tersedia: Supabase (10 service) dan Neon (minimum 4 GB RAM). VPS ini punya **3,6 GB RAM / 2 core** — Neon ditolak `host-fit check` karena butuh 4096 MB sementara yang tersedia 3659 MB.
>
> Dari 10 service Supabase, **hanya `db` yang dipakai**. Sisanya menganggur dan aman dimatikan untuk menghemat RAM. Aplikasi tidak memakai SDK Supabase — pindah penyedia cukup ganti `DATABASE_URL`. File `docker-compose.yml` sengaja dibiarkan di repo sebagai rujukan, tetapi bukan jalur deploy yang aktif.

## Cara deploy (ringkas)

1. Commit & push ke `main` — openship menarik kode dari GitHub, bukan dari laptop.
2. Pastikan **Environment variables** terisi (lihat tabel di bawah).
3. Pastikan **Build image** berisi `node:22-alpine`. Tanpa itu deploy ditolak: `Pre-deploy checks failed: Missing required fields: build image`.
4. Klik **Deploy now**.

> ⚠️ **Redeploy manual bisa melewatkan lampiran jaringan database.** Bila setelah deploy muncul `getaddrinfo EAI_AGAIN db`, putuskan lalu sambungkan kembali koneksi service di **Apps & Services** — redeploy yang dipicu koneksi service-lah yang melampirkan jaringan dengan benar. Lihat bagian "Cara cepat mengecek kesehatan database".

## Environment variables

| Var | Nilai | Keterangan |
|---|---|---|
| `DATABASE_URL` | `postgresql://postgres:***@db:5432/postgres` | Wajib di produksi. **Diisi otomatis** oleh koneksi service Supabase (Use in a project → Internal) — jangan ditulis manual. Migration jalan otomatis saat app start. |
| `AGENT_API_KEY` | string acak (misal `openssl rand -hex 24`) | Dipakai Hermes agent di header `Authorization: Bearer`. |
| `SESSION_SECRET` | string acak panjang (misal `openssl rand -hex 32`) | Wajib untuk login dashboard. Secret nonempty ini menang atas fallback `DASHBOARD_PASSWORD`. Tanpa keduanya, runtime produksi fail-closed: proxy/API 503 dan page gate menolak; development lokal tetap terbuka. |
| `S3_ENDPOINT` | `https://<account>.r2.cloudflarestorage.com` (R2) / endpoint MinIO | Wajib — object storage foto. |
| `S3_ACCESS_KEY` / `S3_SECRET_KEY` | kredensial object storage | Wajib — upload/hapus objek. |
| `S3_BUCKET` | `affiliate-product` | Nama bucket. |
| `S3_PUBLIC_URL` | URL publik bucket | Dipakai payload agent untuk URL foto. ⚠️ **jangan pakai domain bawaan `pub-*.r2.dev`** — sertifikatnya dikelola Cloudflare dan bisa kedaluwarsa tanpa bisa diperpanjang sendiri. Pakai **Custom Domain** R2 (lihat bagian "Domain publik bucket" di bawah). |
| `S3_REGION` | `auto` (R2) / region MinIO | Opsional; default `auto`. |
| `CREDENTIALS_SECRET` | string acak panjang (misal `openssl rand -hex 32`) | Wajib sejak Registry Akun (ADR-0009, 2026-08). Kunci enkripsi password akun (AES-256-GCM). **Simpan terpisah dari backup DB** — tanpa env ini password tersimpan tak bisa dibaca/diisi, dan endpoint set/reveal menolak 503. Dipakai juga untuk menyimpan kunci Automate Tools di dalam database. |
| `POSTNIFY_API_KEY` | token `pos_…` | **Opsional.** Kunci Automate Tools. Kalau diisi, dipakai sampai admin menyimpan kunci baru lewat dialog (baris DB menang atas env). Kalau kosong, menyambungkan tool lewat dialog "Kunci Automate Tools" (ADR-0036) tetap bisa — env ini cuma jalan pintas untuk deployment yang belum pernah menyentuh UI. |
| `POSTNIFY_API_URL` | `https://platform.postnify.com/api` | Opsional; default-nya sudah nilai tersebut. Hanya perlu kalau memakai instalasi vendor sendiri. |
| `POSTNIFY_AUTH_SERVER` | `https://cli-auth.postnify.com` | Opsional; server otorisasi device-grant untuk fitur Sambungkan. Berbeda dari URL API posting. |

Cara praktis: **Configuration → Object storage** di dashboard openship → pilih provider (Cloudflare R2 eksternal atau MinIO) → **Test & connect** memvalidasi kredensial dengan objek uji. Pastikan nama env yang ditulis sesuai `S3_*` di atas (connector menulis env standar openship; sesuaikan bila beda), dan `S3_PUBLIC_URL` tetap perlu ditambahkan manual di Environment variables karena connector tidak membuatnya.

## ⚠️ Bucket produksi HARUS berbeda dari bucket dev

Ini aturan paling penting kalau website sudah dipakai staff.

**Kenapa:** hapus Content di aplikasi akan memanggil `deletePhoto()` (`lib/r2.ts`) yang
menghapus objek dari bucket. Objeknya hanya satu — yang membedakan lokal dan produksi
cuma baris databasenya. Jadi kalau bucket-nya sama, menghapus Content di laptop
menghapus aset asli milik staff, dan itu **tidak bisa di-undo**.

**Yang dilakukan:**

1. Buat bucket baru khusus development (mis. `affiliate-dev`) **terpisah** dari bucket produksi.
2. Buat kredensial API sendiri untuk bucket itu (jangan pakai punya produksi).
3. Isi `S3_*` di `.env` lokal dengan bucket dev tersebut. Nilai `S3_*` milik produksi
   tetap hanya di dashboard openship — jangan pernah disalin ke `.env` lokal.

Cara memeriksa bucket apa yang sedang dipakai mesin ini:

```bash
grep '^S3_BUCKET=' .env
```

Bandingkan dengan nilai `S3_BUCKET` di dashboard openship. **Kalau sama, berhenti dan
ganti dulu** sebelum memakai aplikasi lebih jauh.

Efek samping yang wajar: setelah ganti bucket, foto lama di database lokal akan 404
karena filenya masih di bucket lama. Itu tidak apa-apa — data lokal memang disposable.
Jalankan `pnpm tsx scripts/reset-local-db.ts`, lalu `pnpm seed:demo` untuk mengisi ulang.

## Foto di object storage

Foto disimpan di **object storage S3-compatible** (Cloudflare R2), bukan di disk server — **tidak perlu volume `photos/`**. Byte foto disajikan lewat proxy app (`/photos/[filename]`, `/videos/[filename]`), jadi tampilan dashboard tidak bergantung pada domain publik storage.

### Audit referensi media (read-only, admin)

Foto/video dibaca **hanya dari object storage**, termasuk development. Folder `photos/` dan `S3_ENABLED` tidak lagi menjadi fallback sumber bytes. Metadata/object key tetap di database, bukan bytes media. Storage belum configured = 503; objek missing = 404; provider/permission failure = 502, bukan fallback file lokal.

`GET /api/storage/media-audit?limit=50` memerlukan admin dan membaca referensi DB + S3 **HEAD**, tanpa upload/delete atau download seluruh video. Ikuti `nextCursor` lewat param `cursor` sampai null; `summary` hanya halaman itu, bukan total bucket. Concurrency HEAD maksimum 3 per request, satu audit aktif per proses, limit maksimum100. Respons `no-store`.

Status: `available` = HEAD sukses; `missing` = objek definitif tidak ditemukan; `unverified` = konfigurasi/akses/koneksi/bucket tidak dapat diperiksa; `invalid` = key tidak aman. Referensi historical snapshot dipisahkan melalui flag `historical`, warning snapshot malformed membuat `completeInventory=false`. Cakupan meliputi cover Content, video, slides, cover/extra produk, failure screenshot dan snapshot publikasi; upload draft tanpa referensi DB dan aset UI public tidak termasuk.

Audit ini menggunakan **DB dan bucket runtime yang memproses request**. Audit localhost bukan bukti semua objek produksi lengkap; pastikan scope bucket sebelum panggilan. HEAD API sukses juga tidak membuktikan URL publik agent/TLS dapat diakses. Tidak ada pemindahan/penghapusan otomatis bila objek missing.

### Domain publik bucket (`S3_PUBLIC_URL`) — jangan pakai `pub-*.r2.dev`

Nilai env ini dipakai untuk URL foto di **payload Hermes agent**, bukan untuk tampilan dashboard. Karena itu kualitas domainnya penting: agent akan gagal mengunduh foto bila domainnya bermasalah.

**Catatan koreksi (2026-08-31).** Dokumentasi lama menyebut domain `pub-*.r2.dev` "diblokir jaringan Indonesia". Itu **keliru** — yang terjadi adalah **sertifikat TLS `*.r2.dev` kedaluwarsa**. Bedanya penting: kalau ini blokir jaringan, tidak ada yang bisa diperbaiki dari sisi kita; kalau ini sertifikat, ada solusinya.

Cara memeriksa sendiri:

```bash
curl -I "https://<domain-bucket>/<nama-file-foto>"
```

Gejala sertifikat bermasalah: `SSL certificate problem: certificate has expired`.

**Solusi: aktifkan Custom Domain di bucket R2.**

1. Buka dashboard Cloudflare → **R2** → bucket `affiliate-product` → **Settings** → **Custom Domains** → **Connect Domain**.
2. Pilih subdomain dari domain yang sudah dikelola Cloudflare, mis. `foto.livougroup.com`.
3. Cloudflare menerbitkan dan **memperpanjang sertifikatnya otomatis**.
4. Isi `S3_PUBLIC_URL` di openship dengan `https://foto.livougroup.com`, lalu redeploy.

Tidak perlu pindah ke MinIO atau storage lain — R2 tetap dipakai, dan kode aplikasi sudah S3-generik sejak awal.

## CORS bucket untuk upload video reel (wajib)

Upload video Content (jenis *reel*) memakai presigned multipart PUT langsung dari browser ke bucket —
melewati batas body server. Agar browser diizinkan melakukan PUT tersebut, bucket harus punya **CORS policy**
(konfigurasi sekali; untuk R2: dashboard → R2 → bucket `affiliate-product` → Settings → CORS policy):

```json
[
  {
    "AllowedOrigins": ["https://affiliate.livougroup.com", "http://localhost:3000"],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

Tanpa `ETag` di `ExposeHeaders`, browser tidak bisa membaca ETag tiap part dan complete multipart akan gagal.
Playback video tidak butuh CORS — video distream lewat proxy app `/videos/<filename>` (sama seperti `/photos`).

## Troubleshooting: disk VPS penuh — segalanya error tanpa sebab jelas

Ini kegagalan yang paling membingungkan karena gejalanya tidak pernah menyebut
"disk". Yang terlihat malah:

- Dashboard openship menampilkan project kosong atau `API 500: Internal Server Error`
- Endpoint MCP/OAuth menolak dengan `Dynamic Client Registration rejected (HTTP 500)`
- Database tiba-tiba `getaddrinfo EAI_AGAIN db` padahal koneksinya sudah benar
- Aplikasi tetap merespons 200, tapi **data tidak tersimpan** (jatuh ke PGlite)

### Kenapa bisa begitu

Satu akar: **disk 0 bytes**. Docker tidak bisa menulis, sehingga container gagal
start. Postgres yang tidak bisa menulis masuk **crash loop** — dan karena nama
host `db` tidak terurai, aplikasi diam-diam beralih ke PGlite.

Perhatikan bahwa ini **bukan** kehabisan memori. Pada kejadian 2026-09-01,
memori masih tersisa 2,0 GiB saat disk sudah 100% penuh.

### Cara mendiagnosa

```bash
df -h /                 # Use% 100% = ini masalahnya
docker system df        # lihat porsi Images / Build Cache
docker ps -a --format "table {{.Names}}\t{{.Status}}"
```

Container dengan status `Restarting (1)` — terutama yang bernama `db` atau
`postgres` — menegaskan diagnosis ini.

### Cara membersihkan

```bash
docker image prune -a -f      # image tak terpakai; yang dipakai container aktif aman
docker builder prune -a -f
sudo sh -c 'truncate -s 0 /var/lib/docker/containers/*/*-json.log'
```

Pada kejadian 2026-09-01, ini mengembalikan **36 GB** dari 69 GB disk
(100% → 47%).

⛔ **Jangan pernah tambahkan `--volumes` atau jalankan `docker volume prune`.**
Volume adalah tempat database berada — menghapusnya berarti menghapus semua data
staff, dan tidak bisa dikembalikan.

Setelah ruang tersedia, hidupkan kembali container yang crash:

```bash
docker restart openship-postgres-1     # database openship, tunggu ~30 detik
docker restart openship-supabase-db    # database aplikasi, tunggu ~60 detik
docker ps --format "table {{.Names}}\t{{.Status}}"   # status harus jadi Up
```

### Pencegahan: pasang pembersihan otomatis

Tiap deploy membuat image baru ~1,6 GB, jadi disk akan penuh lagi bila dibiarkan.
Tambahkan ke crontab root di VPS:

```bash
0 4 * * * docker image prune -a -f >/dev/null 2>&1
```

Tanpa flag `--volumes`. Jadwal pukul 04:00 dipilih karena berada di luar jam
kerja, sehingga tidak mengganggu bila pembersihan berjalan lama.

## Troubleshooting: "Refusing to change the locked host port"

Gejala: redeploy gagal dengan

```
Refusing to change the locked host port for affiliate from 20000 to 20001
during a same-server redeploy. The existing workload and routes were left
unchanged.
```

Artinya deploy **ditolak** — aplikasi lama tetap berjalan, jadi ini bukan insiden.

**Port host bukan milik repo ini.** Angka 20000 (yang terkunci) dan 20001 (yang
diminta deploy baru) dialokasikan sendiri oleh openship saat service dibuat; tidak
ada satu pun file di repo ini yang menyebut keduanya, termasuk seluruh riwayat git.
Jadi ini murni urusan konfigurasi sisi openship, dan diselesaikan di dashboard
openship — bukan di kode.

Yang menjadikannya "locked": port host service `affiliate` sudah terpakai dan
openship sengaja tidak mau menggesernya saat redeploy di server yang sama. Deploy
baru meminta angka yang berbeda (naik satu), maka ditolak.

**Jangan commit `openship.json`.** Pernah dicoba (2026-08-30) dengan harapan
konfigurasinya berlaku di produksi — hasilnya justru lebih buruk: server mulai
membaca ulang konfigurasi deploy tiap push dan menghitung ulang alokasi port-nya,
itulah yang memicu 20000 → 20001. File itu dan `.openship/` keduanya tetap
di-`.gitignore`; konfigurasi deploy dikelola dari dashboard.

Cara menyelesaikan bila ini muncul lagi: buka pengaturan service `affiliate` di
dashboard openship, pastikan **host port**-nya bernilai sama dengan yang sedang
berjalan (jangan diganti), lalu ulangi deploy. Bila openship menolak mengubah port
pada workload yang sudah ada, hapus service-nya dan buat ulang — ia akan
mengalokasikan port baru dan mengunci yang itu.

Catatan terkait: `next start` mengikuti env `PORT` bila tidak diberi flag
(`next start --help`: `default: 3000, env: PORT`). Bila kelak perlu mengunci port
dari sisi aplikasi, tulis perintahnya langsung di start command, bukan lewat
`pnpm start -- -p 3000` — pnpm meneruskan `-p` sebagai direktori proyek, bukan
flag port (terbukti: `Invalid project directory provided ... /-p`).

## Backup

- Database: `pg_dump` (backup bawaan openship / cron manual).
- Foto: sudah di object storage — backup terpisah dari VPS (storage punya versioning/lifecycle sendiri bila dibutuhkan).

### Pasang backup otomatis (BELUM AKTIF — lakukan sekali di VPS)

Script `scripts/backup-postgres.sh` sudah ada, tapi **cron-nya belum terpasang**.
Tanpa ini, tidak ada satu pun salinan data produksi — dan migrasi berjalan otomatis
saat app start (lihat bagian "Migrasi" di bawah), jadi backup adalah satu-satunya
jalan untuk mengembalikan keadaan kalau ada yang salah.

Jalankan **di VPS**, bukan di laptop:

```bash
bash scripts/setup-backup-cron.sh
```

Script itu menambahkan entri cron harian jam 17:00 UTC (= 00:00 WIB), menyimpan dump
terkompresi ke `/var/backups/affiliate-postgres` dengan retensi 7 hari.

⚠️ **Satu hal yang harus diperiksa setelahnya:** cron tidak mewarisi env dari openship,
jadi `DATABASE_URL` harus ada di dalam crontab. Buka `crontab -e` dan pastikan barisnya
berisi `DATABASE_URL="..."` dengan nilai yang benar — kalau tidak, backup akan gagal
setiap malam dengan pesan `ERROR: DATABASE_URL not set`. Verifikasi keesokan harinya
dengan `tail /var/log/affiliate-backup.log`.

Cek berkala bahwa backup benar-benar berjalan:

```bash
crontab -l | grep backup-postgres    # entri ada?
ls -la /var/backups/affiliate-postgres/   # dump terbaru ada dan ukurannya wajar?
```

Cara restore dari backup: `zcat /var/backups/affiliate-postgres/affiliate_postgres_*.sql.gz | psql "$DATABASE_URL"`

## Migrasi berjalan otomatis — baca sebelum deploy

Migrasi Drizzle **dijalankan otomatis setiap kali app start** (`db/index.ts`) — juga
dari `pnpm staff:create --env prod` (`scripts/create-staff.ts`). Tidak ada konfirmasi
dan tidak ada rollback. Karena file migrasi dibuat oleh `pnpm db:generate` dari
database PGlite lokal yang kosong, perubahan pada `db/schema.ts` bisa menghasilkan
`DROP TABLE` / `DROP COLUMN` yang akan menghapus data staff begitu deploy selesai.

Pelindung yang sudah terpasang: **pre-commit hook memblokir** commit yang berisi
`DROP TABLE`, `DROP COLUMN`, atau `TRUNCATE` di `drizzle/*.sql`. Kalau penghapusan
memang disengaja, hook akan mencetak langkah backup yang harus dilakukan, lalu commit
bisa dilanjutkan dengan `SKIP_MIGRATION_GUARD=1 git commit ...`.

Sebelum push yang menyentuh skema, biasakan:

1. `ls -t drizzle/*.sql | head -1` lalu baca file terbaru — cari `DROP`/`TRUNCATE`.
2. Pastikan backup terbaru ada (lihat bagian Backup di atas).
3. Deploy, lalu cek aplikasi benar-benar jalan.

## Migration 0040 — satu Unggahan per Content/platform

Migration `0040_cold_cammi.sql` menambahkan unique index `(content_id, platform)`. Ia **menolak start migration bila ada duplikat**, tanpa memilih keeper atau menghapus catatan/metrics/cart.

Sebelum deploy schema ini:

1. Pastikan backup produksi terbaru dan prosedur restore tersedia.
2. Pada koneksi yang diizinkan untuk pemeriksaan read-only, jalankan:
   ```sql
   SELECT content_id, platform, count(*) AS count, array_agg(id ORDER BY id) AS ids
   FROM unggahans
   GROUP BY content_id, platform
   HAVING count(*) > 1;
   ```
3. Jika hasil tidak kosong, **jangan deploy migration ini** sebelum operator meninjau koreksi melalui jalur yang disetujui. Audit/fix ini tidak mengizinkan manipulasi data produksi.
4. Lokal: matikan dev server secara graceful, lalu `pnpm tsx scripts/check-unggahan-duplicates.ts` untuk laporan tanpa auto-migrate. Skrip menolak `DATABASE_URL`/mode produksi dan tidak menghapus data. Jangan jalankan bersamaan dengan dev server.
5. Setelah preflight bersih, deploy yang diminta operator akan menjalankan migration otomatis. Tidak perlu perintah migrate manual.

Tanpa `DATABASE_URL` pada runtime produksi, aplikasi kini menolak membuka DB; tidak lagi fallback PGlite. Build phase tetap tidak menginisialisasi database.

## Setelah deploy

- Buka `https://affiliate.livougroup.com` — dashboard siap dipakai.
- Serahkan `docs/hermes-agent-brief.md` ke Hermes agent beserta base URL dan nilai `AGENT_API_KEY`. Foto disajikan dari URL publik storage sehingga agent tidak perlu satu mesin yang sama.

### Membuat akun staff pertama

Dashboard mewajibkan login dan tidak ada pendaftaran mandiri, jadi akun pertama
harus dibuat dari luar. ⚠️ **`pnpm staff:create --env prod` tidak bisa dipakai
di sini** — skrip itu butuh koneksi database langsung dari laptop, sedangkan
database produksi beralamat di host internal Docker (`db`), yang hanya bisa
dijangkau dari dalam VPS.

Pakai endpoint bootstrap:

1. Set `BOOTSTRAP_ADMIN_TOKEN` di environment variables openship (nilai acak,
   mis. `openssl rand -hex 24`), lalu deploy.
2. Panggil sekali:

   ```bash
   curl -X POST https://affiliate.livougroup.com/api/setup/bootstrap-admin \
     -H 'Content-Type: application/json' \
     -d '{"token":"<TOKEN>","name":"Nama","username":"namauser","password":"<pw>","role":"admin"}'
   ```

3. Login dengan username dan password itu.

**Kosongkan `BOOTSTRAP_ADMIN_TOKEN` setelah selesai.** Endpoint mengembalikan 404
bila env ini tidak di-set, dan ia juga menolak bekerja begitu satu member human
pun tercatat — jadi pintunya menutup sendiri.

Selanjutnya, tambah staff lewat **UI Tim** di dashboard — tidak perlu endpoint ini lagi.

### Cara cepat mengecek kesehatan database

Kalau ada yang terasa aneh — data tidak tersimpan, halaman kosong, atau habis
redeploy — cek dulu apakah database benar-benar tersambung. Ini satu-satunya
pemeriksaan yang perlu dilakukan, dan tidak butuh login:

```bash
curl -X POST https://affiliate.livougroup.com/api/agent/heartbeat \
  -H "Authorization: Bearer $(grep '^AGENT_API_KEY=' .env.production | cut -d= -f2)"
```

| Respons | Arti |
|---|---|
| `{"ok":true}` | ✅ Database tersambung |
| `500` | ❌ Database tidak tersambung — aplikasi jatuh ke PGlite, **data tidak permanen** |
| `401` | API key salah |

**Kenapa pemeriksaan ini perlu.** Kegagalan koneksi tidak pernah terlihat di
UI: aplikasi tetap menjawab 200 di hampir semua endpoint. Tanpa `DATABASE_URL`
yang tersambung, Drizzle memilih PGlite — database di dalam container yang
lenyap setiap redeploy — dan semua data ikut hilang tanpa peringatan.

Kalau `500`, periksa log aplikasi. Sejak perbaikan di `db/index.ts`, kegagalan
koneksi mencetak penanda yang mudah dicari:

```
[db] DATABASE CONNECTION FAILED
  target : postgresql://db:5432/postgres
  cause  : getaddrinfo EAI_AGAIN db
```

- `EAI_AGAIN <host>` → nama host tidak terurai. Container aplikasi tidak
  terhubung ke jaringan database. Putuskan lalu sambungkan kembali koneksi
  service di **Apps & Services**, karena redeploy manual bisa melewatkan
  lampiran jaringan.
- `password authentication failed` → kredensial di `DATABASE_URL` tidak cocok.
- `Connection refused` → database mati atau salah port.

## Lokal (tanpa DATABASE_URL)

Tanpa `DATABASE_URL`, app memakai Postgres embedded (PGlite) di `data/pg` — cocok untuk pengembangan lokal; data lama SQLite sudah pernah di-port sekali via skrip one-shot (lihat history git `scripts/port-sqlite-to-pglite.ts`).

## Migration 0018 — penyatuan akun (ADR-0009, 2026-08)

Migration ini berjalan otomatis saat app start: isi tabel lama `social_accounts` & `affiliate_accounts` pindah ke registry `accounts` **dengan id asli dipertahankan** (relasi Unggahan & link affiliate produk ikut valid), lalu kedua tabel lama dihapus. Dua hal yang perlu diketahui operator:

- Handle yang bentrok dgn akun yang sudah ada di registry (platform + username sama) otomatis diganti suffix ` ·sosmed` / ` ·afiliasi` — edit manual setelahnya bila perlu.
- Set `CREDENTIALS_SECRET` **sebelum** deploy: baris hasil migrasi tidak punya password tersimpan (kolom kosong), tapi env ini wajib agar fitur set/buka password aktif sejak awal.

## Pindah dari laptop ke VPS

App bersifat stateless (semua data terstruktur di Postgres; foto di object storage), jadi pindah mesin = pindah database saja:

1. **Dump database lokal (PGlite):** dari app lokal, export data PGlite ke SQL (atau gunakan script port bila tersedia) → `backup.sql`. Alternatif sederhana: karena skala data kecil, re-input manual juga layak.
2. **Restore di VPS:** `psql "$DATABASE_URL_VPS" < backup.sql`
3. Di openship VPS: set `DATABASE_URL` (service Postgres VPS), `AGENT_API_KEY` (boleh sama), dan semua env `S3_*`; deploy repo yang sama.

Selesai — foto tidak perlu dipindah karena sudah di object storage (terpisah dari server).
