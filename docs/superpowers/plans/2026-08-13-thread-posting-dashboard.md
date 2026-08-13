# Thread Posting Dashboard — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Membangun dashboard local (Next.js) untuk mengelola koleksi foto affiliate, memantau agent Hermes menyebarkan komentar di Threads, dan memonitor hasil hunting postingan viral.

**Architecture:** Next.js App Router monolith — satu app berisi dashboard UI dan REST API untuk agent. Data di SQLite lokal (Drizzle ORM), foto di folder lokal `photos/` yang disajikan via route publik. Semua business logic di `src/lib` menerima parameter `db` agar bisa di-unit-test dengan in-memory SQLite.

**Tech Stack:** Next.js 15 (App Router, TypeScript strict), Tailwind CSS + shadcn/ui (komponen native, bukan custom), Drizzle ORM + better-sqlite3, Vitest, nanoid, pnpm.

## Global Constraints

- Lokasi project: `/Users/janchunsiong/thread-posting` (sudah berisi `.git` dan `docs/`).
- Bahasa Indonesia untuk UI copy; English untuk code & comments.
- TypeScript strict, no `any`.
- Komponen UI **wajib** dari shadcn/ui native (`pnpm dlx shadcn@latest add ...`) — boleh custom hanya untuk hal yang shadcn tidak punya (drag & drop foto).
- Semua endpoint `/api/agent/*` dilindungi `Authorization: Bearer <AGENT_API_KEY>`; respons `401` jika salah.
- Laporan posting dengan task yang tidak berstatus `assigned` → `409`.
- 1 `post_url` target hanya boleh punya 1 task (unique constraint `tasks.hunt_id`).
- Daily cap per akun: akun yang usage hari ini ≥ `daily_limit` tidak boleh diberi task.
- Task `assigned` lebih dari 1 jam tanpa laporan otomatis kembali `pending` (stale recovery).
- Foto upload: hanya `image/jpeg`, `image/png`, `image/webp`; maks 10MB per file.
- Folder `photos/` dan `data/` tidak boleh di-commit (`.gitignore`).
- Commit message conventional (`feat:`, `fix:`, `test:`, `chore:`, `docs:`).

---

### Task 1: Scaffolding Project

**Files:**
- Create: seluruh scaffold Next.js di `/Users/janchunsiong/thread-posting`
- Modify: `.gitignore`, `package.json`

**Interfaces:**
- Produces: project Next.js yang bisa `pnpm dev`, shadcn/ui terpasang (`@/components/ui/*`, `cn()` di `@/lib/utils`), Vitest bisa dijalankan, Drizzle tooling tersedia.

- [ ] **Step 1: Scaffold Next.js**

```bash
cd /Users/janchunsiong/thread-posting
pnpm create next-app@latest . --typescript --tailwind --eslint --app --no-src-dir --import-alias "@/*" --use-pnpm --turbopack --yes
```

Expected: scaffold selesai tanpa error. Folder `docs/` yang sudah ada tidak terganggu. Jika command bertanya apa pun, `--yes` memakai default.

- [ ] **Step 2: Inisialisasi shadcn/ui**

```bash
pnpm dlx shadcn@latest init --yes --base-color neutral
```

Expected: `components.json` dibuat, `src/lib/utils.ts` (atau `lib/utils.ts`) berisi `cn()`, `globals.css` di-update.

- [ ] **Step 3: Tambah komponen shadcn yang dibutuhkan**

```bash
pnpm dlx shadcn@latest add button card table dialog input textarea label badge progress select tabs separator scroll-area sonner
```

Expected: folder `components/ui/` berisi semua komponen di atas. `sonner` dipakai untuk toast notifikasi.

- [ ] **Step 4: Install dependency data & testing**

```bash
pnpm add drizzle-orm better-sqlite3 nanoid
pnpm add -D drizzle-kit @types/better-sqlite3 vitest tsx
```

Expected: semua dependency masuk `package.json` tanpa error peer-dependency.

- [ ] **Step 5: Tambah scripts di `package.json`**

Edit `package.json`, tambahkan di dalam `"scripts"`:

```json
"db:generate": "drizzle-kit generate",
"db:migrate": "drizzle-kit migrate",
"test": "vitest run",
"agent:mock": "tsx scripts/agent-mock.ts"
```

- [ ] **Step 6: Buat `.env.example` dan `.env`**

Create `.env.example`:

```
AGENT_API_KEY=change-me-to-a-random-string
PUBLIC_BASE_URL=http://localhost:3000
```

Lalu copy menjadi `.env`:

```bash
cp .env.example .env
```

Generate nilai `AGENT_API_KEY` acak untuk `.env` (ganti placeholder):

```bash
node -e "const c=require('crypto');const k=c.randomBytes(24).toString('hex');const fs=require('fs');fs.writeFileSync('.env', fs.readFileSync('.env','utf8').replace('change-me-to-a-random-string', k))"
```

- [ ] **Step 7: Update `.gitignore`**

Tambahkan baris berikut di akhir `.gitignore`:

```
/photos
/data
```

(`.env*` sudah di-ignore oleh template Next.js.)

- [ ] **Step 8: Buat `vitest.config.ts`**

Create `vitest.config.ts` di root:

```ts
import { defineConfig } from 'vitest/config'
import path from 'node:path'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
  resolve: {
    alias: { '@': path.resolve(__dirname, '.') },
  },
})
```

- [ ] **Step 9: Verifikasi dev server jalan**

```bash
pnpm dev
```

Expected: app jalan di `http://localhost:3000` (halaman default Next.js). Stop dengan Ctrl+C.

- [ ] **Step 10: Commit**

```bash
git add -A
git commit -m "chore: scaffold Next.js + shadcn/ui + Drizzle + Vitest"
```

---

### Task 2: Database Schema & DB Client

**Files:**
- Create: `src/db/schema.ts`, `src/db/index.ts`, `drizzle.config.ts`, `tests/helpers/test-db.ts`, `tests/schema.test.ts`
- Produces: migration SQL di `drizzle/`

**Interfaces:**
- Produces:
  - `db` (instance drizzle better-sqlite3) dari `@/db`
  - type `Db` dari `@/db`
  - tabel drizzle: `collections`, `photos`, `accounts`, `hunts`, `huntMetrics`, `tasks`, `postings`, `activityLog` dari `@/db/schema`
  - `createTestDb()` dari `tests/helpers/test-db.ts` — mengembalikan in-memory DB yang sudah dimigrasi (dipakai semua test berikutnya)

- [ ] **Step 1: Tulis schema Drizzle**

Create `src/db/schema.ts`:

```ts
import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core'

const nowIso = () => new Date().toISOString()

export const collections = sqliteTable('collections', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  captionTemplate: text('caption_template').notNull(),
  affiliateLink: text('affiliate_link').notNull(),
  status: text('status').notNull().default('active'), // 'active' | 'paused'
  notes: text('notes'),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
  updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
})

export const photos = sqliteTable('photos', {
  id: text('id').primaryKey(),
  collectionId: text('collection_id')
    .notNull()
    .references(() => collections.id, { onDelete: 'cascade' }),
  filename: text('filename').notNull(),
  position: integer('position').notNull(),
})

export const accounts = sqliteTable('accounts', {
  id: text('id').primaryKey(),
  username: text('username').notNull().unique(),
  dailyLimit: integer('daily_limit').notNull().default(50),
  status: text('status').notNull().default('active'), // 'active' | 'paused'
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
})

export const hunts = sqliteTable('hunts', {
  id: text('id').primaryKey(),
  postUrl: text('post_url').notNull().unique(),
  authorUsername: text('author_username').notNull(),
  postText: text('post_text'),
  postedAt: text('posted_at'),
  huntedAt: text('hunted_at').notNull().$defaultFn(nowIso),
  status: text('status').notNull().default('new'), // 'new' | 'used' | 'skipped'
})

export const huntMetrics = sqliteTable('hunt_metrics', {
  id: text('id').primaryKey(),
  huntId: text('hunt_id')
    .notNull()
    .references(() => hunts.id, { onDelete: 'cascade' }),
  likes: integer('likes').notNull().default(0),
  replies: integer('replies').notNull().default(0),
  reposts: integer('reposts').notNull().default(0),
  quotes: integer('quotes').notNull().default(0),
  measuredAt: text('measured_at').notNull().$defaultFn(nowIso),
})

export const tasks = sqliteTable('tasks', {
  id: text('id').primaryKey(),
  type: text('type').notNull().default('post_comment'),
  collectionId: text('collection_id')
    .notNull()
    .references(() => collections.id),
  huntId: text('hunt_id')
    .notNull()
    .unique()
    .references(() => hunts.id),
  accountId: text('account_id').references(() => accounts.id),
  status: text('status').notNull().default('pending'), // 'pending' | 'assigned' | 'done' | 'failed'
  failureReason: text('failure_reason'),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
  assignedAt: text('assigned_at'),
  completedAt: text('completed_at'),
})

export const postings = sqliteTable('postings', {
  id: text('id').primaryKey(),
  taskId: text('task_id')
    .notNull()
    .unique()
    .references(() => tasks.id),
  collectionId: text('collection_id')
    .notNull()
    .references(() => collections.id),
  accountId: text('account_id')
    .notNull()
    .references(() => accounts.id),
  targetPostUrl: text('target_post_url').notNull(),
  commentPermalink: text('comment_permalink').notNull(),
  captionUsed: text('caption_used').notNull(),
  postedAt: text('posted_at').notNull(),
})

export const activityLog = sqliteTable('activity_log', {
  id: text('id').primaryKey(),
  event: text('event').notNull(),
  detail: text('detail'), // JSON string
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
})
```

- [ ] **Step 2: Tulis config Drizzle Kit**

Create `drizzle.config.ts` di root:

```ts
import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'sqlite',
  dbCredentials: { url: './data/app.db' },
})
```

- [ ] **Step 3: Generate migration**

```bash
pnpm db:generate
```

Expected: folder `drizzle/` berisi file `0000_*.sql` dan `meta/`.

- [ ] **Step 4: Tulis DB client**

Create `src/db/index.ts`:

```ts
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import fs from 'node:fs'
import path from 'node:path'
import * as schema from './schema'

const DATA_DIR = path.join(process.cwd(), 'data')
fs.mkdirSync(DATA_DIR, { recursive: true })

const sqlite = new Database(path.join(DATA_DIR, 'app.db'))
sqlite.pragma('journal_mode = WAL')
sqlite.pragma('foreign_keys = ON')

export const db = drizzle(sqlite, { schema })
export type Db = typeof db
```

- [ ] **Step 5: Jalankan migration ke DB lokal**

```bash
pnpm db:migrate
```

Expected: `data/app.db` dibuat, output "migrations applied".

- [ ] **Step 6: Tulis test helper (in-memory DB)**

Create `tests/helpers/test-db.ts`:

```ts
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import * as schema from '@/db/schema'

export function createTestDb() {
  const sqlite = new Database(':memory:')
  sqlite.pragma('foreign_keys = ON')
  const db = drizzle(sqlite, { schema })
  migrate(db, { migrationsFolder: './drizzle' })
  return db
}
```

- [ ] **Step 7: Tulis test pertama — schema & helper jalan**

Create `tests/schema.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { collections, photos } from '@/db/schema'

describe('database schema', () => {
  it('insert & select collection with photos', async () => {
    const db = createTestDb()
    const colId = nanoid()
    await db.insert(collections).values({
      id: colId,
      name: 'Yellow Butter Outfit',
      captionTemplate: 'Cute yellow outfit! Get it here: {link}',
      affiliateLink: 'https://shopee.ee/abc',
    })
    await db.insert(photos).values({ id: nanoid(), collectionId: colId, filename: 'a.jpg', position: 0 })

    const rows = await db.select().from(collections)
    expect(rows).toHaveLength(1)
    expect(rows[0].status).toBe('active') // default applied

    const photoRows = await db.select().from(photos)
    expect(photoRows).toHaveLength(1)
  })
})
```

- [ ] **Step 8: Jalankan test**

Run: `pnpm test`
Expected: 1 test PASS.

- [ ] **Step 9: Commit**

```bash
git add -A
git commit -m "feat: add Drizzle schema, db client, migrations, and test helper"
```

---

### Task 3: Pure Logic — Task Assignment Helpers

**Files:**
- Create: `src/lib/task-assignment.ts`, `tests/task-assignment.test.ts`

**Interfaces:**
- Produces:
  - `STALE_ASSIGNED_MS: number` (1 jam dalam ms)
  - `interface AccountUsage { id: string; dailyLimit: number; usedToday: number }`
  - `pickAccount(accounts: AccountUsage[]): string | null` — pilih akun dengan sisa kapasitas terbesar; `null` jika semua penuh
  - `isStaleAssigned(assignedAt: string | null, now?: Date): boolean`

- [ ] **Step 1: Tulis failing tests**

Create `tests/task-assignment.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import {
  AccountUsage,
  STALE_ASSIGNED_MS,
  isStaleAssigned,
  pickAccount,
} from '@/lib/task-assignment'

describe('pickAccount', () => {
  const acc = (id: string, dailyLimit: number, usedToday: number): AccountUsage => ({
    id,
    dailyLimit,
    usedToday,
  })

  it('picks the account with the most remaining capacity', () => {
    const result = pickAccount([acc('a', 50, 49), acc('b', 50, 10)])
    expect(result).toBe('b')
  })

  it('skips accounts that reached their daily limit', () => {
    const result = pickAccount([acc('a', 50, 50), acc('b', 50, 50), acc('c', 30, 29)])
    expect(result).toBe('c')
  })

  it('returns null when every account is at capacity', () => {
    expect(pickAccount([acc('a', 50, 50), acc('b', 10, 12)])).toBeNull()
  })

  it('returns null for empty list', () => {
    expect(pickAccount([])).toBeNull()
  })
})

describe('isStaleAssigned', () => {
  it('returns true when assigned longer than 1 hour ago', () => {
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString()
    expect(isStaleAssigned(twoHoursAgo)).toBe(true)
  })

  it('returns false for a recent assignment', () => {
    const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString()
    expect(isStaleAssigned(fiveMinAgo)).toBe(false)
  })

  it('returns false when assignedAt is null', () => {
    expect(isStaleAssigned(null)).toBe(false)
  })

  it('respects the injected now', () => {
    const assignedAt = '2026-08-13T00:00:00.000Z'
    const now = new Date(Date.parse(assignedAt) + STALE_ASSIGNED_MS + 1)
    expect(isStaleAssigned(assignedAt, now)).toBe(true)
  })
})
```

- [ ] **Step 2: Jalankan test — pastikan gagal**

Run: `pnpm test tests/task-assignment.test.ts`
Expected: FAIL — module `@/lib/task-assignment` tidak ditemukan.

- [ ] **Step 3: Implementasi**

Create `src/lib/task-assignment.ts`:

```ts
export const STALE_ASSIGNED_MS = 60 * 60 * 1000 // 1 hour

export interface AccountUsage {
  id: string
  dailyLimit: number
  usedToday: number
}

/**
 * Pick the active account with the most remaining daily capacity.
 * Returns null when every account reached its daily limit.
 */
export function pickAccount(accounts: AccountUsage[]): string | null {
  let best: AccountUsage | null = null
  let bestRemaining = 0
  for (const account of accounts) {
    const remaining = account.dailyLimit - account.usedToday
    if (remaining <= 0) continue
    if (best === null || remaining > bestRemaining) {
      best = account
      bestRemaining = remaining
    }
  }
  return best ? best.id : null
}

/**
 * A task stuck in 'assigned' for more than STALE_ASSIGNED_MS
 * (e.g. agent crashed after fetching) must go back to pending.
 */
export function isStaleAssigned(assignedAt: string | null, now: Date = new Date()): boolean {
  if (!assignedAt) return false
  return now.getTime() - new Date(assignedAt).getTime() > STALE_ASSIGNED_MS
}
```

