import path from 'node:path'
import { Pool } from 'pg'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { drizzle as drizzleNodePg } from 'drizzle-orm/node-postgres'
import { migrate as migrateNodePg } from 'drizzle-orm/node-postgres/migrator'
import { PGlite } from '@electric-sql/pglite'
import type { PgliteDatabase } from 'drizzle-orm/pglite'
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite'
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator'
import * as schema from './schema'
import { acquireDbLock, lockConflictMessage } from '@/lib/db-lock'
import { pgliteDirectory } from '@/lib/pglite-directory'

const MIGRATIONS_DIR = path.join(process.cwd(), 'drizzle')

export type Db = NodePgDatabase<typeof schema> | PgliteDatabase<typeof schema> | null
export type DbConnection = NodePgDatabase<typeof schema> | PgliteDatabase<typeof schema>

async function createDb(): Promise<Db> {
  // Skip database initialization during build time (Next.js build phase)
  if (process.env.NEXT_PHASE === 'phase-production-build') {
    console.log('[db] Skipping initialization during build - will init at runtime')
    return null
  }

  const databaseUrl = process.env.DATABASE_URL?.trim()
  if (!databaseUrl && process.env.NODE_ENV === 'production') {
    throw new Error('DATABASE_URL wajib dikonfigurasi di produksi — PGlite hanya untuk lokal')
  }
  if (databaseUrl) {
    // Production: real PostgreSQL via DATABASE_URL
    const pool = new Pool({ connectionString: databaseUrl })
    const db = drizzleNodePg(pool, { schema })
    await migrateNodePg(db, { migrationsFolder: MIGRATIONS_DIR })
    return db
  }

  // Local dev: embedded Postgres (PGlite), persisted under data/pg.
  // PGlite is in-process: two processes on one data dir corrupt it. The
  // globalThis singleton (below) only covers two instances in ONE process, so
  // claim a cross-process lock before opening — refuse rather than corrupt.
  const pgDir = pgliteDirectory(process.cwd(), process.env.PGLITE_DATA_DIR)
  const lock = acquireDbLock(pgDir, 'dev server / skrip')
  if (!lock.acquired) {
    throw new Error(lockConflictMessage(lock, pgDir))
  }

  const client = new PGlite(pgDir)
  globalForDb.pgliteClient = client
  const db = drizzlePglite(client, { schema })
  await migratePglite(db, { migrationsFolder: MIGRATIONS_DIR })
  return db
}

// Next.js dev mode can evaluate this module in more than one server runtime
// (RSC pages vs API route handlers), which would create multiple PGlite
// instances on the same data dir — separate caches that don't see each
// other's writes, and concurrent opens are the documented corruption trigger.
// Caching the PROMISE on globalThis guarantees a single createDb() call per
// process even when requests race during cold start.
const globalForDb = globalThis as unknown as {
  dbPromise?: Promise<Db>
  pgliteClient?: PGlite
}

/** Subscribe using the already-owned local runtime, never a second data/pg instance. */
export async function listenLocalDatabase(channel: string, callback: (payload: string) => void) {
  await ensureInitialized()
  if (!globalForDb.pgliteClient) throw new Error('Local database listener unavailable; restart development server')
  return globalForDb.pgliteClient.listen(channel, callback)
}

function ensureInitialized(): Promise<Db> {
  globalForDb.dbPromise ??= createDb().catch((err) => {
    // Drop the failed promise so a later request can retry initialization
    // instead of being bricked for the lifetime of the process.
    globalForDb.dbPromise = undefined
    console.error('[db] initialization failed:', err)
    throw err
  })
  return globalForDb.dbPromise
}

/**
 * Get database instance for executing queries like select(), insert(), update().
 * During build (NEXT_PHASE): returns null (expected, skips migrations)
 * At runtime with DATABASE_URL: returns NodePgDatabase connection
 * Local runtime without DATABASE_URL: returns PGlite; production rejects fallback.
 * Initialization failure: logs and returns null; getDbOrThrow rejects.
 */
export async function getDb(): Promise<Db> {
  try {
    const db = await ensureInitialized()
    if (db === null && process.env.NEXT_PHASE !== 'phase-production-build') {
      throw new Error('Database not initialized - ensure DATABASE_URL is set in production environment')
    }
    return db
  } catch (err) {
    // A failed connection used to be swallowed here: getDb() returned null, the
    // app kept serving requests, and the only trace was one log line nobody read.
    // That is how a production app silently fell back to PGlite (data wiped on
    // every redeploy) while every endpoint still answered 200.
    //
    // The banner below does not change behaviour — it makes the failure LOUD.
    // `databaseUrl` is logged as a host-only summary so credentials never land
    // in the log.
    const cause = err instanceof Error ? err.message : String(err)
    const target = summarizeDatabaseUrl(process.env.DATABASE_URL)
    console.error(
      [
        '',
        '='.repeat(70),
        '[db] DATABASE CONNECTION FAILED',
        `  target : ${target}`,
        `  cause  : ${cause}`,
        `  effect : queries will fail; the app is NOT persisting data`,
        '='.repeat(70),
        '',
      ].join('\n'),
    )
    console.error('[db] getDb() failed:', err)
    return null
  }
}

/**
 * Host-only summary of DATABASE_URL for log output. Credentials are stripped —
 * logs are not a safe place for a connection string.
 */
export function summarizeDatabaseUrl(url: string | undefined): string {
  if (!url) return '(DATABASE_URL tidak di-set)'
  try {
    const parsed = new URL(url)
    return `${parsed.protocol}//${parsed.hostname}:${parsed.port || '5432'}${parsed.pathname}`
  } catch {
    return '(DATABASE_URL tidak valid)'
  }
}

/**
 * Get database connection with explicit typing to avoid any casts.
 */
async function createValidDb(): Promise<DbConnection> {
  const rawDb = await getDb()
  if (!rawDb) {
    throw new Error('Database connection unavailable - ensure DATABASE_URL is configured in production')
  }

  if (typeof rawDb.select === 'function') {
    // It's a valid NodePgDatabase or PgliteDatabase connection
    return rawDb as unknown as DbConnection
  }

  throw new Error('Invalid database instance')
}

export async function getDbOrThrow(): Promise<DbConnection> {
  return createValidDb()
}

export type DbType = Awaited<ReturnType<typeof getDb>>
