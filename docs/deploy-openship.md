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
| `R2_ACCOUNT_ID` | Cloudflare account ID | Wajib — storage foto di R2. |
| `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` | kredensial R2 API token | Wajib — upload/hapus objek R2. |
| `R2_BUCKET` | `affiliate-product` | Nama bucket. |
| `R2_PUBLIC_URL` | `https://pub-xxxx.r2.dev` | URL publik bucket (Settings → Public access). Dipakai payload agent untuk URL foto. |

## Foto di Cloudflare R2

Foto disimpan di **Cloudflare R2**, bukan di disk server — **tidak perlu volume `photos/`**. Payload agent membawa URL publik R2 langsung (`photos[].url`), jadi app VPS tidak perlu melayani file foto.

## Backup

- Database: `pg_dump` (backup bawaan openship / cron manual).
- Foto: sudah di R2 — backup terpisah dari VPS (R2 punya versioning/lifecycle sendiri bila dibutuhkan).

## Setelah deploy

- Buka `https://domain-kamu.com` — dashboard siap dipakai.
- Serahkan `docs/hermes-agent-brief.md` ke Hermes agent beserta base URL baru (`https://domain-kamu.com`) dan nilai `AGENT_API_KEY`. Foto disajikan dari URL publik R2 sehingga agent tidak perlu satu mesin yang sama.

## Lokal (tanpa DATABASE_URL)

Tanpa `DATABASE_URL`, app memakai Postgres embedded (PGlite) di `data/pg` — cocok untuk pengembangan lokal; data lama SQLite sudah pernah di-port sekali via skrip one-shot (lihat history git `scripts/port-sqlite-to-pglite.ts`).

## Pindah dari laptop ke VPS

App bersifat stateless (semua data terstruktur di Postgres; foto di R2), jadi pindah mesin = pindah database saja:

1. **Dump database lokal (PGlite):** dari app lokal, export data PGlite ke SQL (atau gunakan script port bila tersedia) → `backup.sql`. Alternatif sederhana: karena skala data kecil, re-input manual juga layak.
2. **Restore di VPS:** `psql "$DATABASE_URL_VPS" < backup.sql`
3. Di openship VPS: set `DATABASE_URL` (service Postgres VPS), `AGENT_API_KEY` (boleh sama), dan semua env R2; deploy repo yang sama.

Selesai — foto tidak perlu dipindah karena sudah di R2 (terpisah dari server).