- [ ] **Step 4: Jalankan test — pastikan lulus**

Run: `pnpm test tests/task-assignment.test.ts`
Expected: semua PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/task-assignment.ts tests/task-assignment.test.ts
git commit -m "feat: add task assignment helpers (daily cap + stale detection)"
```

---

### Task 4: Task Generation (Round-Robin Collections)

**Files:**
- Create: `src/lib/task-generation.ts`, `tests/task-generation.test.ts`

**Interfaces:**
- Consumes: `createTestDb()` dari Task 2; schema dari Task 2.
- Produces: `generateTasks(db: Db): Promise<number>` — membuat task `post_comment` untuk setiap hunt berstatus `new` yang belum punya task; koleksi dipilih round-robin dari koleksi `active`; return jumlah task yang dibuat. Idempotent (dipanggil dua kali → tidak duplikat).

- [ ] **Step 1: Tulis failing tests**

Create `tests/task-generation.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { collections, hunts, tasks } from '@/db/schema'
import { generateTasks } from '@/lib/task-generation'

async function seedCollection(db: ReturnType<typeof createTestDb>, name: string, status = 'active') {
  const id = nanoid()
  await db.insert(collections).values({
    id,
    name,
    captionTemplate: 'Buy here: {link}',
    affiliateLink: 'https://example.com/aff',
    status,
  })
  return id
}

async function seedHunt(db: ReturnType<typeof createTestDb>, postUrl: string, status = 'new') {
  const id = nanoid()
  await db.insert(hunts).values({ id, postUrl, authorUsername: 'someone', status })
  return id
}

describe('generateTasks', () => {
  it('creates one task per new hunt without a task', async () => {
    const db = createTestDb()
    const colId = await seedCollection(db, 'Outfit A')
    await seedHunt(db, 'https://threads.net/@a/post/1')
    await seedHunt(db, 'https://threads.net/@b/post/2')

    const created = await generateTasks(db)
    expect(created).toBe(2)

    const all = await db.select().from(tasks)
    expect(all).toHaveLength(2)
    expect(all.every((t) => t.collectionId === colId)).toBe(true)
    expect(all.every((t) => t.status === 'pending')).toBe(true)
  })

  it('is idempotent — running twice does not duplicate', async () => {
    const db = createTestDb()
    await seedCollection(db, 'Outfit A')
    await seedHunt(db, 'https://threads.net/@a/post/1')

    await generateTasks(db)
    const created = await generateTasks(db)
    expect(created).toBe(0)
    expect(await db.select().from(tasks)).toHaveLength(1)
  })

  it('round-robins collections across hunts', async () => {
    const db = createTestDb()
    const colA = await seedCollection(db, 'Outfit A')
    const colB = await seedCollection(db, 'Outfit B')
    await seedHunt(db, 'https://threads.net/@a/post/1')
    await seedHunt(db, 'https://threads.net/@b/post/2')

    await generateTasks(db)
    const all = await db.select().from(tasks)
    const collectionIds = all.map((t) => t.collectionId).sort()
    expect(collectionIds).toEqual([colA, colB].sort())
  })

  it('skips paused collections', async () => {
    const db = createTestDb()
    const activeId = await seedCollection(db, 'Active', 'active')
    await seedCollection(db, 'Paused', 'paused')
    await seedHunt(db, 'https://threads.net/@a/post/1')

    await generateTasks(db)
    const all = await db.select().from(tasks)
    expect(all).toHaveLength(1)
    expect(all[0].collectionId).toBe(activeId)
  })

  it('creates nothing when there is no active collection', async () => {
    const db = createTestDb()
    await seedHunt(db, 'https://threads.net/@a/post/1')
    expect(await generateTasks(db)).toBe(0)
    expect(await db.select().from(tasks)).toHaveLength(0)
  })

  it('ignores hunts that are used or skipped', async () => {
    const db = createTestDb()
    await seedCollection(db, 'Outfit A')
    await seedHunt(db, 'https://threads.net/@a/post/1', 'used')
    await seedHunt(db, 'https://threads.net/@b/post/2', 'skipped')
    expect(await generateTasks(db)).toBe(0)
  })
})
```

- [ ] **Step 2: Jalankan test — pastikan gagal**

Run: `pnpm test tests/task-generation.test.ts`
Expected: FAIL — module `@/lib/task-generation` tidak ditemukan.

- [ ] **Step 3: Implementasi**

Create `src/lib/task-generation.ts`:

```ts
import { and, asc, eq, isNull, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { Db } from '@/db'
import { collections, hunts, tasks } from '@/db/schema'

/**
 * Create a post_comment task for every hunt that is still 'new'
 * and does not have a task yet. Collections are picked round-robin
 * (ordered by createdAt) so traffic is spread across products.
 * Returns the number of tasks created. Idempotent.
 */
export async function generateTasks(db: Db): Promise<number> {
  const activeCollections = await db
    .select()
    .from(collections)
    .where(eq(collections.status, 'active'))
    .orderBy(asc(collections.createdAt))
  if (activeCollections.length === 0) return 0

  const untargeted = await db
    .select({ hunt: hunts })
    .from(hunts)
    .leftJoin(tasks, eq(hunts.id, tasks.huntId))
    .where(and(eq(hunts.status, 'new'), isNull(tasks.id)))
    .orderBy(asc(hunts.huntedAt))
  if (untargeted.length === 0) return 0

  const totalRow = await db
    .select({ count: sql<number>`count(*)` })
    .from(tasks)
    .get()
  let cursor = Number(totalRow?.count ?? 0)

  let created = 0
  for (const { hunt } of untargeted) {
    const collection = activeCollections[cursor % activeCollections.length]
    cursor += 1
    await db.insert(tasks).values({
      id: nanoid(),
      collectionId: collection.id,
      huntId: hunt.id,
    })
    created += 1
  }
  return created
}
```

- [ ] **Step 4: Jalankan test — pastikan lulus**

Run: `pnpm test tests/task-generation.test.ts`
Expected: semua PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/task-generation.ts tests/task-generation.test.ts
git commit -m "feat: add round-robin task generation for new hunts"
```

### Task 5: Auth API Agent + Activity Logging

**Files:**
- Create: `src/lib/api-auth.ts`, `src/lib/activity-log.ts`, `tests/api-auth.test.ts`, `tests/activity-log.test.ts`

**Interfaces:**
- Produces:
  - `verifyAgentAuth(request: Request): boolean` — cek header `Authorization: Bearer <AGENT_API_KEY>`
  - `logActivity(db: Db, event: string, detail?: unknown): Promise<void>` — insert baris `activity_log`

- [ ] **Step 1: Tulis failing tests**

Create `tests/api-auth.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { verifyAgentAuth } from '@/lib/api-auth'

process.env.AGENT_API_KEY = 'test-secret-key'

const makeRequest = (authHeader?: string) =>
  new Request('http://localhost/api/agent/tasks', {
    headers: authHeader ? { authorization: authHeader } : {},
  })

describe('verifyAgentAuth', () => {
  it('accepts a valid bearer token', () => {
    expect(verifyAgentAuth(makeRequest('Bearer test-secret-key'))).toBe(true)
  })

  it('rejects a wrong token', () => {
    expect(verifyAgentAuth(makeRequest('Bearer wrong'))).toBe(false)
  })

  it('rejects missing header', () => {
    expect(verifyAgentAuth(makeRequest())).toBe(false)
  })

  it('rejects non-bearer scheme', () => {
    expect(verifyAgentAuth(makeRequest('Basic test-secret-key'))).toBe(false)
  })
})
```

Create `tests/activity-log.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { activityLog } from '@/db/schema'
import { logActivity } from '@/lib/activity-log'

describe('logActivity', () => {
  it('inserts event with JSON detail', async () => {
    const db = createTestDb()
    await logActivity(db, 'heartbeat', { ok: true })
    const rows = await db.select().from(activityLog)
    expect(rows).toHaveLength(1)
    expect(rows[0].event).toBe('heartbeat')
    expect(JSON.parse(rows[0].detail ?? '{}')).toEqual({ ok: true })
  })

  it('allows empty detail', async () => {
    const db = createTestDb()
    await logActivity(db, 'heartbeat')
    const rows = await db.select().from(activityLog)
    expect(rows[0].detail).toBeNull()
  })
})
```

- [ ] **Step 2: Jalankan test — pastikan gagal**

Run: `pnpm test tests/api-auth.test.ts tests/activity-log.test.ts`
Expected: FAIL — module tidak ditemukan.

- [ ] **Step 3: Implementasi**

Create `src/lib/api-auth.ts`:

```ts
import { timingSafeEqual } from 'node:crypto'

/**
 * Verify the agent API key from the Authorization: Bearer header.
 * Constant-time comparison to avoid timing attacks.
 */
export function verifyAgentAuth(request: Request): boolean {
  const expected = process.env.AGENT_API_KEY
  if (!expected) return false
  const header = request.headers.get('authorization') ?? ''
  if (!header.startsWith('Bearer ')) return false
  const token = header.slice('Bearer '.length)
  const a = Buffer.from(token)
  const b = Buffer.from(expected)
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}
```

Create `src/lib/activity-log.ts`:

```ts
import { nanoid } from 'nanoid'
import type { Db } from '@/db'
import { activityLog } from '@/db/schema'

/** Append an event to the activity log (agent communication trace). */
export async function logActivity(db: Db, event: string, detail?: unknown): Promise<void> {
  await db.insert(activityLog).values({
    id: nanoid(),
    event,
    detail: detail === undefined ? null : JSON.stringify(detail),
  })
}
```

- [ ] **Step 4: Jalankan test — pastikan lulus**

Run: `pnpm test tests/api-auth.test.ts tests/activity-log.test.ts`
Expected: semua PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/api-auth.ts src/lib/activity-log.ts tests/api-auth.test.ts tests/activity-log.test.ts
git commit -m "feat: add agent API key auth and activity logging"
```

---

### Task 6: Endpoint `GET /api/agent/tasks` (Stale Recovery + Assignment + Daily Cap)

**Files:**
- Create: `src/lib/api-tasks.ts`, `tests/api-tasks.test.ts`, `src/app/api/agent/tasks/route.ts`

**Interfaces:**
- Consumes: `pickAccount`, `isStaleAssigned`, `AccountUsage` (Task 3); `logActivity` (Task 5); schema (Task 2).
- Produces:
  - `interface AgentTaskPayload { taskId: string; postUrl: string; authorUsername: string; photoUrls: string[]; captionTemplate: string; affiliateLink: string; accountUsername: string }`
  - `fetchAndAssignTasks(db: Db, limit: number, baseUrl: string): Promise<AgentTaskPayload[]>`
  - `claimTask(db: Db, taskId: string): Promise<boolean>`
  - `failTask(db: Db, taskId: string, reason: string): Promise<boolean>`

- [ ] **Step 1: Tulis failing tests**

Create `tests/api-tasks.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { accounts, collections, hunts, photos, postings, tasks } from '@/db/schema'
import { fetchAndAssignTasks } from '@/lib/api-tasks'

type TestDb = ReturnType<typeof createTestDb>

async function seedBase(db: TestDb) {
  const collectionId = nanoid()
  await db.insert(collections).values({
    id: collectionId,
    name: 'Outfit A',
    captionTemplate: 'Nice! {link}',
    affiliateLink: 'https://example.com/aff',
  })
  await db.insert(photos).values([
    { id: nanoid(), collectionId, filename: 'b.jpg', position: 1 },
    { id: nanoid(), collectionId, filename: 'a.jpg', position: 0 },
  ])
  const accountId = nanoid()
  await db.insert(accounts).values({ id: accountId, username: 'agent.one', dailyLimit: 2 })
  const huntId = nanoid()
  await db.insert(hunts).values({ id: huntId, postUrl: 'https://threads.net/@x/post/1', authorUsername: 'x' })
  const taskId = nanoid()
  await db.insert(tasks).values({ id: taskId, collectionId, huntId })
  return { collectionId, accountId, huntId, taskId }
}

describe('fetchAndAssignTasks', () => {
  it('assigns a pending task and returns full payload with photos in position order', async () => {
    const db = createTestDb()
    const { accountId, taskId } = await seedBase(db)

    const result = await fetchAndAssignTasks(db, 5, 'http://localhost:3000')
    expect(result).toHaveLength(1)
    expect(result[0].taskId).toBe(taskId)
    expect(result[0].postUrl).toBe('https://threads.net/@x/post/1')
    expect(result[0].photoUrls).toEqual([
      'http://localhost:3000/photos/a.jpg',
      'http://localhost:3000/photos/b.jpg',
    ])
    expect(result[0].accountUsername).toBe('agent.one')

    const task = await db.select().from(tasks).where(eq(tasks.id, taskId)).get()
    expect(task?.status).toBe('assigned')
    expect(task?.accountId).toBe(accountId)
  })

  it('does not exceed the daily limit of an account', async () => {
    const db = createTestDb()
    const { collectionId, accountId } = await seedBase(db)

    // 2 postings today already fill the limit (dailyLimit = 2).
    // Each posting needs its own done-task (postings.task_id is UNIQUE).
    const postedNow = new Date().toISOString()
    const fillerHunts = [nanoid(), nanoid()]
    await db.insert(hunts).values([
      { id: fillerHunts[0], postUrl: 'https://threads.net/@x/post/f1', authorUsername: 'x' },
      { id: fillerHunts[1], postUrl: 'https://threads.net/@x/post/f2', authorUsername: 'x' },
    ])
    const fillerTasks = [nanoid(), nanoid()]
    await db.insert(tasks).values([
      { id: fillerTasks[0], collectionId, huntId: fillerHunts[0], status: 'done' },
      { id: fillerTasks[1], collectionId, huntId: fillerHunts[1], status: 'done' },
    ])
    await db.insert(postings).values([
      { id: nanoid(), taskId: fillerTasks[0], collectionId, accountId, targetPostUrl: 'u1', commentPermalink: 'c1', captionUsed: 'x', postedAt: postedNow },
      { id: nanoid(), taskId: fillerTasks[1], collectionId, accountId, targetPostUrl: 'u2', commentPermalink: 'c2', captionUsed: 'x', postedAt: postedNow },
    ])

    const result = await fetchAndAssignTasks(db, 5, 'http://localhost:3000')
    expect(result).toHaveLength(0)
  })

  it('skips paused accounts', async () => {
    const db = createTestDb()
    await seedBase(db)
    await db.update(accounts).set({ status: 'paused' })

    const result = await fetchAndAssignTasks(db, 5, 'http://localhost:3000')
    expect(result).toHaveLength(0)
  })

  it('recovers stale assigned tasks (>1h) back to the pool', async () => {
    const db = createTestDb()
    const { taskId } = await seedBase(db)
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString()
    await db.update(tasks).set({ status: 'assigned', assignedAt: twoHoursAgo, accountId: null })

    const result = await fetchAndAssignTasks(db, 5, 'http://localhost:3000')
    expect(result).toHaveLength(1)
    expect(result[0].taskId).toBe(taskId)
  })

  it('respects the limit parameter', async () => {
    const db = createTestDb()
    const { collectionId, accountId } = await seedBase(db)
    await db.update(accounts).set({ dailyLimit: 100 })
    for (let i = 0; i < 4; i++) {
      const huntId = nanoid()
      await db.insert(hunts).values({ id: huntId, postUrl: `https://threads.net/@x/post/extra-${i}`, authorUsername: 'x' })
      await db.insert(tasks).values({ id: nanoid(), collectionId, huntId })
    }

    const result = await fetchAndAssignTasks(db, 2, 'http://localhost:3000')
    expect(result).toHaveLength(2)
  })
})
```

- [ ] **Step 2: Jalankan test — pastikan gagal**

Run: `pnpm test tests/api-tasks.test.ts`
Expected: FAIL — module `@/lib/api-tasks` tidak ditemukan.

- [ ] **Step 3: Implementasi**

Create `src/lib/api-tasks.ts`:

```ts
import { asc, eq, gte, sql } from 'drizzle-orm'
import type { Db } from '@/db'
import { accounts, collections, hunts, photos, postings, tasks } from '@/db/schema'
import { isStaleAssigned, pickAccount, type AccountUsage } from './task-assignment'
import { logActivity } from './activity-log'

export interface AgentTaskPayload {
  taskId: string
  postUrl: string
  authorUsername: string
  photoUrls: string[]
  captionTemplate: string
  affiliateLink: string
  accountUsername: string
}

function startOfTodayIso(now: Date): string {
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  return start.toISOString()
}

/**
 * Fetch pending tasks, recover stale assignments, assign each task to an
 * active account that still has daily capacity, and return agent payloads.
 */
export async function fetchAndAssignTasks(db: Db, limit: number, baseUrl: string): Promise<AgentTaskPayload[]> {
  const now = new Date()

  // 1. Recover stale assigned tasks (agent crashed after fetching)
  const assignedRows = await db.select().from(tasks).where(eq(tasks.status, 'assigned'))
  for (const task of assignedRows) {
    if (isStaleAssigned(task.assignedAt, now)) {
      await db
        .update(tasks)
        .set({ status: 'pending', accountId: null, assignedAt: null })
        .where(eq(tasks.id, task.id))
    }
  }

  // 2. Active accounts only
  const activeAccounts = await db.select().from(accounts).where(eq(accounts.status, 'active'))
  if (activeAccounts.length === 0) return []

  // 3. Usage today per account (counted from successful postings)
  const usageRows = await db
    .select({ accountId: postings.accountId, count: sql<number>`count(*)` })
    .from(postings)
    .where(gte(postings.postedAt, startOfTodayIso(now)))
    .groupBy(postings.accountId)
  const usedToday = new Map<string, number>(usageRows.map((r) => [r.accountId, Number(r.count)]))
  const usage: AccountUsage[] = activeAccounts.map((a) => ({
    id: a.id,
    dailyLimit: a.dailyLimit,
    usedToday: usedToday.get(a.id) ?? 0,
  }))

  // 4. Assign pending tasks oldest-first
  const pending = await db
    .select()
    .from(tasks)
    .where(eq(tasks.status, 'pending'))
    .orderBy(asc(tasks.createdAt))
    .limit(limit)

  const payloads: AgentTaskPayload[] = []
  for (const task of pending) {
    const accountId = pickAccount(usage)
    if (!accountId) break
    const entry = usage.find((u) => u.id === accountId)
    if (entry) entry.usedToday += 1

    await db
      .update(tasks)
      .set({ status: 'assigned', accountId, assignedAt: now.toISOString() })
      .where(eq(tasks.id, task.id))

    payloads.push(await buildPayload(db, task.id, task.huntId, task.collectionId, accountId, baseUrl))
  }

  if (payloads.length > 0) {
    await logActivity(db, 'tasks_fetched', { count: payloads.length })
  }
  return payloads
}

async function buildPayload(
  db: Db,
  taskId: string,
  huntId: string,
  collectionId: string,
  accountId: string,
  baseUrl: string,
): Promise<AgentTaskPayload> {
  const hunt = await db.select().from(hunts).where(eq(hunts.id, huntId)).get()
  const collection = await db.select().from(collections).where(eq(collections.id, collectionId)).get()
  const account = await db.select().from(accounts).where(eq(accounts.id, accountId)).get()
  if (!hunt || !collection || !account) {
    throw new Error(`task ${taskId} references missing hunt/collection/account`)
  }
  const photoRows = await db
    .select()
    .from(photos)
    .where(eq(photos.collectionId, collectionId))
    .orderBy(asc(photos.position))

  return {
    taskId,
    postUrl: hunt.postUrl,
    authorUsername: hunt.authorUsername,
    photoUrls: photoRows.map((p) => `${baseUrl}/photos/${p.filename}`),
    captionTemplate: collection.captionTemplate,
    affiliateLink: collection.affiliateLink,
    accountUsername: account.username,
  }
}

/** Agent confirms it started working on the task. Only valid when assigned. */
export async function claimTask(db: Db, taskId: string): Promise<boolean> {
  const task = await db.select().from(tasks).where(eq(tasks.id, taskId)).get()
  if (!task || task.status !== 'assigned') return false
  await logActivity(db, 'task_claimed', { taskId })
  return true
}

/** Agent reports a failure; the task will not be retried automatically. */
export async function failTask(db: Db, taskId: string, reason: string): Promise<boolean> {
  const task = await db.select().from(tasks).where(eq(tasks.id, taskId)).get()
  if (!task || task.status !== 'assigned') return false
  await db
    .update(tasks)
    .set({ status: 'failed', failureReason: reason, completedAt: new Date().toISOString() })
    .where(eq(tasks.id, taskId))
  await logActivity(db, 'post_failed', { taskId, reason })
  return true
}
```

- [ ] **Step 4: Jalankan test — pastikan lulus**

Run: `pnpm test tests/api-tasks.test.ts`
Expected: semua PASS. Jika test daily-limit gagal karena unique constraint, terapkan seed perbaikan dari catatan Step 1.

- [ ] **Step 5: Tulis route handler**

Create `src/app/api/agent/tasks/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { db } from '@/db'
import { verifyAgentAuth } from '@/lib/api-auth'
import { fetchAndAssignTasks } from '@/lib/api-tasks'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  if (!verifyAgentAuth(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const url = new URL(request.url)
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 5) || 5, 1), 20)
  const baseUrl = process.env.PUBLIC_BASE_URL ?? 'http://localhost:3000'
  const tasks = await fetchAndAssignTasks(db, limit, baseUrl)
  return NextResponse.json({ tasks })
}
```

- [ ] **Step 6: Verifikasi manual endpoint**

```bash
pnpm dev
```

Di terminal lain:

```bash
curl -s http://localhost:3000/api/agent/tasks
# Expected: {"error":"unauthorized"} (status 401)

