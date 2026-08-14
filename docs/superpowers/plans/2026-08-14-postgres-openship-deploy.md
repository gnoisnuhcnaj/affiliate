# Postgres Migration + Openship Deploy Prep — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Database berpindah ke PostgreSQL single-dialect (produksi: node-postgres via `DATABASE_URL`; lokal & test: PGlite embedded), data lokal SQLite ter-port, dan dokumentasi deploy openship/VPS lengkap.

**Architecture:** Satu schema `pgTable` + satu set migration (dialect postgresql). `db/index.ts` memilih driver berdasarkan env `DATABASE_URL`. Migration dijalankan otomatis saat app start (kedua driver) sehingga deploy tidak butuh langkah migrate terpisah.

**Tech Stack:** drizzle-orm (pg-core), `pg` (node-postgres), `@electric-sql/pglite`, Next.js 15. Branch: `feat/postgres-deploy` (dari `main`).

## Global Constraints

- Lokasi: `/Users/janchunsiong/thread-posting`; TypeScript strict, no `any`; UI/API behavior TIDAK berubah
- Data user lokal (`data/app.db`: 1 koleksi "Yellow Lucu" `0wc3cK-WhH8iNiIVGCnac`, 1 foto `4wSPiLpzapU5mNXmkNQty` file `V78Wuy36QxuUHNoWrQne-.jpg` link `abcded`, 1 join row) HARUS ter-port utuh ke storage PGlite lokal — jangan pernah menghapus file/data user
- Folder `data/` dan `photos/` tetap git-ignored
- Commit messages conventional

---

### Task 1: Swap ke Postgres single-dialect + port data + deploy docs

Satu task kohesif (perubahan saling bergantung); kerjakan fase berurutan, commit di akhir tiap fase.

#### Fase A — Dependensi + schema pgTable

- [ ] **Step 1: Buat branch**

```bash
git checkout -b feat/postgres-deploy
```

- [ ] **Step 2: Tambah dependensi Postgres (better-sqlite3 DITAHAN dulu untuk port data)**

```bash
pnpm add pg @electric-sql/pglite
pnpm add -D @types/pg
```

- [ ] **Step 3: Konversi `db/schema.ts` ke pgTable**

Ganti baris import dan semua `sqliteTable` → `pgTable`:

```ts
import { pgTable, text, integer, primaryKey } from 'drizzle-orm/pg-core'
```

Setiap `sqliteTable(` menjadi `pgTable(` — seluruh definisi kolom (nama snake_case, `.notNull()`, `.default()`, `.unique()`, `.references(..., { onDelete: 'cascade' })`, composite `primaryKey`) TIDAK berubah karena API-nya identik.

- [ ] **Step 4: Update `drizzle.config.ts`**

```ts
import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  schema: './db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: { url: process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/thread_posting' },
})
```

- [ ] **Step 5: Regenerasi migration (hapus migration SQLite lama)**

```bash
rm -rf drizzle
pnpm db:generate
```

Expected: satu file `drizzle/0000_*.sql` dialect postgres + `drizzle/meta/`. BACA file SQL-nya: harus berisi CREATE TABLE untuk 9 tabel dengan constraint yang benar (PK, UNIQUE username/post_url/task_id/hunt_id, composite PK collection_photos, FK cascade untuk photos di collection_photos dan hunt_metrics).

#### Fase B — Driver ganda + auto-migrate saat start

- [ ] **Step 6: Ganti `db/index.ts`**

