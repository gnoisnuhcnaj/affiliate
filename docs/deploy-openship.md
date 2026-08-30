# Deploy ke VPS dengan Openship

Panduan deploy dashboard Affiliate LivouGroup ke VPS via [openship](https://github.com/oblien/openship). Produksi berjalan di `https://affiliate.livougroup.com`.

## Yang dibutuhkan

1. **Service Postgres** — buat database/service Postgres di openship, salin connection string internalnya.
2. **Service app** — deploy repo ini sebagai aplikasi Node (runtime Node/Docker sesuai pilihan di openship):
   - Build command: `pnpm install && pnpm build`
   - Start command: `pnpm start`
   - Port: 3000

## Environment variables

| Var | Nilai | Keterangan |
|---|---|---|
| `DATABASE_URL` | `postgresql://...` dari service Postgres | Wajib di produksi. Migration jalan otomatis saat app start. |
| `AGENT_API_KEY` | string acak (misal `openssl rand -hex 24`) | Dipakai Hermes agent di header `Authorization: Bearer`. |
| `S3_ENDPOINT` | `https://<account>.r2.cloudflarestorage.com` (R2) / endpoint MinIO | Wajib — object storage foto. |
| `S3_ACCESS_KEY` / `S3_SECRET_KEY` | kredensial object storage | Wajib — upload/hapus objek. |
| `S3_BUCKET` | `affiliate-product` | Nama bucket. |
| `S3_PUBLIC_URL` | URL publik bucket | Dipakai payload agent untuk URL foto. ⚠️ domain `pub-*.r2.dev` diblokir jaringan Indonesia — pakai domain VPS/CDN sendiri bila memungkinkan. |
| `S3_REGION` | `auto` (R2) / region MinIO | Opsional; default `auto`. |
| `CREDENTIALS_SECRET` | string acak panjang (misal `openssl rand -hex 32`) | Wajib sejak Registry Akun (ADR-0009, 2026-08). Kunci enkripsi password akun (AES-256-GCM). **Simpan terpisah dari backup DB** — tanpa env ini password tersimpan tak bisa dibuka/diisi, dan endpoint set/reveal menolak 503. |

Cara praktis: **Configuration → Object storage** di dashboard openship → pilih provider (Cloudflare R2 eksternal atau MinIO) → **Test & connect** memvalidasi kredensial dengan objek uji. Pastikan nama env yang ditulis sesuai `S3_*` di atas (connector menulis env standar openship; sesuaikan bila beda), dan `S3_PUBLIC_URL` tetap perlu ditambahkan manual di Environment variables karena connector tidak membuatnya.

## Foto di object storage

Foto disimpan di **object storage S3-compatible** (saat ini Cloudflare R2), bukan di disk server — **tidak perlu volume `photos/`**. Payload agent membawa URL publik storage langsung (`photos[].url`), jadi app VPS tidak perlu melayani file foto.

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

## Setelah deploy

- Buka `https://affiliate.livougroup.com` — dashboard siap dipakai.
- Serahkan `docs/hermes-agent-brief.md` ke Hermes agent beserta base URL dan nilai `AGENT_API_KEY`. Foto disajikan dari URL publik storage sehingga agent tidak perlu satu mesin yang sama.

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