curl -s -H "Authorization: Bearer $(grep AGENT_API_KEY .env | cut -d= -f2)" http://localhost:3000/api/agent/tasks
# Expected: {"tasks":[]} (DB masih kosong)
```

Stop dev server (Ctrl+C).

- [ ] **Step 7: Commit**

```bash
git add src/lib/api-tasks.ts tests/api-tasks.test.ts src/app/api/agent/tasks/route.ts
git commit -m "feat: add GET /api/agent/tasks with daily cap and stale recovery"
```

---

### Task 7: Endpoint `claim` dan `failed`

**Files:**
- Create: `src/app/api/agent/tasks/[id]/claim/route.ts`, `src/app/api/agent/tasks/[id]/failed/route.ts`, `tests/api-task-status.test.ts`

**Interfaces:**
- Consumes: `claimTask`, `failTask` (Task 6), `verifyAgentAuth` (Task 5).

- [ ] **Step 1: Tulis failing tests (level lib)**

Create `tests/api-task-status.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { collections, hunts, tasks } from '@/db/schema'
import { claimTask, failTask } from '@/lib/api-tasks'

async function seedTask(db: ReturnType<typeof createTestDb>, status: string) {
  const collectionId = nanoid()
  await db.insert(collections).values({
    id: collectionId,
    name: 'C',
    captionTemplate: 't',
    affiliateLink: 'https://example.com',
  })
  const huntId = nanoid()
  await db.insert(hunts).values({ id: huntId, postUrl: `https://threads.net/@x/${nanoid()}`, authorUsername: 'x' })
  const taskId = nanoid()
  await db.insert(tasks).values({ id: taskId, collectionId, huntId, status })
  return taskId
}

describe('claimTask', () => {
  it('accepts an assigned task', async () => {
    const db = createTestDb()
    const taskId = await seedTask(db, 'assigned')
    expect(await claimTask(db, taskId)).toBe(true)
  })

  it('rejects a pending task', async () => {
    const db = createTestDb()
    const taskId = await seedTask(db, 'pending')
    expect(await claimTask(db, taskId)).toBe(false)
  })

  it('rejects an unknown task', async () => {
    const db = createTestDb()
    expect(await claimTask(db, 'nope')).toBe(false)
  })
})

describe('failTask', () => {
  it('marks an assigned task as failed with reason', async () => {
    const db = createTestDb()
    const taskId = await seedTask(db, 'assigned')
    expect(await failTask(db, taskId, 'post sudah dihapus')).toBe(true)
    const task = await db.select().from(tasks).where(eq(tasks.id, taskId)).get()
    expect(task?.status).toBe('failed')
    expect(task?.failureReason).toBe('post sudah dihapus')
  })

  it('rejects a task that is not assigned', async () => {
    const db = createTestDb()
    const taskId = await seedTask(db, 'done')
    expect(await failTask(db, taskId, 'x')).toBe(false)
  })
})
```

- [ ] **Step 2: Jalankan test — pastikan lulus**

Run: `pnpm test tests/api-task-status.test.ts`
Expected: semua PASS (lib `claimTask`/`failTask` sudah ada dari Task 6).

- [ ] **Step 3: Tulis route handlers**

Create `src/app/api/agent/tasks/[id]/claim/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { db } from '@/db'
import { verifyAgentAuth } from '@/lib/api-auth'
import { claimTask } from '@/lib/api-tasks'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!verifyAgentAuth(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const { id } = await params
  const ok = await claimTask(db, id)
  if (!ok) return NextResponse.json({ error: 'task not in assigned state' }, { status: 409 })
  return NextResponse.json({ ok: true })
}
```

Create `src/app/api/agent/tasks/[id]/failed/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { db } from '@/db'
import { verifyAgentAuth } from '@/lib/api-auth'
import { failTask } from '@/lib/api-tasks'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!verifyAgentAuth(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const { id } = await params
  const body = (await request.json().catch(() => null)) as { reason?: string } | null
  const reason = body?.reason ?? 'unknown error'
  const ok = await failTask(db, id, reason)
  if (!ok) return NextResponse.json({ error: 'task not in assigned state' }, { status: 409 })
  return NextResponse.json({ ok: true })
}
```

- [ ] **Step 4: Commit**

```bash
git add src/app/api/agent/tasks/\[id\]/claim/route.ts src/app/api/agent/tasks/\[id\]/failed/route.ts tests/api-task-status.test.ts
git commit -m "feat: add claim and failed endpoints for agent tasks"
```

---

### Task 8: Endpoint `POST /api/agent/postings`

**Files:**
- Create: `src/lib/api-postings.ts`, `tests/api-postings.test.ts`, `src/app/api/agent/postings/route.ts`

**Interfaces:**
- Consumes: `logActivity` (Task 5), schema (Task 2).
- Produces:
  - `interface PostingReport { taskId: string; commentPermalink: string; captionUsed: string; postedAt: string }`
  - `reportPosting(db: Db, report: PostingReport): Promise<boolean>` — valid hanya jika task `assigned`; efek: insert `postings`, task → `done`, hunt → `used`

- [ ] **Step 1: Tulis failing tests**

Create `tests/api-postings.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { accounts, collections, hunts, postings, tasks } from '@/db/schema'
import { reportPosting } from '@/lib/api-postings'

async function seedAssignedTask(db: ReturnType<typeof createTestDb>) {
  const collectionId = nanoid()
  await db.insert(collections).values({
    id: collectionId,
    name: 'Outfit A',
    captionTemplate: 'Nice! {link}',
    affiliateLink: 'https://example.com/aff',
  })
  const accountId = nanoid()
  await db.insert(accounts).values({ id: accountId, username: 'agent.one' })
  const huntId = nanoid()
  await db.insert(hunts).values({ id: huntId, postUrl: 'https://threads.net/@x/post/1', authorUsername: 'x' })
  const taskId = nanoid()
  await db.insert(tasks).values({ id: taskId, collectionId, huntId, status: 'assigned', accountId })
  return { collectionId, accountId, huntId, taskId }
}

describe('reportPosting', () => {
  it('records a posting, completes the task, and marks the hunt used', async () => {
    const db = createTestDb()
    const { taskId, collectionId, accountId, huntId } = await seedAssignedTask(db)

    const ok = await reportPosting(db, {
      taskId,
      commentPermalink: 'https://threads.net/@agent.one/post/abc',
      captionUsed: 'Nice! https://example.com/aff',
      postedAt: '2026-08-13T07:00:00.000Z',
    })
    expect(ok).toBe(true)

    const rows = await db.select().from(postings)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      taskId,
      collectionId,
      accountId,
      targetPostUrl: 'https://threads.net/@x/post/1',
      commentPermalink: 'https://threads.net/@agent.one/post/abc',
      captionUsed: 'Nice! https://example.com/aff',
      postedAt: '2026-08-13T07:00:00.000Z',
    })

    const task = await db.select().from(tasks).where(eq(tasks.id, taskId)).get()
    expect(task?.status).toBe('done')

    const hunt = await db.select().from(hunts).where(eq(hunts.id, huntId)).get()
    expect(hunt?.status).toBe('used')
  })

  it('rejects when the task is not assigned', async () => {
    const db = createTestDb()
    const { taskId } = await seedAssignedTask(db)
    await db.update(tasks).set({ status: 'done' }).where(eq(tasks.id, taskId))

    const ok = await reportPosting(db, {
      taskId,
      commentPermalink: 'https://threads.net/@agent.one/post/abc',
      captionUsed: 'x',
      postedAt: '2026-08-13T07:00:00.000Z',
    })
    expect(ok).toBe(false)
    expect(await db.select().from(postings)).toHaveLength(0)
  })

  it('rejects unknown task', async () => {
    const db = createTestDb()
    const ok = await reportPosting(db, {
      taskId: 'nope',
      commentPermalink: 'x',
      captionUsed: 'x',
      postedAt: '2026-08-13T07:00:00.000Z',
    })
    expect(ok).toBe(false)
  })
})
```

- [ ] **Step 2: Jalankan test — pastikan gagal**

Run: `pnpm test tests/api-postings.test.ts`
Expected: FAIL — module `@/lib/api-postings` tidak ditemukan.

- [ ] **Step 3: Implementasi**

Create `src/lib/api-postings.ts`:

```ts
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { Db } from '@/db'
import { hunts, postings, tasks } from '@/db/schema'
import { logActivity } from './activity-log'

export interface PostingReport {
  taskId: string
  commentPermalink: string
  captionUsed: string
  postedAt: string
}

/**
 * Record a successful comment posted by the agent.
 * Valid only when the task is currently 'assigned' (prevents duplicate reports).
 * Effects: insert postings row, task -> done, hunt -> used.
 */