```ts
import path from 'node:path'
import fs from 'node:fs'
import { Pool } from 'pg'
import { drizzle as drizzleNodePg } from 'drizzle-orm/node-postgres'
import { migrate as migrateNodePg } from 'drizzle-orm/node-postgres/migrator'
import { PGlite } from '@electric-sql/pglite'
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite'
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator'
import * as schema from './schema'

const MIGRATIONS_DIR = path.join(process.cwd(), 'drizzle')
const databaseUrl = process.env.DATABASE_URL

async function createDb() {
  if (databaseUrl) {
    // Production: real PostgreSQL (openship/managed) via DATABASE_URL
    const pool = new Pool({ connectionString: databaseUrl })
    const db = drizzleNodePg(pool, { schema })
    await migrateNodePg(db, { migrationsFolder: MIGRATIONS_DIR })
    return db
  }
  // Local dev: embedded Postgres (PGlite), persisted under data/pg
  const dataDir = path.join(process.cwd(), 'data')
  fs.mkdirSync(dataDir, { recursive: true })
  const client = new PGlite(path.join(dataDir, 'pg'))
  const db = drizzlePglite(client, { schema })
  await migratePglite(db, { migrationsFolder: MIGRATIONS_DIR })
  return db
}

const dbPromise = createDb()

/** Await this in every consumer instead of importing `db` directly. */
export async function getDb() {
  return dbPromise
}

export type Db = Awaited<ReturnType<typeof getDb>>
```

CATATAN PENTING: pola lama `export const db` menjadi `getDb()` async karena migrate harus selesai sebelum query. SEMUA konsumen `db` di `app/api/**` dan `lib/**` harus berubah dari:

```ts
import { db } from '@/db'
// ... await db.select()...
```

menjadi:

```ts
import { getDb } from '@/db'
// ... const db = await getDb(); await db.select()...
```

(consumen: `app/api/photos/route.ts`, `app/api/photos/[id]/route.ts`, `app/api/collections/route.ts`, `app/api/collections/[id]/route.ts`, `app/api/collections/[id]/photos/route.ts`, `app/api/collections/[id]/photos/[photoId]/route.ts`, `app/api/accounts/route.ts`, `app/api/accounts/[id]/route.ts`, `app/api/hunts/[id]/skip/route.ts`, `app/api/tasks/[id]/reset/route.ts`, `app/api/agent/tasks/route.ts`, `app/api/agent/tasks/[id]/claim/route.ts`, `app/api/agent/tasks/[id]/failed/route.ts`, `app/api/agent/postings/route.ts`, `app/api/agent/hunts/route.ts`, `app/api/agent/heartbeat/route.ts`, halaman: `app/page.tsx`, `app/collections/page.tsx`, `app/collections/[id]/page.tsx`, `app/gallery/page.tsx`, `app/tracker/page.tsx`, `app/hunting/page.tsx`, `app/accounts/page.tsx`; lib menerima parameter `db` sehingga TIDAK berubah: `lib/api-tasks.ts`, `lib/api-postings.ts`, `lib/api-hunts.ts`, `lib/heartbeat.ts`, `lib/activity-log.ts` — hanya type import `Db` yang otomatis tetap valid).

Verifikasi cepat: `grep -rn "from '@/db'" app lib scripts` lalu pastikan tidak ada lagi `import { db }` value-import (kecuali type `Db`).

- [ ] **Step 7: Update `tests/helpers/test-db.ts` ke PGlite in-memory**

```ts
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import * as schema from '@/db/schema'

export async function createTestDb() {
  const client = new PGlite()
  const db = drizzle(client, { schema })
  await migrate(db, { migrationsFolder: './drizzle' })
  return db
}
```

`createTestDb` sekarang ASYNC — update semua test yang memanggilnya menjadi `await createTestDb()`:
`tests/schema.test.ts`, `tests/api-tasks.test.ts`, `tests/api-postings.test.ts`, `tests/api-task-status.test.ts`, `tests/api-hunts.test.ts`, `tests/task-generation.test.ts`, `tests/activity-log.test.ts`, `tests/heartbeat.test.ts` (cek semua file test dengan `grep -rn "createTestDb()" tests`).

Jika `drizzle-orm/pglite/migrator` tidak tersedia di versi drizzle terpasang, fallback: baca setiap file SQL dari `drizzle/` sesuai urutan `drizzle/meta/_journal.json` dan eksekusi via `db.execute(sql.raw(content))` (import `sql` dari `drizzle-orm`); laporkan deviasi ini di report.

- [ ] **Step 8: Jalankan test**

Run: `pnpm test`
Expected: 61/61 PASS (PGlite in-memory). Jika ada kegagalan karena perbedaan perilaku PG, perbaiki dengan cara yang tetap benar untuk kedua target (jangan special-case dialect).

- [ ] **Step 9: Commit Fase A+B**

