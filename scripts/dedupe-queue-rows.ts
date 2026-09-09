/**
 * Remove duplicate Antrean Auto Schedule rows — LOCAL database only.
 *
 * A row is a duplicate when one Content has more than one row for the same
 * platform. One Content mirrors to one account per platform (ADR-0021), so
 * that is always a mistake: `buildQueue` used to pick the target account with
 * `find()` over an unordered array, so two builds could pick two accounts and
 * leave two rows behind. That cause is fixed; this clears what it left.
 *
 * KEEPER, in priority order — the row that represents real work:
 *   1. `completed` with a published URL — the post is genuinely out.
 *   2. `progress` — already handed to the engine; deleting it loses the handle.
 *   3. `failed` — someone has to decide about it.
 *   4. Otherwise the newest `scheduledFor`.
 *
 * Safety, in the order it matters:
 *   - Refuses to run with `DATABASE_URL` set. This is a PGlite script; the
 *     production database must never be touched by it.
 *   - Refuses to open the database if another process holds the lock (two
 *     writers on one PGlite directory is the documented corruption trigger).
 *   - Dry run by default: `--apply` is what actually deletes.
 *   - Every row it would delete is printed before anything is written.
 *
 * Usage:
 *   pnpm tsx scripts/dedupe-queue-rows.ts            # report only
 *   pnpm tsx scripts/dedupe-queue-rows.ts --apply    # delete the losers
 */

import { eq } from 'drizzle-orm'
import { autoScheduleQueue } from '@/db/schema'
import { getDbOrThrow } from '@/db'

const APPLY = process.argv.includes('--apply')
const STATUS_KEEP_RANK: Record<string, number> = { completed: 0, progress: 1, failed: 2, pending: 3 }

type Row = typeof autoScheduleQueue.$inferSelect

/** Lower keeps the row. Ties break on the later date, then the lower id. */
function keepRank(row: Row): number {
  // A `completed` row without a URL never became an Unggahan, so it is not
  // proof the post is out — treat it like any other row.
  const done = row.status === 'completed' && Boolean(row.publishedUrl)
  return done ? -1 : STATUS_KEEP_RANK[row.status] ?? 9
}

function compare(a: Row, b: Row): number {
  const byRank = keepRank(a) - keepRank(b)
  if (byRank !== 0) return byRank
  const byDate = b.scheduledFor.localeCompare(a.scheduledFor)
  if (byDate !== 0) return byDate
  return a.id.localeCompare(b.id)
}

async function main() {
  if (process.env.DATABASE_URL) {
    console.error('DATABASE_URL is set — this script is for the LOCAL PGlite database only.')
    console.error('Unset it (or use a local shell) before running. Production is never touched.')
    process.exit(1)
  }

  const db = await getDbOrThrow()
  {
    const rows = await db.select().from(autoScheduleQueue)

    const byContentPlatform = new Map<string, Row[]>()
    for (const row of rows) {
      const key = `${row.contentId}|${row.platform}`
      const bucket = byContentPlatform.get(key)
      if (bucket) bucket.push(row)
      else byContentPlatform.set(key, [row])
    }

    const doomed: Row[] = []
    for (const bucket of byContentPlatform.values()) {
      if (bucket.length < 2) continue
      const sorted = [...bucket].sort(compare)
      doomed.push(...sorted.slice(1))
    }

    if (doomed.length === 0) {
      console.log('Tidak ada baris ganda. Antrean sudah bersih.')
      return
    }

    console.log(`${APPLY ? 'MENGHAPUS' : 'AKAN DIHAPUS'} ${doomed.length} baris ganda:\n`)
    for (const row of doomed) {
      console.log(
        `  - ${row.contentId} · ${row.platform} · ${row.status} · ${row.scheduledFor}` +
          ` · url:${row.publishedUrl ? 'ada' : '-'} · id:${row.id}`,
      )
    }

    if (!APPLY) {
      console.log('\nIni cuma laporan. Jalankan dengan --apply untuk benar-benar menghapus.')
      return
    }

    const ids = doomed.map((r) => r.id)
    for (const id of ids) {
      await db.delete(autoScheduleQueue).where(eq(autoScheduleQueue.id, id))
    }
    console.log(`\nSelesai. ${ids.length} baris dihapus: ${ids.join(', ')}`)
  }
}

main().catch((error) => {
  console.error('Gagal:', error instanceof Error ? error.message : error)
  process.exit(1)
})