export async function reportPosting(db: Db, report: PostingReport): Promise<boolean> {
  const task = await db.select().from(tasks).where(eq(tasks.id, report.taskId)).get()
  if (!task || task.status !== 'assigned' || !task.accountId) return false

  const hunt = await db.select().from(hunts).where(eq(hunts.id, task.huntId)).get()
  if (!hunt) return false

  await db.insert(postings).values({
    id: nanoid(),
    taskId: task.id,
    collectionId: task.collectionId,
    accountId: task.accountId,
    targetPostUrl: hunt.postUrl,
    commentPermalink: report.commentPermalink,
    captionUsed: report.captionUsed,
    postedAt: report.postedAt,
  })
  await db
    .update(tasks)
    .set({ status: 'done', completedAt: new Date().toISOString() })
    .where(eq(tasks.id, task.id))
  await db.update(hunts).set({ status: 'used' }).where(eq(hunts.id, hunt.id))
  await logActivity(db, 'post_reported', { taskId: task.id })
  return true
}
```

- [ ] **Step 4: Jalankan test — pastikan lulus**

Run: `pnpm test tests/api-postings.test.ts`
Expected: semua PASS.

- [ ] **Step 5: Tulis route handler**

Create `src/app/api/agent/postings/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { db } from '@/db'
import { verifyAgentAuth } from '@/lib/api-auth'
import { reportPosting } from '@/lib/api-postings'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  if (!verifyAgentAuth(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const body = (await request.json().catch(() => null)) as {
    taskId?: string
    commentPermalink?: string
    captionUsed?: string
    postedAt?: string
  } | null

  if (!body?.taskId || !body.commentPermalink || !body.captionUsed || !body.postedAt) {
    return NextResponse.json({ error: 'taskId, commentPermalink, captionUsed, postedAt are required' }, { status: 400 })
  }

  const ok = await reportPosting(db, {
    taskId: body.taskId,
    commentPermalink: body.commentPermalink,
    captionUsed: body.captionUsed,
    postedAt: body.postedAt,
  })
  if (!ok) return NextResponse.json({ error: 'task not in assigned state' }, { status: 409 })
  return NextResponse.json({ ok: true })
}
```

- [ ] **Step 6: Commit**

```bash
git add src/lib/api-postings.ts tests/api-postings.test.ts src/app/api/agent/postings/route.ts
git commit -m "feat: add POST /api/agent/postings to record successful comments"
```

### Task 9: Endpoint `POST /api/agent/hunts`

**Files:**
- Create: `src/lib/api-hunts.ts`, `tests/api-hunts.test.ts`, `src/app/api/agent/hunts/route.ts`

**Interfaces:**
- Consumes: `logActivity` (Task 5), `generateTasks` (Task 4), schema (Task 2).
- Produces:
  - `interface HuntReport { postUrl: string; authorUsername: string; postText?: string; postedAt?: string; metrics?: { likes?: number; replies?: number; reposts?: number; quotes?: number } }`
  - `reportHunt(db: Db, report: HuntReport): Promise<{ created: boolean; alreadyUsed: boolean }>`

- [ ] **Step 1: Tulis failing tests**

Create `tests/api-hunts.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { collections, huntMetrics, hunts, tasks } from '@/db/schema'
import { reportHunt } from '@/lib/api-hunts'

const baseReport = () => ({
  postUrl: 'https://threads.net/@viral/post/1',
  authorUsername: 'viral',
  postText: 'ootd check!',
  metrics: { likes: 1200, replies: 340, reposts: 89, quotes: 12 },
})

describe('reportHunt', () => {
  it('creates a hunt with metrics', async () => {
    const db = createTestDb()
    const result = await reportHunt(db, baseReport())
    expect(result).toEqual({ created: true, alreadyUsed: false })

    const huntRows = await db.select().from(hunts)
    expect(huntRows).toHaveLength(1)
    const metricRows = await db.select().from(huntMetrics)
    expect(metricRows).toHaveLength(1)
    expect(metricRows[0].likes).toBe(1200)
  })

  it('dedupes by postUrl and adds new metrics on re-report', async () => {
    const db = createTestDb()
    await reportHunt(db, baseReport())
    const second = await reportHunt(db, { ...baseReport(), metrics: { likes: 2000, replies: 500, reposts: 100, quotes: 20 } })
    expect(second.created).toBe(false)

    expect(await db.select().from(hunts)).toHaveLength(1)
    expect(await db.select().from(huntMetrics)).toHaveLength(2)
  })

  it('reports alreadyUsed when the hunt was already targeted', async () => {
    const db = createTestDb()
    await reportHunt(db, baseReport())
    const hunt = await db.select().from(hunts).get()
    await db.update(hunts).set({ status: 'used' }).where(eq(hunts.id, hunt!.id))

    const result = await reportHunt(db, baseReport())
    expect(result.alreadyUsed).toBe(true)
  })

  it('auto-generates a pending task when an active collection exists', async () => {
    const db = createTestDb()
    const collectionId = nanoid()
    await db.insert(collections).values({
      id: collectionId,
      name: 'Outfit A',
      captionTemplate: 't {link}',
      affiliateLink: 'https://example.com',
    })

    await reportHunt(db, baseReport())
    const taskRows = await db.select().from(tasks)
    expect(taskRows).toHaveLength(1)
    expect(taskRows[0].collectionId).toBe(collectionId)
    expect(taskRows[0].status).toBe('pending')
  })

  it('accepts a report without metrics', async () => {
    const db = createTestDb()
    const result = await reportHunt(db, { postUrl: 'https://threads.net/@v/post/9', authorUsername: 'v' })
    expect(result.created).toBe(true)
    expect(await db.select().from(huntMetrics)).toHaveLength(0)
  })
})
```

- [ ] **Step 2: Jalankan test — pastikan gagal**

Run: `pnpm test tests/api-hunts.test.ts`
Expected: FAIL — module `@/lib/api-hunts` tidak ditemukan.

- [ ] **Step 3: Implementasi**

Create `src/lib/api-hunts.ts`:

```ts
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { Db } from '@/db'
import { huntMetrics, hunts } from '@/db/schema'
import { logActivity } from './activity-log'
import { generateTasks } from './task-generation'

export interface HuntReport {
  postUrl: string
  authorUsername: string
  postText?: string
  postedAt?: string
  metrics?: { likes?: number; replies?: number; reposts?: number; quotes?: number }
}

export interface HuntReportResult {
  created: boolean
  alreadyUsed: boolean
}

/**
 * Upsert a hunted post by postUrl and append a metrics snapshot.
 * New hunts immediately become pending tasks (round-robin over active collections).
 */
export async function reportHunt(db: Db, report: HuntReport): Promise<HuntReportResult> {
  const existing = await db.select().from(hunts).where(eq(hunts.postUrl, report.postUrl)).get()

  let hunt = existing
  let created = false
  if (!hunt) {
    const id = nanoid()
    await db.insert(hunts).values({
      id,
      postUrl: report.postUrl,
      authorUsername: report.authorUsername,
      postText: report.postText ?? null,
      postedAt: report.postedAt ?? null,
    })
    hunt = await db.select().from(hunts).where(eq(hunts.id, id)).get()
    created = true
  }
  if (!hunt) throw new Error('hunt insert failed')

  if (report.metrics) {
    await db.insert(huntMetrics).values({
      id: nanoid(),
      huntId: hunt.id,
      likes: report.metrics.likes ?? 0,
      replies: report.metrics.replies ?? 0,
      reposts: report.metrics.reposts ?? 0,
      quotes: report.metrics.quotes ?? 0,
    })
  }

  await logActivity(db, 'hunt_reported', { postUrl: report.postUrl, created })
  await generateTasks(db)
  return { created, alreadyUsed: hunt.status === 'used' }
}
```

- [ ] **Step 4: Jalankan test — pastikan lulus**

Run: `pnpm test tests/api-hunts.test.ts`
Expected: semua PASS.

- [ ] **Step 5: Tulis route handler**

Create `src/app/api/agent/hunts/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { db } from '@/db'
import { verifyAgentAuth } from '@/lib/api-auth'
import { reportHunt } from '@/lib/api-hunts'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  if (!verifyAgentAuth(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const body = (await request.json().catch(() => null)) as {
    postUrl?: string
    authorUsername?: string
    postText?: string
    postedAt?: string
    metrics?: { likes?: number; replies?: number; reposts?: number; quotes?: number }
  } | null

  if (!body?.postUrl || !body.authorUsername) {
    return NextResponse.json({ error: 'postUrl and authorUsername are required' }, { status: 400 })
  }

  const result = await reportHunt(db, {
    postUrl: body.postUrl,
    authorUsername: body.authorUsername,
    postText: body.postText,
    postedAt: body.postedAt,
    metrics: body.metrics,
  })
  return NextResponse.json(result)
}
```

- [ ] **Step 6: Commit**

```bash
git add src/lib/api-hunts.ts tests/api-hunts.test.ts src/app/api/agent/hunts/route.ts
git commit -m "feat: add POST /api/agent/hunts with dedup and auto task generation"
```

---

### Task 10: Endpoint `POST /api/agent/heartbeat` + Agent Online Status

**Files:**
- Create: `src/lib/heartbeat.ts`, `tests/heartbeat.test.ts`, `src/app/api/agent/heartbeat/route.ts`

**Interfaces:**
- Consumes: `logActivity` (Task 5).
- Produces:
  - `AGENT_ONLINE_WINDOW_MS: number` (1 jam)
  - `lastHeartbeatAt(db: Db): Promise<string | null>`
  - `isAgentOnline(lastHeartbeat: string | null, now?: Date): boolean` — dipakai halaman Overview (Task 15)

- [ ] **Step 1: Tulis failing tests**

Create `tests/heartbeat.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { logActivity } from '@/lib/activity-log'
import { AGENT_ONLINE_WINDOW_MS, isAgentOnline, lastHeartbeatAt } from '@/lib/heartbeat'

describe('lastHeartbeatAt', () => {
  it('returns null when no heartbeat was logged', async () => {
    const db = createTestDb()
    expect(await lastHeartbeatAt(db)).toBeNull()
  })

  it('returns the newest heartbeat timestamp', async () => {
    const db = createTestDb()
    await logActivity(db, 'heartbeat')
    await logActivity(db, 'tasks_fetched') // non-heartbeat must be ignored
    const value = await lastHeartbeatAt(db)
    expect(value).toBeTruthy()
    expect(new Date(value!).getTime()).toBeGreaterThan(Date.now() - 60_000)
  })
})

describe('isAgentOnline', () => {
  const now = new Date('2026-08-13T12:00:00.000Z')

  it('is online when heartbeat is within the window', () => {
    const recent = new Date(now.getTime() - 30 * 60 * 1000).toISOString()
    expect(isAgentOnline(recent, now)).toBe(true)
  })

  it('is offline when heartbeat is older than the window', () => {
    const old = new Date(now.getTime() - (AGENT_ONLINE_WINDOW_MS + 1000)).toISOString()
    expect(isAgentOnline(old, now)).toBe(false)
  })

  it('is offline when there is no heartbeat at all', () => {
    expect(isAgentOnline(null, now)).toBe(false)
  })
})
```

- [ ] **Step 2: Jalankan test — pastikan gagal**

Run: `pnpm test tests/heartbeat.test.ts`
Expected: FAIL — module `@/lib/heartbeat` tidak ditemukan.

- [ ] **Step 3: Implementasi**

Create `src/lib/heartbeat.ts`:

```ts
import { desc, eq } from 'drizzle-orm'
import type { Db } from '@/db'
import { activityLog } from '@/db/schema'

export const AGENT_ONLINE_WINDOW_MS = 60 * 60 * 1000 // 1 hour

export async function lastHeartbeatAt(db: Db): Promise<string | null> {
  const row = await db
    .select({ createdAt: activityLog.createdAt })
    .from(activityLog)
    .where(eq(activityLog.event, 'heartbeat'))
    .orderBy(desc(activityLog.createdAt))
    .get()
  return row?.createdAt ?? null
}

export function isAgentOnline(lastHeartbeat: string | null, now: Date = new Date()): boolean {
  if (!lastHeartbeat) return false
  return now.getTime() - new Date(lastHeartbeat).getTime() < AGENT_ONLINE_WINDOW_MS
}
```

- [ ] **Step 4: Jalankan test — pastikan lulus**

Run: `pnpm test tests/heartbeat.test.ts`
Expected: semua PASS.

- [ ] **Step 5: Tulis route handler**

Create `src/app/api/agent/heartbeat/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { db } from '@/db'
import { verifyAgentAuth } from '@/lib/api-auth'
import { logActivity } from '@/lib/activity-log'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  if (!verifyAgentAuth(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  await logActivity(db, 'heartbeat')
  return NextResponse.json({ ok: true })
}
```

- [ ] **Step 6: Commit**

```bash
git add src/lib/heartbeat.ts tests/heartbeat.test.ts src/app/api/agent/heartbeat/route.ts
git commit -m "feat: add agent heartbeat endpoint and online status helper"
```

---

### Task 11: Photo Storage (Validasi, Simpan, Saji)

**Files:**
- Create: `src/lib/photos.ts`, `tests/photos.test.ts`, `src/app/photos/[filename]/route.ts`

**Interfaces:**
- Produces:
  - `ALLOWED_PHOTO_TYPES`, `MAX_PHOTO_BYTES`
  - `getPhotoDir(): string` (default `${cwd}/photos`, override env `PHOTO_DIR` untuk test)
  - `validatePhoto(contentType: string, sizeBytes: number): string | null` — return pesan error Bahasa Indonesia atau null
  - `safePhotoFilename(filename: string): boolean` — tolak path traversal
  - `savePhoto(buffer: Uint8Array, contentType: string, dir?: string): string` — tulis file, return filename
  - `photoAbsPath(filename: string, dir?: string): string`
  - `deletePhotoFile(filename: string, dir?: string): void`

- [ ] **Step 1: Tulis failing tests**

Create `tests/photos.test.ts`:

```ts
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  deletePhotoFile,
  MAX_PHOTO_BYTES,
  photoAbsPath,
  safePhotoFilename,
  savePhoto,
  validatePhoto,
} from '@/lib/photos'

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'photos-test-'))
}

describe('validatePhoto', () => {
  it('accepts jpg, png, webp under the size limit', () => {
    expect(validatePhoto('image/jpeg', 1024)).toBeNull()
    expect(validatePhoto('image/png', 1024)).toBeNull()
    expect(validatePhoto('image/webp', 1024)).toBeNull()
  })

  it('rejects other content types', () => {
    expect(validatePhoto('image/gif', 1024)).toMatch(/Format/)
  })

  it('rejects files over 10MB', () => {
    expect(validatePhoto('image/png', MAX_PHOTO_BYTES + 1)).toMatch(/10MB/)
  })
})

describe('safePhotoFilename', () => {
  it('accepts plain filenames', () => {
    expect(safePhotoFilename('abc123.jpg')).toBe(true)
  })

  it('rejects traversal and separators', () => {
    expect(safePhotoFilename('../x.jpg')).toBe(false)
    expect(safePhotoFilename('a/b.jpg')).toBe(false)
    expect(safePhotoFilename('..')).toBe(false)
  })
})

describe('savePhoto / deletePhotoFile', () => {
  it('saves a buffer to the given dir and deletes it again', () => {
    const dir = tmpDir()
    const filename = savePhoto(new Uint8Array([1, 2, 3]), 'image/png', dir)
    expect(filename.endsWith('.png')).toBe(true)
    expect(fs.existsSync(photoAbsPath(filename, dir))).toBe(true)

    deletePhotoFile(filename, dir)
    expect(fs.existsSync(photoAbsPath(filename, dir))).toBe(false)
  })

  it('maps image/jpeg to .jpg extension', () => {
    const dir = tmpDir()
    const filename = savePhoto(new Uint8Array([1]), 'image/jpeg', dir)
    expect(filename.endsWith('.jpg')).toBe(true)
  })
})
```

- [ ] **Step 2: Jalankan test — pastikan gagal**

Run: `pnpm test tests/photos.test.ts`
Expected: FAIL — module `@/lib/photos` tidak ditemukan.

- [ ] **Step 3: Implementasi**

Create `src/lib/photos.ts`:

```ts
import fs from 'node:fs'
import path from 'node:path'
import { nanoid } from 'nanoid'