```bash
git add -A
git commit -m "feat(db): switch to Postgres single-dialect (node-postgres + PGlite) with auto-migrate"
```

#### Fase C — Port data SQLite → PGlite lokal

- [ ] **Step 10: Tulis `scripts/port-sqlite-to-pglite.ts`**

```ts
/**
 * One-shot port of local SQLite data (data/app.db) into the local PGlite store (data/pg).
 * Run once after the Postgres switch: pnpm tsx scripts/port-sqlite-to-pglite.ts
 * Idempotent: skips if the target collections table already has rows.
 */
import Database from 'better-sqlite3'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import path from 'node:path'
import * as schema from '../db/schema'

async function main() {
  const sqlitePath = path.join(process.cwd(), 'data', 'app.db')
  const sqlite = new Database(sqlitePath, { readonly: true })

  const client = new PGlite(path.join(process.cwd(), 'data', 'pg'))
  const db = drizzle(client, { schema })
  await migrate(db, { migrationsFolder: path.join(process.cwd(), 'drizzle') })

  const existing = await db.select({ id: schema.collections.id }).from(schema.collections)
  if (existing.length > 0) {
    console.log('Target sudah berisi data — port dilewati.')
    await client.close()
    sqlite.close()
    return
  }

  // FK-safe order
  const collections = sqlite.prepare('SELECT * FROM collections').all() as Array<typeof schema.collections.$inferInsert>
  const photos = sqlite.prepare('SELECT * FROM photos').all() as Array<typeof schema.photos.$inferInsert>
  const collectionPhotos = sqlite.prepare('SELECT * FROM collection_photos').all() as Array<typeof schema.collectionPhotos.$inferInsert>
  const accounts = sqlite.prepare('SELECT * FROM accounts').all() as Array<typeof schema.accounts.$inferInsert>
  const hunts = sqlite.prepare('SELECT * FROM hunts').all() as Array<typeof schema.hunts.$inferInsert>
  const huntMetrics = sqlite.prepare('SELECT * FROM hunt_metrics').all() as Array<typeof schema.huntMetrics.$inferInsert>
  const tasks = sqlite.prepare('SELECT * FROM tasks').all() as Array<typeof schema.tasks.$inferInsert>
  const postings = sqlite.prepare('SELECT * FROM postings').all() as Array<typeof schema.postings.$inferInsert>
  const activityLog = sqlite.prepare('SELECT * FROM activity_log').all() as Array<typeof schema.activityLog.$inferInsert>

  if (collections.length) await db.insert(schema.collections).values(collections)
  if (photos.length) await db.insert(schema.photos).values(photos)
  if (collectionPhotos.length) await db.insert(schema.collectionPhotos).values(collectionPhotos)
  if (accounts.length) await db.insert(schema.accounts).values(accounts)
  if (hunts.length) await db.insert(schema.hunts).values(hunts)
  if (huntMetrics.length) await db.insert(schema.huntMetrics).values(huntMetrics)
  if (tasks.length) await db.insert(schema.tasks).values(tasks)
  if (postings.length) await db.insert(schema.postings).values(postings)
  if (activityLog.length) await db.insert(schema.activityLog).values(activityLog)

  const counts = {
    collections: (await db.select().from(schema.collections)).length,
    photos: (await db.select().from(schema.photos)).length,
    collectionPhotos: (await db.select().from(schema.collectionPhotos)).length,
    accounts: (await db.select().from(schema.accounts)).length,
    hunts: (await db.select().from(schema.hunts)).length,
    tasks: (await db.select().from(schema.tasks)).length,
    postings: (await db.select().from(schema.postings)).length,
  }
  console.log('Port selesai:', JSON.stringify(counts))
  await client.close()
  sqlite.close()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
```

- [ ] **Step 11: Jalankan port + verifikasi**

```bash
pnpm tsx scripts/port-sqlite-to-pglite.ts
```

Expected output: `Port selesai: {"collections":1,"photos":1,"collectionPhotos":1,...}`.

Verifikasi langsung ke PGlite:

