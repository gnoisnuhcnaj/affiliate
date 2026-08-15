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

// Next.js dev mode can evaluate this module in more than one server runtime
// (RSC pages vs API route handlers), which would create multiple PGlite
// instances on the same data dir — separate caches that don't see each
// other's writes. globalThis keeps a single instance per process.
const globalForDb = globalThis as unknown as {
  dbPromise?: Promise<Awaited<ReturnType<typeof createDb>>>
}

const dbPromise = (globalForDb.dbPromise ??= createDb().catch((err) => {
  console.error('[db] startup failure (migrate/connect):', err)
  throw err
}))

/** Await this in every consumer instead of importing `db` directly. */
export async function getDb() {
  return dbPromise
}

export type Db = Awaited<ReturnType<typeof getDb>>