export const ALLOWED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024 // 10MB

const EXT_BY_TYPE: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

export function getPhotoDir(): string {
  return process.env.PHOTO_DIR ?? path.join(process.cwd(), 'photos')
}

/** Returns an Indonesian error message, or null when the photo is valid. */
export function validatePhoto(contentType: string, sizeBytes: number): string | null {
  if (!(ALLOWED_PHOTO_TYPES as readonly string[]).includes(contentType)) {
    return 'Format foto harus JPG, PNG, atau WebP'
  }
  if (sizeBytes > MAX_PHOTO_BYTES) {
    return 'Ukuran foto maksimal 10MB'
  }
  return null
}

/** Reject anything that is not a plain filename (path traversal protection). */
export function safePhotoFilename(filename: string): boolean {
  return filename.length > 0 && !filename.includes('/') && !filename.includes('\\') && filename !== '..' && filename !== '.'
}

/** Save photo bytes to disk and return the generated filename. */
export function savePhoto(buffer: Uint8Array, contentType: string, dir: string = getPhotoDir()): string {
  const ext = EXT_BY_TYPE[contentType] ?? 'bin'
  const filename = `${nanoid()}.${ext}`
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, filename), buffer)
  return filename
}

export function photoAbsPath(filename: string, dir: string = getPhotoDir()): string {
  return path.join(dir, filename)
}

export function deletePhotoFile(filename: string, dir: string = getPhotoDir()): void {
  const target = photoAbsPath(filename, dir)
  if (fs.existsSync(target)) fs.unlinkSync(target)
}
```

- [ ] **Step 4: Jalankan test — pastikan lulus**

Run: `pnpm test tests/photos.test.ts`
Expected: semua PASS.

- [ ] **Step 5: Tulis route publik untuk menyajikan foto**

Create `src/app/photos/[filename]/route.ts`:

```ts
import fs from 'node:fs'
import { NextResponse } from 'next/server'
import { photoAbsPath, safePhotoFilename } from '@/lib/photos'

export const dynamic = 'force-dynamic'

const TYPE_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

export async function GET(_request: Request, { params }: { params: Promise<{ filename: string }> }) {
  const { filename } = await params
  if (!safePhotoFilename(filename)) {
    return new NextResponse('invalid filename', { status: 400 })
  }
  const filePath = photoAbsPath(filename)
  if (!fs.existsSync(filePath)) {
    return new NextResponse('not found', { status: 404 })
  }
  const ext = filename.split('.').pop() ?? ''
  const contentType = TYPE_BY_EXT[ext] ?? 'application/octet-stream'
  const body = fs.readFileSync(filePath)
  return new NextResponse(body, { headers: { 'content-type': contentType } })
}
```

- [ ] **Step 6: Commit**

```bash
git add src/lib/photos.ts tests/photos.test.ts src/app/photos/\[filename\]/route.ts
git commit -m "feat: add photo storage helpers and public photo route"
```

---

### Task 12: App Shell (Layout, Sidebar, Format Helpers)

**Files:**
- Create: `src/lib/format.ts`, `tests/format.test.ts`, `src/components/app-sidebar.tsx`
- Modify: `src/app/layout.tsx`

**Interfaces:**
- Produces:
  - `formatCount(n: number): string` — format angka id-ID ("1.234")
  - `timeAgo(iso: string, now?: Date): string` — "baru saja" / "x menit lalu" / "x jam lalu" / tanggal pendek
  - `formatDateTime(iso: string): string`
  - Komponen `AppSidebar` (nav kiri, komposisi shadcn Button)

- [ ] **Step 1: Tulis failing tests**

Create `tests/format.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { formatCount, timeAgo } from '@/lib/format'

describe('formatCount', () => {
  it('formats with id-ID thousands separator', () => {
    expect(formatCount(1234)).toBe('1.234')
    expect(formatCount(0)).toBe('0')
  })
})

describe('timeAgo', () => {
  const now = new Date('2026-08-13T12:00:00.000Z')

  it('under 1 minute: baru saja', () => {
    expect(timeAgo(new Date(now.getTime() - 30_000).toISOString(), now)).toBe('baru saja')
  })

  it('minutes', () => {
    expect(timeAgo(new Date(now.getTime() - 5 * 60_000).toISOString(), now)).toBe('5 menit lalu')
  })

  it('hours', () => {
    expect(timeAgo(new Date(now.getTime() - 3 * 60 * 60_000).toISOString(), now)).toBe('3 jam lalu')
  })

  it('over 24 hours falls back to a short date', () => {
    const result = timeAgo(new Date(now.getTime() - 3 * 24 * 60 * 60_000).toISOString(), now)
    expect(result).toMatch(/2026/)
  })
})
```

- [ ] **Step 2: Jalankan test — pastikan gagal**

Run: `pnpm test tests/format.test.ts`
Expected: FAIL — module `@/lib/format` tidak ditemukan.

- [ ] **Step 3: Implementasi format helpers**

Create `src/lib/format.ts`:

```ts
export function formatCount(n: number): string {
  return n.toLocaleString('id-ID')
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
}

/** Indonesian relative time; falls back to a short date after 24 hours. */
export function timeAgo(iso: string, now: Date = new Date()): string {
  const diffMs = now.getTime() - new Date(iso).getTime()
  const minutes = Math.floor(diffMs / 60_000)
  if (minutes < 1) return 'baru saja'
  if (minutes < 60) return `${minutes} menit lalu`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} jam lalu`
  return new Date(iso).toLocaleDateString('id-ID', { dateStyle: 'medium' })
}
```

- [ ] **Step 4: Jalankan test — pastikan lulus**

Run: `pnpm test tests/format.test.ts`
Expected: semua PASS.

- [ ] **Step 5: Tulis sidebar**

Create `src/components/app-sidebar.tsx`:

```tsx
'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'

const NAV_ITEMS = [
  { href: '/', label: 'Overview' },
  { href: '/collections', label: 'Koleksi' },
  { href: '/tracker', label: 'Posting Tracker' },
  { href: '/hunting', label: 'Viral Hunting' },
  { href: '/accounts', label: 'Akun Hermes' },
]

export function AppSidebar() {
  const pathname = usePathname()

  return (
    <aside className="flex w-60 shrink-0 flex-col border-r bg-muted/30">
      <div className="p-5">
        <h1 className="text-base font-semibold tracking-tight">Thread Posting</h1>
        <p className="text-xs text-muted-foreground">Affiliate command center</p>
      </div>
      <Separator />
      <nav className="flex flex-col gap-1 p-3">
        {NAV_ITEMS.map((item) => {
          const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href)
          return (
            <Button
              key={item.href}
              variant={active ? 'secondary' : 'ghost'}
              className="justify-start"
              asChild
            >
              <Link href={item.href}>{item.label}</Link>
            </Button>
          )
        })}
      </nav>
    </aside>
  )
}
```

- [ ] **Step 6: Pasang sidebar di layout**

Replace isi `src/app/layout.tsx` dengan:

```tsx
import type { Metadata } from 'next'
import { Geist, Geist_Mono } from 'next/font/google'
import { Toaster } from '@/components/ui/sonner'
import { AppSidebar } from '@/components/app-sidebar'
import './globals.css'

const geistSans = Geist({ variable: '--font-geist-sans', subsets: ['latin'] })
const geistMono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin'] })

export const metadata: Metadata = {
  title: 'Thread Posting Dashboard',
  description: 'Monitor postingan affiliate Threads oleh agent AI',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
        <div className="flex min-h-screen">
          <AppSidebar />
          <main className="min-w-0 flex-1 p-6 md:p-8">{children}</main>
        </div>
        <Toaster />
      </body>
    </html>
  )
}
```

- [ ] **Step 7: Verifikasi visual**

```bash
pnpm dev
```

Expected: `http://localhost:3000` menampilkan sidebar kiri dengan 5 link navigasi; klik tiap link pindah halaman (halaman selain `/` akan 404 sampai task berikutnya — itu wajar). Stop server.

- [ ] **Step 8: Commit**

```bash
git add src/lib/format.ts tests/format.test.ts src/components/app-sidebar.tsx src/app/layout.tsx
git commit -m "feat: add app shell with sidebar and id-ID format helpers"
```

### Task 13: Internal API — Collections & Photos (CRUD + Upload + Reorder)

Catatan: endpoint di bawah `/api/*` selain `/api/agent/*` adalah **internal** (tanpa auth, single user lokal).

**Files:**
- Create: `src/app/api/collections/route.ts`, `src/app/api/collections/[id]/route.ts`, `src/app/api/collections/[id]/photos/route.ts`, `src/app/api/photos/[id]/route.ts`

**Interfaces:**
- Consumes: `validatePhoto`, `savePhoto`, `deletePhotoFile` (Task 11), `generateTasks` (Task 4), schema (Task 2).
- Produces (JSON contracts untuk client components):
  - `GET /api/collections` → `{ collections: Array<{ id, name, status, affiliateLink, photoCount, thumbnail: string | null, postingsCount, createdAt }> }`
  - `POST /api/collections` body `{ name, captionTemplate, affiliateLink, notes? }` → `{ id }`
  - `GET /api/collections/:id` → `{ collection, photos: Array<{ id, filename, position }> }`
  - `PATCH /api/collections/:id` body subset `{ name?, captionTemplate?, affiliateLink?, status?, notes? }` → `{ ok }` (jika `status` berubah jadi `active`, panggil `generateTasks`)
  - `DELETE /api/collections/:id` → hapus koleksi + semua file fotonya → `{ ok }`
  - `POST /api/collections/:id/photos` multipart field `photos` (multi-file) → `{ added: number, errors: string[] }`
  - `PATCH /api/collections/:id/photos` body `{ photos: Array<{ id, position }> }` → `{ ok }`
  - `DELETE /api/photos/:id` → `{ ok }`

- [ ] **Step 1: Route collections (list + create)**

Create `src/app/api/collections/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { asc, desc, eq, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { db } from '@/db'
import { collections, photos, postings } from '@/db/schema'

export const dynamic = 'force-dynamic'

export async function GET() {
  const all = await db.select().from(collections).orderBy(desc(collections.createdAt))
  const allPhotos = await db.select().from(photos).orderBy(asc(photos.position))
  const countRows = await db
    .select({ collectionId: postings.collectionId, count: sql<number>`count(*)` })
    .from(postings)
    .groupBy(postings.collectionId)
  const countByCollection = new Map(countRows.map((r) => [r.collectionId, Number(r.count)]))

  const result = all.map((c) => {
    const colPhotos = allPhotos.filter((p) => p.collectionId === c.id)
    return {
      id: c.id,
      name: c.name,
      status: c.status,
      affiliateLink: c.affiliateLink,
      createdAt: c.createdAt,
      photoCount: colPhotos.length,
      thumbnail: colPhotos[0]?.filename ?? null,
      postingsCount: countByCollection.get(c.id) ?? 0,
    }
  })
  return NextResponse.json({ collections: result })
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    name?: string
    captionTemplate?: string
    affiliateLink?: string
    notes?: string
  } | null
  if (!body?.name?.trim() || !body.captionTemplate?.trim() || !body.affiliateLink?.trim()) {
    return NextResponse.json({ error: 'Nama, caption template, dan affiliate link wajib diisi' }, { status: 400 })
  }
  const id = nanoid()
  await db.insert(collections).values({
    id,
    name: body.name.trim(),
    captionTemplate: body.captionTemplate.trim(),
    affiliateLink: body.affiliateLink.trim(),
    notes: body.notes ?? null,
  })
  return NextResponse.json({ id })
}
```

- [ ] **Step 2: Route collection detail (get/patch/delete)**

Create `src/app/api/collections/[id]/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { asc, eq } from 'drizzle-orm'
import { db } from '@/db'
import { collections, photos } from '@/db/schema'
import { generateTasks } from '@/lib/task-generation'
import { deletePhotoFile } from '@/lib/photos'

export const dynamic = 'force-dynamic'

type PatchBody = {
  name?: string
  captionTemplate?: string
  affiliateLink?: string
  status?: 'active' | 'paused'
  notes?: string
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const collection = await db.select().from(collections).where(eq(collections.id, id)).get()
  if (!collection) return NextResponse.json({ error: 'Koleksi tidak ditemukan' }, { status: 404 })
  const photoRows = await db.select().from(photos).where(eq(photos.collectionId, id)).orderBy(asc(photos.position))
  return NextResponse.json({ collection, photos: photoRows })
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = (await request.json().catch(() => null)) as PatchBody | null
  if (!body) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400 })

  const existing = await db.select().from(collections).where(eq(collections.id, id)).get()
  if (!existing) return NextResponse.json({ error: 'Koleksi tidak ditemukan' }, { status: 404 })

  const updates: Record<string, unknown> = { updatedAt: new Date().toISOString() }
  if (body.name !== undefined) updates.name = body.name
  if (body.captionTemplate !== undefined) updates.captionTemplate = body.captionTemplate
  if (body.affiliateLink !== undefined) updates.affiliateLink = body.affiliateLink
  if (body.status !== undefined) updates.status = body.status
  if (body.notes !== undefined) updates.notes = body.notes

  await db.update(collections).set(updates).where(eq(collections.id, id))

  // A newly activated collection may unlock pending tasks for new hunts
  if (body.status === 'active' && existing.status !== 'active') {
    await generateTasks(db)
  }
  return NextResponse.json({ ok: true })
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const photoRows = await db.select().from(photos).where(eq(photos.collectionId, id))
  for (const photo of photoRows) deletePhotoFile(photo.filename)
  await db.delete(collections).where(eq(collections.id, id))
  return NextResponse.json({ ok: true })
}
```

- [ ] **Step 3: Route upload & reorder foto**

Create `src/app/api/collections/[id]/photos/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { db } from '@/db'
import { photos } from '@/db/schema'
import { savePhoto, validatePhoto } from '@/lib/photos'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const form = await request.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: 'Body harus multipart form' }, { status: 400 })
  const files = form.getAll('photos').filter((f): f is File => f instanceof File)
  if (files.length === 0) return NextResponse.json({ error: 'Tidak ada file foto' }, { status: 400 })

  const existing = await db.select().from(photos).where(eq(photos.collectionId, id))
  let nextPosition = existing.length
  const errors: string[] = []
  let added = 0

  for (const file of files) {
    const validationError = validatePhoto(file.type, file.size)
    if (validationError) {
      errors.push(`${file.name}: ${validationError}`)
      continue
    }
    const buffer = new Uint8Array(await file.arrayBuffer())
    const filename = savePhoto(buffer, file.type)
    await db.insert(photos).values({ id: nanoid(), collectionId: id, filename, position: nextPosition })
    nextPosition += 1
    added += 1
  }
  return NextResponse.json({ added, errors })
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = (await request.json().catch(() => null)) as { photos?: Array<{ id: string; position: number }> } | null
  if (!body?.photos) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400 })
  for (const item of body.photos) {
    await db
      .update(photos)
      .set({ position: item.position })
      .where(and(eq(photos.id, item.id), eq(photos.collectionId, id)))
  }
  return NextResponse.json({ ok: true })
}
```