```bash
node -e "
(async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const c = new PGlite('./data/pg');
  console.log('collections:', (await c.query('SELECT id, name, status FROM collections')).rows);
  console.log('photos:', (await c.query('SELECT id, filename, affiliate_link FROM photos')).rows);
  console.log('join:', (await c.query('SELECT * FROM collection_photos')).rows);
  await c.close();
})()
"
```

Expected: Yellow Lucu + foto (`abcded`) + 1 join row. File `photos/V78Wuy36QxuUHNoWrQne-.jpg` masih ada. `data/app.db` TIDAK dihapus (jadi backup).

- [ ] **Step 12: Hapus better-sqlite3 (setelah port terbukti)**

```bash
pnpm remove better-sqlite3 @types/better-sqlite3
```

Lalu edit `scripts/port-sqlite-to-pglite.ts`: file ini butuh better-sqlite3 yang baru dihapus — karena port sudah selesai dan bersifat one-shot, HAPUS file ini (`rm scripts/port-sqlite-to-pglite.ts`) agar tidak ada import rusak di repo. (Jejaknya tetap ada di git history bila dibutuhkan lagi.)

Perbarui `pnpm-workspace.yaml`: buang entri allow-build `better-sqlite3` (biarkan esbuild/sharp/dll yang masih dipakai).

- [ ] **Step 13: Verifikasi penuh**

Run: `pnpm exec tsc --noEmit && pnpm lint && pnpm test`
Expected: tsc clean, lint 0 errors, 61/61 pass.

- [ ] **Step 14: Commit Fase C**

```bash
git add -A
git commit -m "feat(db): port local SQLite data to PGlite and drop better-sqlite3"
```

#### Fase D — Verifikasi produksi-like + dokumentasi deploy

- [ ] **Step 15: Update `.env.example`**

```
# Kosongkan untuk lokal (pakai PGlite embedded di data/pg).
# Isi dengan connection string Postgres di VPS/openship untuk produksi.
# DATABASE_URL=postgresql://user:password@host:5432/thread_posting

AGENT_API_KEY=change-me-to-a-random-string

# URL publik app — default lokal; ganti dengan domain VPS saat produksi.
PUBLIC_BASE_URL=http://localhost:3000
```

- [ ] **Step 16: Verifikasi build + start produksi-lokal**

```bash
pnpm build
```

Expected: build sukses (ini pertama kalinya `next build` dijalankan — laporkan warning signifikan apa pun).

```bash
pnpm start
```

(background; tunggu ready) lalu:

```bash
curl -s http://localhost:3000/api/collections | head -c 300
```

Expected: JSON berisi "Yellow Lucu" — bukti app membaca data dari PGlite lewat jalur `getDb()`. Cek juga `GET /api/photos` dan halaman `/` (200). Stop server setelahnya.

- [ ] **Step 17: Tulis `docs/deploy-openship.md`**

```markdown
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
```

- [ ] **Step 18: Update README**

Tambah section singkat setelah "Menjalankan":

```markdown
## Database

- **Lokal (default):** Postgres embedded (PGlite) di `data/pg` — tanpa setup apa pun.
- **Produksi/VPS:** set `DATABASE_URL` ke Postgres (misal service Postgres openship). Migration otomatis saat app start. Panduan lengkap: `docs/deploy-openship.md`.
```

Dan ganti baris catatan migrasi lama bila menyebut SQLite.

- [ ] **Step 19: Commit Fase D**

```bash
git add -A
git commit -m "docs: add openship/VPS deploy guide and Postgres env setup"
```

---

## Self-Review Notes (untuk pelaksana)

1. **Risiko utama**: `import { db }` value-import yang terlewat diubah ke `getDb()` → tsc akan menangkap sebagian; sisanya (runtime) ditangkap oleh smoke test Step 16. Grep dua kali.
2. `lib/*` menerima `db` sebagai parameter — TIDAK perlu diubah kecuali type import bermasalah.
3. Urutan commit per fase penting agar tiap commit hijau ( Fase A+B dulu, port di Fase C baru hapus better-sqlite3 — jangan dibalik).
4. Jangan sentuh data user: `data/app.db` tetap ada sebagai backup; `photos/` tidak disentuh.
5. Jika `next build` gagal karena evaluasi route saat build (semestinya tidak — semua force-dynamic), laporkan BLOCKED dengan error lengkap.
