# Postgres Migration + Openship Deploy Prep — Design Doc

**Tanggal:** 2026-08-14
**Status:** Approved (keputusan desain via diskusi langsung)
**Lokasi:** `/Users/janchunsiong/thread-posting`

## 1. Tujuan

Dashboard siap deploy ke VPS via [openship](https://github.com/oblien/openship) dengan database produksi yang tepat.

## 2. Keputusan

| Aspek | Keputusan |
|---|---|
| Database produksi | **PostgreSQL** (first-class di openship; portabel ke Supabase/managed PG lain via `DATABASE_URL`) |
| Arsitektur driver | **Single dialect**: schema `pgTable` + 1 set migration. Produksi = node-postgres Pool (`DATABASE_URL`); lokal & test = **PGlite** (Postgres embedded WASM, tanpa server) |
| Foto | Tetap file di `photos/` + volume mount di openship (bukan di DB; bukan object storage dulu — upgrade path ke R2/MinIO nanti bila perlu) |
| Data lokal existing | Skrip one-shot memindahkan data SQLite (`data/app.db`) ke storage PGlite lokal |
| Env | `DATABASE_URL` (produksi), `AGENT_API_KEY`, `PUBLIC_BASE_URL` (domain VPS) |

## 3. Perubahan teknis

1. **Schema** (`db/schema.ts`): `sqliteTable` → `pgTable` (nama kolom snake_case sama; `text`/`integer` portabel).
2. **Driver** (`db/index.ts`):
   - `DATABASE_URL` ada → `drizzle(Pool)` dari `drizzle-orm/node-postgres`.
   - Tidak ada → `drizzle(new PGlite('./data/pg'))` dari `drizzle-orm/pglite` (persist di disk lokal).
3. **Migration**: `drizzle.config.ts` dialect `postgresql`; regenerate migration di `drizzle/`; hapus migration SQLite lama setelah data lokal dipindah.
4. **Data port** (`scripts/migrate-sqlite-to-pglite.ts`, tsx): baca `data/app.db` → insert ke PGlite sesuai urutan FK (collections → photos → collection_photos → accounts → hunts → hunt_metrics → tasks → postings → activity_log) → verifikasi jumlah baris. Idempotent-guard sederhana (skip jika tabel tujuan sudah berisi).
5. **Dependency**: tambah `pg`, `@types/pg`, `@electric-sql/pglite`; hapus `better-sqlite3`, `@types/better-sqlite3`.
6. **Test**: `createTestDb()` memakai PGlite in-memory + migrator PG; seluruh suite tetap hijau.
7. **Dokumentasi**: `docs/deploy-openship.md` — langkah deploy (app + Postgres service + env + volume `photos/` + build command), update README.

## 4. Perilaku yang tidak berubah

- Semua API, UI, automation rules, payload agent — tidak berubah.
- `PUBLIC_BASE_URL` tetap default `http://localhost:3000` untuk lokal.
- Folder `data/` dan `photos/` tetap git-ignored.

## 5. Risiko & catatan

- PGlite adalah Postgres embedded (WASM) — semantik SQL identik dengan PG produksi; menghilangkan kelas bug perbedaan dialect (pelajaran dari insiden cascade migration SQLite).
- `next build` harus diverifikasi (selama ini hanya `next dev`).
- Backup produksi = `pg_dump` (disediakan openship) + backup volume `photos/`.
