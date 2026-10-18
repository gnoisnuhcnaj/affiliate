import { afterAll } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import * as schema from '@/db/schema'

/**
 * One PGlite runtime per test file, wiped between tests.
 *
 * Booting the PGlite WASM runtime costs ~750ms and the suite used to pay it
 * 181 times — once per `it()` block. Migrations are cheap by comparison
 * (~180ms), so the win is reusing the runtime, not skipping migrations.
 *
 * Each test file gets its own module registry (vitest `isolate: true`), so this
 * cache is per-file: no database is ever shared across files.
 */

type Row = Record<string, unknown>

async function boot() {
  const client = new PGlite()
  const db = drizzle(client, { schema })
  await migrate(db, { migrationsFolder: './drizzle' })
  return { client, db, baseline: await captureBaseline(client) }
}

type Handle = Awaited<ReturnType<typeof boot>>

/**
 * Rows the migrations themselves insert. A plain TRUNCATE would wipe these for
 * good — they are never re-created, since migrations run only once per file.
 */
async function captureBaseline(client: PGlite) {
  const tables = await client.query<{ table_schema: string; table_name: string }>(
    `select table_schema, table_name from information_schema.tables where table_schema in ('public', 'iam')`,
  )
  const seeded: { table: string; rows: Row[] }[] = []
  for (const { table_schema, table_name } of tables.rows) {
    const table = `"${table_schema}"."${table_name}"`
    const { rows } = await client.query<Row>(`select * from ${table}`)
    if (rows.length > 0) seeded.push({ table, rows })
  }
  return seeded
}

/** Restore the DB to its freshly-migrated state. ~0.1ms vs ~750ms for a reboot. */
async function reset({ client, baseline }: Handle) {
  await client.exec(`
    do $$ declare r record; begin
      for r in (select schemaname, tablename from pg_tables where schemaname in ('public', 'iam')) loop
        execute 'truncate table ' || quote_ident(r.schemaname) || '.' || quote_ident(r.tablename) || ' restart identity cascade';
      end loop;
    end $$;
  `)
  for (const { table, rows } of baseline) {
    for (const row of rows) {
      const columns = Object.keys(row)
      const target = columns.map((column) => `"${column}"`).join(', ')
      const values = columns.map((_, index) => `$${index + 1}`).join(', ')
      await client.query(
        `insert into ${table} (${target}) values (${values})`,
        columns.map((column) => row[column]),
      )
    }
  }
}

let booted: Promise<Handle> | undefined

export async function createTestDb() {
  booted ??= boot()
  const handle = await booted
  await reset(handle)
  return handle.db
}

/**
 * Vitest reuses worker processes across test files, so without this the closed
 * runtimes pile up: peak RSS grew from 1.16GB to 1.83GB in a measured run.
 */
afterAll(async () => {
  const handle = await booted
  booted = undefined
  await handle?.client.close()
})
