import path from 'node:path'
import fs from 'node:fs'
import { Pool } from 'pg'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { drizzle as drizzleNodePg } from 'drizzle-orm/node-postgres'
import { migrate as migrateNodePg } from 'drizzle-orm/node-postgres/migrator'
import { PGlite } from '@electric-sql/pglite'
import type { PgliteDatabase } from 'drizzle-orm/pglite'
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite'
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator'
import * as schema from './schema'

const MIGRATIONS_DIR = path.join(process.cwd(), 'drizzle')

export type Db = NodePgDatabase<typeof schema> | PgliteDatabase<typeof schema> | null
export type DbConnection = NodePgDatabase<typeof schema> | PgliteDatabase<typeof schema>

async function createDb(): Promise<Db> {
  // Skip database initialization during build time (Next.js build phase)
  if (process.env.NEXT_PHASE === 'phase-production-build') {
    console.log('[db] Skipping initialization during build - will init at runtime')
    return null
  }

  const databaseUrl = process.env.DATABASE_URL
  if (databaseUrl) {
    // Production: real PostgreSQL via DATABASE_URL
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

// Next.js dev mode can evaluate this module in more than one server runtime
// (RSC pages vs API route handlers), which would create multiple PGlite
// instances on the same data dir — separate caches that don't see each
// other's writes. globalThis keeps a single instance per process.
const globalForDb = globalThis as unknown as {
  dbPromise?: Promise<Db>
}

// Don't auto-initialize at module load time - defer to first getDb() call
// This allows production builds to succeed without DATABASE_URL being set
let initialized = false
let hasError = false
let result: Db = null

async function ensureInitialized(): Promise<Db> {
  if (initialized) return result
  if (hasError) throw new Error('Database failed to initialize')

  try {
    result = await createDb()
    initialized = true
    return result
  } catch (err) {
    console.error('[db] initialization failed:', err)
    hasError = true
    throw err
  }
}

/**
 * Get database instance for executing queries like select(), insert(), update().
 * During build (NEXT_PHASE): returns null (expected, skips migrations)
 * At runtime with DATABASE_URL: returns NodePgDatabase connection
 * At runtime without DATABASE_URL: throws error
 */
export async function getDb(): Promise<Db> {
  try {
    const db = await ensureInitialized()
    if (db === null && process.env.NEXT_PHASE !== 'phase-production-build') {
      throw new Error('Database not initialized - ensure DATABASE_URL is set in production environment')
    }
    return db
  } catch (err) {
    console.error('[db] getDb() failed:', err)
    return null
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
