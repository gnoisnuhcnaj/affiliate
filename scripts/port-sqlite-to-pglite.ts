/**
 * One-shot port of local SQLite data (data/app.db) into the local PGlite store (data/pg).
 * ALREADY RUN on this machine — kept in the repo for reference / re-runs from backup.
 *
 * Usage: pnpm tsx scripts/port-sqlite-to-pglite.ts
 * Requires better-sqlite3 temporarily if re-running (it was removed from deps):
 *   pnpm add -D better-sqlite3 && pnpm tsx scripts/port-sqlite-to-pglite.ts && pnpm remove better-sqlite3
 *
 * Idempotent: skips if the target contents table already has rows.
 *
 * NOTE (ADR-0012): collections are gone. Collection rows are skipped, and a
 * task's collection_id is carried over as content_id by picking the first
 * photo of that collection — legacy tasks with no photo stay NULL.
 */
import Database from 'better-sqlite3'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import { getTableColumns, type Table } from 'drizzle-orm'
import path from 'node:path'
import * as schema from '../db/schema'

/** SQLite SELECT * returns snake_case keys; drizzle .values() wants the schema's camelCase keys. */
function mapRows<T extends Table>(table: T, rows: Record<string, unknown>[]): Array<Record<string, unknown>> {
  const columns = getTableColumns(table)
  return rows.map((row) => {
    const mapped: Record<string, unknown> = {}
    for (const [key, column] of Object.entries(columns)) {
      mapped[key] = row[column.name]
    }
    return mapped
  })
}

async function main() {
  const sqlitePath = path.join(process.cwd(), 'data', 'app.db')
  const sqlite = new Database(sqlitePath, { readonly: true })

  const client = new PGlite(path.join(process.cwd(), 'data', 'pg'))
  const db = drizzle(client, { schema })
  await migrate(db, { migrationsFolder: path.join(process.cwd(), 'drizzle') })

  const existingRows = await db.select({ id: schema.contents.id }).from(schema.contents)
  if (existingRows.length > 0) {
    console.log('Target sudah berisi data — port dilewati.')
    await client.close()
    sqlite.close()
    return
  }

  // FK-safe order
  // Legacy tasks reference a collection; resolve it to the first photo of that
  // collection so the task still points at a Content (ADR-0012).
  const taskRows = sqlite.prepare('SELECT * FROM tasks').all() as Array<Record<string, unknown>>
  const contentIdByCollection = new Map<string, string>()
  for (const join of sqlite.prepare('SELECT * FROM collection_photos ORDER BY position ASC').all() as Array<Record<string, unknown>>) {
    const collectionId = join.collection_id as string
    const contentId = join.photo_id as string
    if (!contentIdByCollection.has(collectionId)) contentIdByCollection.set(collectionId, contentId)
  }
  for (const row of taskRows) {
    row.content_id = (row.collection_id ? contentIdByCollection.get(row.collection_id as string) : null) ?? null
    delete row.collection_id
  }

  const jobs: Array<{ table: Table; rows: Record<string, unknown>[] }> = [
    { table: schema.contents, rows: sqlite.prepare('SELECT * FROM photos').all() },
    { table: schema.accounts, rows: sqlite.prepare('SELECT * FROM accounts').all() },
    { table: schema.hunts, rows: sqlite.prepare('SELECT * FROM hunts').all() },
    { table: schema.huntMetrics, rows: sqlite.prepare('SELECT * FROM hunt_metrics').all() },
    { table: schema.tasks, rows: taskRows },
    { table: schema.postings, rows: sqlite.prepare('SELECT * FROM postings').all() },
    { table: schema.activityLog, rows: sqlite.prepare('SELECT * FROM activity_log').all() },
  ]

  for (const { table, rows } of jobs) {
    if (rows.length === 0) continue
    await db.insert(table).values(mapRows(table, rows) as never)
    console.log(`ported ${rows.length} rows -> ${(table as { _?: { name?: string } })._?.name ?? table.constructor.name}`)
  }

  const counts = {
    contents: (await db.select().from(schema.contents)).length,
    tasks: (await db.select().from(schema.tasks)).length,
  }
  console.log('Port selesai:', JSON.stringify(counts))
  await client.close()
  sqlite.close()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