- [ ] **Step 4: Route hapus satu foto**

Create `src/app/api/photos/[id]/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { photos } from '@/db/schema'
import { deletePhotoFile } from '@/lib/photos'

export const dynamic = 'force-dynamic'

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const photo = await db.select().from(photos).where(eq(photos.id, id)).get()
  if (!photo) return NextResponse.json({ error: 'Foto tidak ditemukan' }, { status: 404 })
  deletePhotoFile(photo.filename)
  await db.delete(photos).where(eq(photos.id, id))
  return NextResponse.json({ ok: true })
}
```

- [ ] **Step 5: Verifikasi manual via curl**

```bash
pnpm dev
# buat koleksi
curl -s -X POST http://localhost:3000/api/collections -H 'content-type: application/json' \
  -d '{"name":"Test Outfit","captionTemplate":"Cek {link}","affiliateLink":"https://example.com"}'
# Expected: {"id":"..."}
# list
curl -s http://localhost:3000/api/collections
# Expected: {"collections":[{...photoCount:0...}]}
```

Stop server (Ctrl+C).

- [ ] **Step 6: Commit**

```bash
git add src/app/api/collections src/app/api/photos
git commit -m "feat: add internal collections and photos APIs (CRUD, upload, reorder)"
```

---

### Task 14: Halaman Collections (List + Buat Koleksi)

**Files:**
- Create: `src/app/collections/page.tsx`, `src/components/new-collection-dialog.tsx`
- Consume (komponen shadcn): card, button, dialog, input, textarea, label, badge

**Interfaces:**
- Consumes: `GET /api/collections` + `POST /api/collections` (Task 13).

- [ ] **Step 1: Tulis dialog buat koleksi (client)**

Create `src/components/new-collection-dialog.tsx`:

```tsx
'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

export function NewCollectionDialog() {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [name, setName] = useState('')
  const [captionTemplate, setCaptionTemplate] = useState('')
  const [affiliateLink, setAffiliateLink] = useState('')
  const [notes, setNotes] = useState('')

  const handleSubmit = async () => {
    setSaving(true)
    try {
      const res = await fetch('/api/collections', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, captionTemplate, affiliateLink, notes }),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Gagal membuat koleksi')
        return
      }
      toast.success('Koleksi dibuat')
      setOpen(false)
      router.refresh()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>+ Koleksi Baru</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Koleksi Baru</DialogTitle>
          <DialogDescription>Kumpulkan foto produk, caption template, dan link affiliate.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="name">Nama koleksi</Label>
            <Input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Yellow Butter Outfit" />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="caption">Caption template</Label>
            <Textarea
              id="caption"
              value={captionTemplate}
              onChange={(e) => setCaptionTemplate(e.target.value)}
              placeholder="Lucu banget! Cek di sini: {link}"
            />
            <p className="text-xs text-muted-foreground">Gunakan {'{link}'} sebagai posisi link affiliate.</p>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="link">Affiliate link</Label>
            <Input id="link" value={affiliateLink} onChange={(e) => setAffiliateLink(e.target.value)} placeholder="https://shopee.ee/..." />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="notes">Catatan (opsional)</Label>
            <Textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button onClick={handleSubmit} disabled={saving || !name.trim() || !captionTemplate.trim() || !affiliateLink.trim()}>
            {saving ? 'Menyimpan...' : 'Simpan'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
```

- [ ] **Step 2: Tulis halaman list koleksi (server component)**

Create `src/app/collections/page.tsx`:

```tsx
import Link from 'next/link'
import { asc, desc, eq, sql } from 'drizzle-orm'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { NewCollectionDialog } from '@/components/new-collection-dialog'
import { db } from '@/db'
import { collections, photos, postings } from '@/db/schema'
import { formatCount } from '@/lib/format'

export const dynamic = 'force-dynamic'

export default async function CollectionsPage() {
  const all = await db.select().from(collections).orderBy(desc(collections.createdAt))
  const allPhotos = await db.select().from(photos).orderBy(asc(photos.position))
  const countRows = await db
    .select({ collectionId: postings.collectionId, count: sql<number>`count(*)` })
    .from(postings)
    .groupBy(postings.collectionId)
  const countByCollection = new Map(countRows.map((r) => [r.collectionId, Number(r.count)]))

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Koleksi</h2>
          <p className="text-sm text-muted-foreground">Kumpulan foto produk + link affiliate yang disebarkan agent.</p>
        </div>
        <NewCollectionDialog />
      </div>

      {all.length === 0 ? (
        <p className="text-sm text-muted-foreground">Belum ada koleksi. Buat yang pertama untuk mulai.</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {all.map((c) => {
            const colPhotos = allPhotos.filter((p) => p.collectionId === c.id)
            const thumbnail = colPhotos[0]?.filename
            const postingsCount = countByCollection.get(c.id) ?? 0
            return (
              <Link key={c.id} href={`/collections/${c.id}`}>
                <Card className="h-full transition-colors hover:bg-muted/50">
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between gap-2">
                      <CardTitle className="text-base">{c.name}</CardTitle>
                      <Badge variant={c.status === 'active' ? 'default' : 'secondary'}>
                        {c.status === 'active' ? 'Aktif' : 'Paused'}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent>
                    {thumbnail ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={`/photos/${thumbnail}`} alt={c.name} className="mb-3 h-32 w-full rounded-md object-cover" />
                    ) : (
                      <div className="mb-3 flex h-32 w-full items-center justify-center rounded-md bg-muted text-xs text-muted-foreground">
                        Belum ada foto
                      </div>
                    )}
                    <p className="text-sm text-muted-foreground">
                      {formatCount(colPhotos.length)} foto · {formatCount(postingsCount)} komentar tersebar
                    </p>
                  </CardContent>
                </Card>
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}
```

- [ ] **Step 3: Verifikasi visual**

```bash
pnpm dev
```

Buka `http://localhost:3000/collections`: buat 1 koleksi via dialog (isi semua field), pastikan muncul di grid dengan badge Aktif dan "0 foto · 0 komentar tersebar". Klik card → 404 dulu (halaman detail dibuat di task berikutnya, wajar). Stop server.

- [ ] **Step 4: Commit**

```bash
git add src/app/collections/page.tsx src/components/new-collection-dialog.tsx
git commit -m "feat: add collections list page with create dialog"
```

---

### Task 15: Halaman Detail Koleksi (Upload, Arrange, Edit, Pause)

**Files:**
- Create: `src/app/collections/[id]/page.tsx`, `src/components/photo-uploader.tsx`, `src/components/photo-grid.tsx`, `src/components/collection-settings.tsx`
- Consume (shadcn): button, card, input, textarea, label, badge, dialog, separator

**Interfaces:**
- Consumes: `GET/PATCH/DELETE /api/collections/:id`, `POST/PATCH /api/collections/:id/photos`, `DELETE /api/photos/:id` (Task 13).

- [ ] **Step 1: Komponen upload foto**

Create `src/components/photo-uploader.tsx`:

```tsx
'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'

export function PhotoUploader({ collectionId }: { collectionId: string }) {
  const router = useRouter()
  const inputRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    setUploading(true)
    try {
      const form = new FormData()
      for (const file of Array.from(files)) form.append('photos', file)
      const res = await fetch(`/api/collections/${collectionId}/photos`, { method: 'POST', body: form })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Upload gagal')
        return
      }
      if (data.added > 0) toast.success(`${data.added} foto diunggah`)
      for (const error of data.errors ?? []) toast.error(error)
      router.refresh()
    } finally {
      setUploading(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => handleFiles(e.target.files)}
      />
      <Button variant="outline" onClick={() => inputRef.current?.click()} disabled={uploading}>
        {uploading ? 'Mengunggah...' : 'Upload Foto'}
      </Button>
    </div>
  )
}
```

- [ ] **Step 2: Komponen grid foto dengan drag-reorder & hapus**

Create `src/components/photo-grid.tsx`:

```tsx
'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'

export interface PhotoItem {
  id: string
  filename: string
  position: number
}

export function PhotoGrid({ collectionId, initialPhotos }: { collectionId: string; initialPhotos: PhotoItem[] }) {
  const router = useRouter()
  const [items, setItems] = useState(() => [...initialPhotos].sort((a, b) => a.position - b.position))
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [savingOrder, setSavingOrder] = useState(false)

  const persistOrder = async (ordered: PhotoItem[]) => {
    setSavingOrder(true)
    try {
      const res = await fetch(`/api/collections/${collectionId}/photos`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ photos: ordered.map((p, i) => ({ id: p.id, position: i })) }),
      })
      if (!res.ok) toast.error('Gagal menyimpan urutan')
    } finally {
      setSavingOrder(false)
    }
  }

  const handleDrop = (targetIndex: number) => {
    if (dragIndex === null || dragIndex === targetIndex) return
    const next = [...items]
    const [moved] = next.splice(dragIndex, 1)
    next.splice(targetIndex, 0, moved)
    setItems(next)
    setDragIndex(null)
    persistOrder(next)
  }

  const handleDelete = async (photoId: string) => {
    const res = await fetch(`/api/photos/${photoId}`, { method: 'DELETE' })
    if (!res.ok) {
      toast.error('Gagal menghapus foto')
      return
    }
    setItems((prev) => prev.filter((p) => p.id !== photoId))
    toast.success('Foto dihapus')
  }

  if (items.length === 0) {
    return <p className="text-sm text-muted-foreground">Belum ada foto. Upload dulu.</p>
  }

  return (
    <div>
      <p className="mb-2 text-xs text-muted-foreground">
        Drag untuk mengatur urutan carousel{savingOrder ? ' · menyimpan...' : ''}
      </p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
        {items.map((photo, index) => (
          <div
            key={photo.id}
            draggable
            onDragStart={() => setDragIndex(index)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => handleDrop(index)}
            className="group relative cursor-grab rounded-lg border bg-card p-1 active:cursor-grabbing"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/photos/${photo.filename}`} alt={`Foto ${index + 1}`} className="h-32 w-full rounded-md object-cover" />
            <span className="absolute left-2 top-2 rounded bg-background/80 px-1.5 text-xs font-medium">{index + 1}</span>
            <Button
              variant="destructive"
              size="sm"
              className="absolute bottom-2 right-2 opacity-0 transition-opacity group-hover:opacity-100"
              onClick={() => handleDelete(photo.id)}
            >
              Hapus
            </Button>
          </div>
        ))}
      </div>
    </div>
  )
}
```

- [ ] **Step 3: Komponen pengaturan koleksi (edit + pause/activate + hapus)**

Create `src/components/collection-settings.tsx`:

```tsx
'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

export interface CollectionValues {
  id: string
  name: string
  captionTemplate: string
  affiliateLink: string
  notes: string | null
  status: string
}

