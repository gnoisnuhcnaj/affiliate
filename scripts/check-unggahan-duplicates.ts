/** Report-only preflight for migration 0040. No auto-migrate and no data writes. */
import { PGlite } from '@electric-sql/pglite'
import path from 'node:path'
import { acquireDbLock, lockConflictMessage, releaseDbLock } from '@/lib/db-lock'
import { existsSync } from 'node:fs'

const query = `SELECT content_id, platform, count(*)::int AS count,
  array_agg(id ORDER BY id) AS ids
  FROM unggahans GROUP BY content_id, platform HAVING count(*) > 1`

type Duplicate = { content_id: string; platform: string; count: number; ids: string[] }

async function main() {
  // Explicit local-only default. Production checks require their own authorization.
  if (process.env.DATABASE_URL || process.env.NODE_ENV === 'production') {
    throw new Error('Preflight ini hanya untuk database lokal; jangan arahkan ke produksi')
  }
  const directory = path.join(process.cwd(), 'data', 'pg')
  if (!existsSync(directory)) throw new Error('Database lokal belum ada; preflight tidak membuat database baru')
  const lock = acquireDbLock(directory, 'preflight Unggahan (read-only)')
  if (!lock.acquired) throw new Error(lockConflictMessage(lock, directory))
  let client: PGlite | undefined
  try {
    client = new PGlite(directory)
    const result = await client.query<Duplicate>(query)
    console.log(JSON.stringify(result.rows, null, 2))
    if (result.rows.length > 0) {
      console.error('Migration 0040 akan ditolak. Backup dan tinjau catatan duplikat; tidak ada data yang dihapus.')
      process.exitCode = 1
    }
  } finally {
    try {
      await client?.close()
    } finally {
      releaseDbLock(directory)
    }
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Preflight gagal')
  process.exitCode = 1
})
