# Deploy ke VPS dengan Openship

Panduan deploy thread-posting dashboard ke VPS via [openship](https://github.com/oblien/openship).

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
| `PUBLIC_BASE_URL` | `https://domain-kamu.com` | Dipakai payload agent untuk URL foto. |

## Volume untuk foto

Foto disimpan di folder `photos/` di disk app. Mount **persistent volume** openship ke path `photos/` pada service app agar file tidak hilang saat redeploy.

## Backup

- Database: `pg_dump` (backup bawaan openship / cron manual).
- Foto: backup isi volume `photos/` (rsync/snapshot volume).

## Setelah deploy

- Buka `https://domain-kamu.com` — dashboard siap dipakai.
- Serahkan `docs/hermes-agent-brief.md` ke Hermes agent beserta base URL baru (`https://domain-kamu.com`) dan nilai `AGENT_API_KEY`. Foto kini disajikan dari URL publik sehingga agent tidak perlu satu mesin yang sama.

## Lokal (tanpa DATABASE_URL)

Tanpa `DATABASE_URL`, app memakai Postgres embedded (PGlite) di `data/pg` — cocok untuk pengembangan lokal; data lama SQLite sudah pernah di-port sekali via skrip one-shot (lihat history git `scripts/port-sqlite-to-pglite.ts`).

## Pindah dari laptop ke VPS

App bersifat stateless (semua data di Postgres + folder foto), jadi pindah mesin = pindah data:

1. **Dump database di laptop:** `pg_dump "$DATABASE_URL_LAPTOP" > backup.sql`
2. **Restore di VPS:** `psql "$DATABASE_URL_VPS" < backup.sql`
3. **Salin foto:** `rsync -av ./photos/ user@vps:<path-volume-foto-app>/`
4. Di openship VPS: set `DATABASE_URL` (service Postgres VPS), `AGENT_API_KEY` (boleh sama), `PUBLIC_BASE_URL` = domain VPS; mount volume foto; deploy repo yang sama.

Selesai — tidak ada transformasi data karena kedua sisi memakai Postgres yang sama.