export function CollectionSettings({ collection }: { collection: CollectionValues }) {
  const router = useRouter()
  const [name, setName] = useState(collection.name)
  const [captionTemplate, setCaptionTemplate] = useState(collection.captionTemplate)
  const [affiliateLink, setAffiliateLink] = useState(collection.affiliateLink)
  const [notes, setNotes] = useState(collection.notes ?? '')
  const [saving, setSaving] = useState(false)

  const patch = async (body: Record<string, unknown>, successMessage: string) => {
    setSaving(true)
    try {
      const res = await fetch(`/api/collections/${collection.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!res.ok) {
        toast.error('Gagal menyimpan')
        return
      }
      toast.success(successMessage)
      router.refresh()
    } finally {
      setSaving(false)
    }
  }

  const toggleStatus = () => {
    const next = collection.status === 'active' ? 'paused' : 'active'
    patch({ status: next }, next === 'active' ? 'Koleksi diaktifkan' : 'Koleksi di-pause')
  }

  const handleDelete = async () => {
    if (!confirm('Hapus koleksi ini beserta semua fotonya?')) return
    await fetch(`/api/collections/${collection.id}`, { method: 'DELETE' })
    router.push('/collections')
    router.refresh()
  }

  return (
    <div className="flex flex-col gap-4 rounded-lg border p-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="name">Nama koleksi</Label>
        <Input id="name" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="caption">Caption template</Label>
        <Textarea id="caption" value={captionTemplate} onChange={(e) => setCaptionTemplate(e.target.value)} />
        <p className="text-xs text-muted-foreground">Gunakan {'{link}'} sebagai posisi link affiliate.</p>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="link">Affiliate link</Label>
        <Input id="link" value={affiliateLink} onChange={(e) => setAffiliateLink(e.target.value)} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="notes">Catatan</Label>
        <Textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={saving || !name.trim() || !captionTemplate.trim() || !affiliateLink.trim()}
          onClick={() => patch({ name, captionTemplate, affiliateLink, notes }, 'Perubahan disimpan')}
        >
          Simpan Perubahan
        </Button>
        <Button variant="secondary" onClick={toggleStatus} disabled={saving}>
          {collection.status === 'active' ? 'Pause Koleksi' : 'Aktifkan Koleksi'}
        </Button>
        <Button variant="destructive" onClick={handleDelete} disabled={saving}>
          Hapus Koleksi
        </Button>
      </div>
    </div>
  )
}
```

- [ ] **Step 4: Halaman detail (server component komposisi)**

Create `src/app/collections/[id]/page.tsx`:

```tsx
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { asc, eq } from 'drizzle-orm'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { CollectionSettings } from '@/components/collection-settings'
import { PhotoGrid } from '@/components/photo-grid'
import { PhotoUploader } from '@/components/photo-uploader'
import { db } from '@/db'
import { collections, photos } from '@/db/schema'

export const dynamic = 'force-dynamic'

export default async function CollectionDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const collection = await db.select().from(collections).where(eq(collections.id, id)).get()
  if (!collection) notFound()
  const photoRows = await db.select().from(photos).where(eq(photos.collectionId, id)).orderBy(asc(photos.position))

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" asChild>
            <Link href="/collections">← Koleksi</Link>
          </Button>
          <h2 className="text-2xl font-semibold tracking-tight">{collection.name}</h2>
          <Badge variant={collection.status === 'active' ? 'default' : 'secondary'}>
            {collection.status === 'active' ? 'Aktif' : 'Paused'}
          </Badge>
        </div>
        <PhotoUploader collectionId={collection.id} />
      </div>

      <PhotoGrid collectionId={collection.id} initialPhotos={photoRows} />

      <Separator />

      <div className="max-w-xl">
        <h3 className="mb-3 text-lg font-medium">Pengaturan</h3>
        <CollectionSettings collection={{ ...collection, notes: collection.notes }} />
      </div>
    </div>
  )
}
```

- [ ] **Step 5: Verifikasi manual end-to-end**

```bash
pnpm dev
```

Di browser, buka koleksi yang dibuat di Task 14:
1. Upload 2-3 foto (jpg/png/webp, coba juga 1 file >10MB atau gif → harus muncul toast error).
2. Drag foto untuk mengubah urutan → angka urutan berubah, refresh halaman → urutan tersimpan.
3. Hapus 1 foto → hilang setelah refresh; cek folder `photos/` file ikut terhapus.
4. Edit nama + template → tersimpan. Pause → badge berubah "Paused"; aktifkan lagi.

Stop server.

- [ ] **Step 6: Commit**

```bash
git add src/app/collections/\[id\]/page.tsx src/components/photo-uploader.tsx src/components/photo-grid.tsx src/components/collection-settings.tsx
git commit -m "feat: add collection detail page with upload, drag reorder, and settings"
```

### Task 16: Halaman Accounts (Kelola Akun Threads Hermes)

**Files:**
- Create: `src/app/api/accounts/route.ts`, `src/app/api/accounts/[id]/route.ts`, `src/app/accounts/page.tsx`, `src/components/new-account-dialog.tsx`
- Consume (shadcn): table, button, dialog, input, label, badge, progress

**Interfaces:**
- Produces: `GET /api/accounts` → `{ accounts: Array<{ id, username, dailyLimit, status, usedToday, totalPostings }> }`

- [ ] **Step 1: Route accounts (list + create + patch)**

Create `src/app/api/accounts/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { desc, eq, gte, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { db } from '@/db'
import { accounts, postings } from '@/db/schema'

export const dynamic = 'force-dynamic'

function startOfTodayIso(): string {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  return start.toISOString()
}

export async function GET() {
  const all = await db.select().from(accounts).orderBy(desc(accounts.createdAt))
  const todayRows = await db
    .select({ accountId: postings.accountId, count: sql<number>`count(*)` })
    .from(postings)
    .where(gte(postings.postedAt, startOfTodayIso()))
    .groupBy(postings.accountId)
  const totalRows = await db
    .select({ accountId: postings.accountId, count: sql<number>`count(*)` })
    .from(postings)
    .groupBy(postings.accountId)
  const today = new Map(todayRows.map((r) => [r.accountId, Number(r.count)]))
  const total = new Map(totalRows.map((r) => [r.accountId, Number(r.count)]))

  const result = all.map((a) => ({
    id: a.id,
    username: a.username,
    dailyLimit: a.dailyLimit,
    status: a.status,
    usedToday: today.get(a.id) ?? 0,
    totalPostings: total.get(a.id) ?? 0,
  }))
  return NextResponse.json({ accounts: result })
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { username?: string; dailyLimit?: number } | null
  const username = body?.username?.trim()
  if (!username) return NextResponse.json({ error: 'Username wajib diisi' }, { status: 400 })
  const dailyLimit = body?.dailyLimit && body.dailyLimit > 0 ? Math.min(body.dailyLimit, 250) : 50

  const existing = await db.select().from(accounts).where(eq(accounts.username, username)).get()
  if (existing) return NextResponse.json({ error: 'Username sudah terdaftar' }, { status: 409 })

  const id = nanoid()
  await db.insert(accounts).values({ id, username, dailyLimit })
  return NextResponse.json({ id })
}
```

Create `src/app/api/accounts/[id]/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { accounts } from '@/db/schema'

export const dynamic = 'force-dynamic'

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = (await request.json().catch(() => null)) as { status?: 'active' | 'paused'; dailyLimit?: number } | null
  if (!body) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400 })

  const updates: Record<string, unknown> = {}
  if (body.status !== undefined) updates.status = body.status
  if (body.dailyLimit !== undefined && body.dailyLimit > 0) updates.dailyLimit = Math.min(body.dailyLimit, 250)

  await db.update(accounts).set(updates).where(eq(accounts.id, id))
  return NextResponse.json({ ok: true })
}
```

- [ ] **Step 2: Dialog tambah akun**

Create `src/components/new-account-dialog.tsx`:

```tsx
'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export function NewAccountDialog() {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [username, setUsername] = useState('')
  const [dailyLimit, setDailyLimit] = useState('50')

  const handleSubmit = async () => {
    setSaving(true)
    try {
      const res = await fetch('/api/accounts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username, dailyLimit: Number(dailyLimit) || 50 }),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Gagal menambah akun')
        return
      }
      toast.success('Akun ditambahkan')
      setOpen(false)
      router.refresh()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>+ Tambah Akun</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Akun Threads Hermes</DialogTitle>
          <DialogDescription>Akun yang dipakai agent untuk posting komentar.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="username">Username Threads</Label>
            <Input id="username" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="agent.satu" />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="limit">Batas komentar per hari</Label>
            <Input id="limit" type="number" min={1} max={250} value={dailyLimit} onChange={(e) => setDailyLimit(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button onClick={handleSubmit} disabled={saving || !username.trim()}>
            {saving ? 'Menyimpan...' : 'Simpan'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
```

- [ ] **Step 3: Halaman accounts (server component dengan progress bar)**

Create `src/app/accounts/page.tsx`:

```tsx
import { desc, gte, sql } from 'drizzle-orm'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { NewAccountDialog } from '@/components/new-account-dialog'
import { db } from '@/db'
import { accounts, postings } from '@/db/schema'
import { formatCount } from '@/lib/format'

export const dynamic = 'force-dynamic'

function startOfTodayIso(): string {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  return start.toISOString()
}

export default async function AccountsPage() {
  const all = await db.select().from(accounts).orderBy(desc(accounts.createdAt))
  const todayRows = await db
    .select({ accountId: postings.accountId, count: sql<number>`count(*)` })
    .from(postings)
    .where(gte(postings.postedAt, startOfTodayIso()))
    .groupBy(postings.accountId)
  const today = new Map(todayRows.map((r) => [r.accountId, Number(r.count)]))

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Akun Hermes</h2>
          <p className="text-sm text-muted-foreground">Akun Threads yang dipakai agent, bergiliran sesuai batas harian.</p>
        </div>
        <NewAccountDialog />
      </div>

      {all.length === 0 ? (
        <p className="text-sm text-muted-foreground">Belum ada akun. Tambahkan akun Threads milik Hermes agent.</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {all.map((a) => {
            const usedToday = today.get(a.id) ?? 0
            const percent = Math.min(100, Math.round((usedToday / a.dailyLimit) * 100))
            return (
              <Card key={a.id}>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-base">@{a.username}</CardTitle>
                    <Badge variant={a.status === 'active' ? 'default' : 'secondary'}>
                      {a.status === 'active' ? 'Aktif' : 'Paused'}
                    </Badge>
                  </div>
                  <CardDescription>Batas {formatCount(a.dailyLimit)} komentar/hari</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="mb-2 flex justify-between text-sm">
                    <span>Pemakaian hari ini</span>
                    <span className="font-medium">
                      {formatCount(usedToday)}/{formatCount(a.dailyLimit)}
                    </span>
                  </div>
                  <Progress value={percent} />
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
```

Catatan implementer: jika linter mengeluh import ganda dari `drizzle-orm`, gabungkan menjadi satu baris.

- [ ] **Step 4: Verifikasi manual**

```bash
pnpm dev
```

Buka `http://localhost:3000/accounts`: tambah 2 akun (username bebas, limit 50). Pastikan card tampil dengan progress 0/50.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/accounts src/app/accounts/page.tsx src/components/new-account-dialog.tsx
git commit -m "feat: add accounts page with daily usage progress"
```

---

### Task 17: Halaman Posting Tracker

**Files:**
- Create: `src/app/tracker/page.tsx`
- Consume (shadcn): table, card, badge, button, separator

**Interfaces:**
- Consumes: `db` + schema (Task 2), `formatCount`, `formatDateTime` (Task 12). Halaman ini murni server component membaca DB langsung.

- [ ] **Step 1: Tulis halaman tracker**

Create `src/app/tracker/page.tsx`:

```tsx
import Link from 'next/link'
import { desc, eq, gte } from 'drizzle-orm'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { db } from '@/db'
import { accounts, collections, postings, tasks } from '@/db/schema'
import { formatCount, formatDateTime } from '@/lib/format'

export const dynamic = 'force-dynamic'

function startOfTodayIso(): string {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  return start.toISOString()
}

export default async function TrackerPage({
  searchParams,
}: {
  searchParams: Promise<{ collection?: string }>
}) {
  const { collection: collectionFilter } = await searchParams

  const allPostings = await db.select().from(postings).orderBy(desc(postings.postedAt))
  const collectionRows = await db.select().from(collections)
  const accountRows = await db.select().from(accounts)
  const failedTasks = await db.select().from(tasks).where(eq(tasks.status, 'failed'))
  const todayCount = (
    await db.select().from(postings).where(gte(postings.postedAt, startOfTodayIso()))
  ).length

  const collectionById = new Map(collectionRows.map((c) => [c.id, c.name]))
  const accountById = new Map(accountRows.map((a) => [a.id, a.username]))
  const visible = collectionFilter ? allPostings.filter((p) => p.collectionId === collectionFilter) : allPostings

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Posting Tracker</h2>
        <p className="text-sm text-muted-foreground">Semua komentar affiliate yang sudah disebarkan agent.</p>
      </div>

      <div className="flex gap-4">
        <Card className="flex-1">
          <CardHeader className="pb-1">
            <CardTitle className="text-sm font-medium text-muted-foreground">Komentar hari ini</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold">{formatCount(todayCount)}</CardContent>
        </Card>
        <Card className="flex-1">
          <CardHeader className="pb-1">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total tersebar</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold">{formatCount(allPostings.length)}</CardContent>
        </Card>
        <Card className="flex-1">
          <CardHeader className="pb-1">
            <CardTitle className="text-sm font-medium text-muted-foreground">Task gagal</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold">{formatCount(failedTasks.length)}</CardContent>
        </Card>
      </div>

      {collectionRows.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <Badge variant={!collectionFilter ? 'default' : 'outline'} className="cursor-pointer" asChild>
            <Link href="/tracker">Semua</Link>
          </Badge>
          {collectionRows.map((c) => (
            <Badge
              key={c.id}
              variant={collectionFilter === c.id ? 'default' : 'outline'}
              className="cursor-pointer"
              asChild
            >
              <Link href={`/tracker?collection=${c.id}`}>{c.name}</Link>
            </Badge>
          ))}
        </div>
      )}

      <Card>
        <CardContent className="p-0">
          {visible.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">Belum ada komentar yang dilaporkan agent.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Waktu</TableHead>
                  <TableHead>Koleksi</TableHead>
                  <TableHead>Akun</TableHead>
                  <TableHead>Postingan target</TableHead>
                  <TableHead>Komentar</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{formatDateTime(p.postedAt)}</TableCell>
                    <TableCell>{collectionById.get(p.collectionId) ?? '—'}</TableCell>
                    <TableCell>@{accountById.get(p.accountId) ?? '—'}</TableCell>
                    <TableCell>
                      <a href={p.targetPostUrl} target="_blank" rel="noopener noreferrer" className="text-primary underline-offset-2 hover:underline">
                        Buka postingan ↗
                      </a>
                    </TableCell>
                    <TableCell>
                      <a href={p.commentPermalink} target="_blank" rel="noopener noreferrer" className="text-primary underline-offset-2 hover:underline">
                        Lihat komentar ↗
                      </a>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {failedTasks.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Task gagal terbaru</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Waktu</TableHead>
                  <TableHead>Alasan</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {failedTasks.slice(0, 10).map((t) => (
                  <TableRow key={t.id}>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                      {t.completedAt ? formatDateTime(t.completedAt) : '—'}
                    </TableCell>
                    <TableCell className="text-sm">{t.failureReason ?? '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
```

- [ ] **Step 2: Commit**

```bash
git add src/app/tracker/page.tsx
git commit -m "feat: add posting tracker page with filters and failure list"
```

---

### Task 18: Halaman Viral Hunting (List + Skip)

**Files:**
- Create: `src/app/hunting/page.tsx`, `src/app/api/hunts/[id]/skip/route.ts`
- Consume (shadcn): card, table, badge, button

**Interfaces:**
- Produces: `POST /api/hunts/:id/skip` → set hunt status `skipped`.

- [ ] **Step 1: Route skip hunt**

Create `src/app/api/hunts/[id]/skip/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { hunts } from '@/db/schema'

export const dynamic = 'force-dynamic'

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  await db.update(hunts).set({ status: 'skipped' }).where(eq(hunts.id, id))
  return NextResponse.json({ ok: true })
}
```

- [ ] **Step 2: Tombol skip (client)**

Create `src/components/skip-hunt-button.tsx`:

```tsx
'use client'

import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'

export function SkipHuntButton({ huntId }: { huntId: string }) {
  const router = useRouter()

  const handleSkip = async () => {
    const res = await fetch(`/api/hunts/${huntId}/skip`, { method: 'POST' })
    if (!res.ok) {
      toast.error('Gagal skip postingan')
      return
    }
    toast.success('Postingan di-skip')
    router.refresh()
  }

  return (
    <Button variant="ghost" size="sm" onClick={handleSkip}>
      Skip
    </Button>
  )
}
```

- [ ] **Step 3: Halaman hunting**

Create `src/app/hunting/page.tsx`:

```tsx
import { desc } from 'drizzle-orm'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { SkipHuntButton } from '@/components/skip-hunt-button'
import { db } from '@/db'
import { huntMetrics, hunts } from '@/db/schema'
import { formatCount, timeAgo } from '@/lib/format'

export const dynamic = 'force-dynamic'

const STATUS_LABEL: Record<string, string> = {
  new: 'Baru',
  used: 'Sudah dipakai',
  skipped: 'Di-skip',
}

export default async function HuntingPage() {
  const allHunts = await db.select().from(hunts).orderBy(desc(hunts.huntedAt))
  const allMetrics = await db.select().from(huntMetrics)

  // Latest metrics snapshot per hunt (by measuredAt)
  const latestMetrics = new Map<string, (typeof allMetrics)[number]>()
  for (const m of allMetrics) {
    const prev = latestMetrics.get(m.huntId)
    if (!prev || new Date(m.measuredAt) > new Date(prev.measuredAt)) {
      latestMetrics.set(m.huntId, m)
    }
  }

  const rows = allHunts
    .map((h) => {
      const m = latestMetrics.get(h.id)
      const engagement = m ? m.likes + m.replies + m.reposts + m.quotes : 0
      return { hunt: h, metrics: m ?? null, engagement }
    })
    .sort((a, b) => b.engagement - a.engagement || (a.hunt.huntedAt < b.hunt.huntedAt ? 1 : -1))

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Viral Hunting</h2>
        <p className="text-sm text-muted-foreground">
          Postingan ramai yang ditemukan agent, diurutkan dari engagement tertinggi.
        </p>
      </div>

      <Card>
        <CardContent className="p-0">
          {rows.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">
              Belum ada hasil hunting. Agent akan mengirimkannya via API setelah hunting pertama.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Postingan</TableHead>
                  <TableHead>Likes</TableHead>
                  <TableHead>Komentar</TableHead>
                  <TableHead>Repost</TableHead>
                  <TableHead>Quotes</TableHead>
                  <TableHead>Ditemukan</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(({ hunt, metrics, engagement }) => (
                  <TableRow key={hunt.id}>
                    <TableCell className="max-w-md">
                      <a href={hunt.postUrl} target="_blank" rel="noopener noreferrer" className="font-medium underline-offset-2 hover:underline">
                        @{hunt.authorUsername}
                      </a>
                      {hunt.postText && <p className="line-clamp-2 text-sm text-muted-foreground">{hunt.postText}</p>}
                    </TableCell>
                    <TableCell>{metrics ? formatCount(metrics.likes) : '—'}</TableCell>
                    <TableCell>{metrics ? formatCount(metrics.replies) : '—'}</TableCell>
                    <TableCell>{metrics ? formatCount(metrics.reposts) : '—'}</TableCell>
                    <TableCell>{metrics ? formatCount(metrics.quotes) : '—'}</TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{timeAgo(hunt.huntedAt)}</TableCell>
                    <TableCell>
                      <Badge variant={hunt.status === 'new' ? 'default' : 'secondary'}>
                        {STATUS_LABEL[hunt.status] ?? hunt.status}
                      </Badge>
                    </TableCell>
                    <TableCell>{hunt.status === 'new' ? <SkipHuntButton huntId={hunt.id} /> : null}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
```

Catatan implementer: `latestMetrics` mengambil snapshot metrics terbaru per hunt berdasarkan `measuredAt`, dan `rows` di-sort by engagement (likes+replies+reposts+quotes) tertinggi lalu newest.

- [ ] **Step 4: Commit**

```bash
git add src/app/hunting/page.tsx src/app/api/hunts/\[id\]/skip/route.ts src/components/skip-hunt-button.tsx
git commit -m "feat: add viral hunting page sorted by engagement with skip action"
```

### Task 19: Halaman Overview

**Files:**
- Create: `src/app/page.tsx`
- Consume (shadcn): card, badge, button; helper: `isAgentOnline`, `lastHeartbeatAt` (Task 10), `formatCount`, `timeAgo` (Task 12)

- [ ] **Step 1: Tulis halaman overview**

Replace isi `src/app/page.tsx` dengan:

```tsx
import Link from 'next/link'
import { eq, gte, sql } from 'drizzle-orm'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { db } from '@/db'
import { accounts, collections, postings, tasks } from '@/db/schema'
import { isAgentOnline, lastHeartbeatAt } from '@/lib/heartbeat'
import { formatCount, timeAgo } from '@/lib/format'

export const dynamic = 'force-dynamic'

function startOfTodayIso(): string {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  return start.toISOString()
}

export default async function OverviewPage() {
  const [todayPostings, totalPostings, activeCollections, activeAccounts, pendingTasks] = await Promise.all([
    db.select().from(postings).where(gte(postings.postedAt, startOfTodayIso())),
    db.select().from(postings),
    db.select().from(collections).where(eq(collections.status, 'active')),
    db.select().from(accounts).where(eq(accounts.status, 'active')),
    db.select().from(tasks).where(eq(tasks.status, 'pending')),
  ])

  const perCollection = await db
    .select({ collectionId: postings.collectionId, count: sql<number>`count(*)` })
    .from(postings)
    .groupBy(postings.collectionId)
  const collectionRows = await db.select().from(collections)
  const nameById = new Map(collectionRows.map((c) => [c.id, c.name]))
  const spread = perCollection
    .map((r) => ({ name: nameById.get(r.collectionId) ?? '?', count: Number(r.count), id: r.collectionId }))
    .sort((a, b) => b.count - a.count)

  const heartbeat = await lastHeartbeatAt(db)
  const online = isAgentOnline(heartbeat)

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Overview</h2>
          <p className="text-sm text-muted-foreground">Ringkasan penyebaran affiliate oleh agent Hermes.</p>
        </div>
        <div className="flex items-center gap-2">
          <span className={`h-2.5 w-2.5 rounded-full ${online ? 'bg-green-500' : 'bg-red-500'}`} />
          <span className="text-sm text-muted-foreground">
            {online ? `Agent online · heartbeat ${timeAgo(heartbeat!)}` : 'Agent offline'}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-sm font-medium text-muted-foreground">Komentar hari ini</CardTitle>
          </CardHeader>
          <CardContent className="text-3xl font-semibold">{formatCount(todayPostings.length)}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total tersebar</CardTitle>
          </CardHeader>
          <CardContent className="text-3xl font-semibold">{formatCount(totalPostings.length)}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-sm font-medium text-muted-foreground">Koleksi aktif</CardTitle>
          </CardHeader>
          <CardContent className="text-3xl font-semibold">{formatCount(activeCollections.length)}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-sm font-medium text-muted-foreground">Akun aktif</CardTitle>
          </CardHeader>
          <CardContent className="text-3xl font-semibold">{formatCount(activeAccounts.length)}</CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Sebaran per koleksi</CardTitle>
          </CardHeader>
          <CardContent>
            {spread.length === 0 ? (
              <p className="text-sm text-muted-foreground">Belum ada komentar tersebar.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {spread.map((s) => (
                  <li key={s.id}>
                    <Link href={`/tracker?collection=${s.id}`} className="flex items-center justify-between text-sm hover:underline">
                      <span>{s.name}</span>
                      <Badge variant="secondary">{formatCount(s.count)} komentar</Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Antrian tugas</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">
              {formatCount(pendingTasks.length)} task menunggu diambil agent.
            </p>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" asChild>
                <Link href="/hunting">Lihat hasil hunting</Link>
              </Button>
              <Button variant="outline" size="sm" asChild>
                <Link href="/tracker">Lihat tracker</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
```

- [ ] **Step 2: Verifikasi visual**

```bash
pnpm dev
```

Buka `http://localhost:3000`: 4 kartu ringkasan tampil dengan angka, status "Agent offline" (belum ada heartbeat), sebaran per koleksi kosong. Stop server.

- [ ] **Step 3: Commit**

```bash
git add src/app/page.tsx
git commit -m "feat: add overview page with summary cards and agent status"
```

---

### Task 20: Mock Agent Script + Smoke Test

**Files:**
- Create: `scripts/agent-mock.ts`

**Interfaces:**
- Consumes: semua endpoint agent (Task 6-10); env `.env` untuk `AGENT_API_KEY`.
- Produces: command `pnpm agent:mock` yang meniru satu siklus kerja Hermes secara penuh.

- [ ] **Step 1: Tulis mock script**

Create `scripts/agent-mock.ts`:

```ts
/**
 * Mock Hermes agent: simulates one full polling cycle against the dashboard API.
 * Usage: pnpm dev (in one terminal) then `pnpm agent:mock` in another.
 * Reads .env for AGENT_API_KEY; override target with BASE_URL env var.
 */
import fs from 'node:fs'
import path from 'node:path'

const envPath = path.join(process.cwd(), '.env')
const envVars: Record<string, string> = {}
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const match = line.match(/^([A-Z_]+)=(.*)$/)
    if (match) envVars[match[1]] = match[2]
  }
}

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:3000'
const API_KEY = envVars.AGENT_API_KEY
if (!API_KEY) {
  console.error('AGENT_API_KEY tidak ditemukan di .env')
  process.exit(1)
}

const headers = { authorization: `Bearer ${API_KEY}`, 'content-type': 'application/json' }

async function call(method: string, urlPath: string, body?: unknown): Promise<unknown> {
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  console.log(`[${method}] ${urlPath} -> ${res.status} ${text}`)
  if (!res.ok) throw new Error(`Request gagal: ${method} ${urlPath}`)
  return text ? JSON.parse(text) : null
}

async function main() {
  // 0. Heartbeat
  await call('POST', '/api/agent/heartbeat', {})

  // 1. Report a hunted post (with metrics)
  const huntUrl = `https://www.threads.net/@mockuser/post/MOCK${Date.now()}`
  await call('POST', '/api/agent/hunts', {
    postUrl: huntUrl,
    authorUsername: 'mockuser',
    postText: 'OOTD hari ini, lucu banget kan? 🔥',
    metrics: { likes: 1500, replies: 420, reposts: 120, quotes: 18 },
  })

  // 2. Fetch assigned tasks
  const data = (await call('GET', '/api/agent/tasks?limit=5')) as {
    tasks: Array<{ taskId: string; postUrl: string; accountUsername: string; photoUrls: string[] }>
  }
  if (data.tasks.length === 0) {
    console.log('Tidak ada task — buat koleksi aktif dulu di dashboard agar hunt dibuatkan task.')
    return
  }

  for (const task of data.tasks) {
    // 3. Claim
    await call('POST', `/api/agent/tasks/${task.taskId}/claim`, {})

    // 4. Simulate posting the comment, then report success (or failure)
    const succeed = Math.random() > 0.2
    if (succeed) {
      await call('POST', '/api/agent/postings', {
        taskId: task.taskId,
        commentPermalink: `${BASE_URL}/mock-comment/${task.taskId}`,
        captionUsed: 'Lucu banget! Cek di sini: https://example.com/aff',
        postedAt: new Date().toISOString(),
      })
    } else {
      await call('POST', `/api/agent/tasks/${task.taskId}/failed`, { reason: 'postingan target sudah dihapus' })
    }
  }

  console.log('Siklus mock selesai. Cek halaman Tracker, Hunting, dan Overview di browser.')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
```

- [ ] **Step 2: Smoke test manual end-to-end**

Terminal 1:

```bash
pnpm dev
```

Terminal 2 — pastikan ada minimal 1 koleksi aktif (buat via UI `http://localhost:3000/collections` jika belum), lalu:

```bash
pnpm agent:mock
```

Expected di terminal 2: deretan log `200` untuk heartbeat, hunts, tasks, claim, postings/failed. Jika tasks kosong, jalankan sekali lagi (task dibuat dari hunt yang dilaporkan di siklus pertama).

Lalu cek browser:
- Overview: "Agent online", angka komentar bertambah.
- Tracker: baris komentar baru dengan link target & komentar.
- Viral Hunting: postingan mockuser dengan metrics 1500 likes dll.
- Accounts: usage akun bertambah.

- [ ] **Step 3: Commit**

```bash
git add scripts/agent-mock.ts
git commit -m "feat: add mock agent script for end-to-end smoke testing"
```

---

### Task 21: Hermes Onboarding Kit + README

**Files:**
- Create: `docs/hermes-agent-brief.md`, `README.md`

**Interfaces:**
- Consumes: seluruh API contract yang sudah jadi (Task 6-10).

- [ ] **Step 1: Tulis brief untuk Hermes agent**

Create `docs/hermes-agent-brief.md` dengan isi berikut (nilai `<AGENT_API_KEY>` dan base URL harus diisi dari `.env` saat menyerahkan ke Hermes):

````markdown
# Brief untuk Hermes Agent — Thread Posting

Kamu bertugas menyebarkan foto produk affiliate sebagai komentar di postingan Threads yang ramai, dan berburu postingan viral setiap hari. Semua koordinasi lewat HTTP API dashboard.

## Kredensial

- Base URL: `http://localhost:3000` (local, Mac yang sama)
- Header wajib di setiap request: `Authorization: Bearer <AGENT_API_KEY>`
- Foto disediakan sebagai URL lokal yang bisa kamu buka/download.

## Siklus kerja (cron, tiap 30 menit)

1. `POST /api/agent/heartbeat` — body `{}`.
2. `GET /api/agent/tasks?limit=5` — ambil task. Setiap task berisi:
   - `taskId`, `postUrl` (postingan target), `authorUsername`
   - `photoUrls` (urutan carousel), `captionTemplate`, `affiliateLink`
   - `accountUsername` (akun Threads yang WAJIB dipakai untuk task ini)
   - Jika `tasks` kosong, berhenti siklus ini.
3. Untuk setiap task, berurutan:
   a. `POST /api/agent/tasks/{taskId}/claim` — body `{}`.
   b. Eksekusi komentar via browser automation:
      - Pastikan login/switch ke akun `accountUsername`.
      - Buka `postUrl`, balas (reply) postingan tersebut.
      - Upload semua foto dari `photoUrls` sebagai carousel pada balasan, sesuai urutan.
      - Tulis caption: buat variasi UNIK dari `captionTemplate` (jangan copy-paste persis antar komentar), ganti `{link}` dengan `affiliateLink`.
      - Kirim komentar, lalu ambil permalink komentar dari URL/browser.
   c. Lapor hasil:
      - Berhasil: `POST /api/agent/postings` dengan body
        `{ "taskId": ..., "commentPermalink": "https://www.threads.net/@<akun>/post/<id>", "captionUsed": "<caption final>", "postedAt": "<ISO 8601>" }`
      - Gagal: `POST /api/agent/tasks/{taskId}/failed` dengan body `{ "reason": "<alasan singkat>" }`

## Hunting harian (cron, sekali per hari pagi)

1. Jelajahi Threads bebas (search keyword/hashtag yang kamu pilih sendiri — cari yang sedang ramai).
2. Untuk tiap kandidat postingan viral (target: kumpulkan 20-30 kandidat):
   - Buka postingannya di browser, catat angka likes, komentar (replies), reposts, quotes.
   - `POST /api/agent/hunts` dengan body:
     `{ "postUrl": "...", "authorUsername": "...", "postText": "...", "postedAt": "<ISO jika ada>", "metrics": { "likes": 1200, "replies": 340, "reposts": 89, "quotes": 12 } }`
3. Dashboard otomatis membuat task dari hunt baru; kamu akan mengeksekusinya di siklus berikutnya.

## Aturan wajib

- Jangan pernah komentar dua kali di postingan yang sama (dashboard sudah mencegah lewat task, tapi tetap cek di browser bila ragu).
- Variasi caption wajib — komentar identik beruntun memicu deteksi spam.
- Hormati jeda natural antar komentar (beri jeda beberapa menit per komentar).
- Jika Threads menunjukkan challenge/CAPTCHA/limit pada satu akun, hentikan akun itu siklus tersebut dan laporkan task sebagai failed dengan reason "rate limited".
- Caption maksimal pendek dan sopan; jangan spam emoji berlebihan.
````

- [ ] **Step 2: Tulis README project**

Create `README.md`:

```markdown
# Thread Posting Dashboard

Dashboard local untuk mengoperasikan kampanye affiliate Threads bersama Hermes agent (Nous Research).

## Fitur

- **Koleksi** — upload & susun foto produk, caption template, link affiliate.
- **Posting Tracker** — semua komentar yang sudah disebarkan agent, dengan link ke postingan & komentar.
- **Viral Hunting** — hasil hunting agent dengan insights (likes/komentar/repost/quotes).
- **Akun Hermes** — kelola akun Threads agent + batas harian per akun.
- **Agent API** — REST API dengan API key untuk Hermes agent (polling task, lapor hasil).

## Menjalankan

```bash
pnpm install
cp .env.example .env   # lalu isi AGENT_API_KEY dengan string acak
pnpm db:migrate        # pertama kali saja
pnpm dev               # buka http://localhost:3000
```

## Menghubungkan Hermes agent

Lihat `docs/hermes-agent-brief.md` — serahkan brief itu sebagai instruksi untuk Hermes agent beserta nilai `AGENT_API_KEY` dari `.env`.

## Testing

```bash
pnpm test          # unit tests (Vitest)
pnpm agent:mock    # simulasi satu siklus agent (butuh `pnpm dev` berjalan)
```
```

- [ ] **Step 3: Final check**

```bash
pnpm test
```

Expected: semua test PASS.

- [ ] **Step 4: Commit**

```bash
git add docs/hermes-agent-brief.md README.md
git commit -m "docs: add Hermes agent brief and project README"
```

---

## Self-Review Notes (untuk pelaksana)

1. **Spec coverage check** — semua bagian spec terpetakan: arsitektur (Task 1), data model (Task 2), pure logic (Task 3-4), auth (Task 5), semua 6 endpoint agent (Task 6-10), foto (Task 11), shell (Task 12), internal API + 5 halaman (Task 13-19), mock + smoke test (Task 20), Hermes kit (Task 21).
2. **Konsistensi nama** — `fetchAndAssignTasks`, `claimTask`, `failTask`, `reportPosting`, `reportHunt`, `logActivity`, `verifyAgentAuth`, `generateTasks`, `pickAccount`, `isStaleAssigned`, `createTestDb`, `PhotoItem`, `CollectionValues` dipakai konsisten antar task.
3. **Dua hal yang perlu diwaspadai pelaksana:**
   - Jika `create-next-app` scaffold memakai folder `lib/` (bukan `src/lib/`) karena flag `--no-src-dir`, samakan path alias sesuai struktur yang dihasilkan — yang penting konsisten dengan `@/`.
   - shadcn `Badge` tidak selalu menerima prop `asChild`; bila TS error pada `<Badge asChild>` (Task 17), ganti dengan `<Link className={...}>` memakai class badge manual via `cn()`.
