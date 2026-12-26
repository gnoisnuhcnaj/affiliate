import 'server-only'
import { and, gte, inArray, ne } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { unggahanMetrics, unggahans } from '@/db/schema'
import { pickCheckpoints, type MeasuredPost } from './performance'

/** Long enough for a month of measurements plus the posts they are compared with. */
const HISTORY_MS = 180 * 24 * 60 * 60_000

/** Every recent Unggahan with its numbers at day 1, 3, 7 and 30. */
export async function listMeasuredPosts(db: DbConnection, now = Date.now()): Promise<MeasuredPost[]> {
  const posts = await db
    .select({
      id: unggahans.id,
      platform: unggahans.platform,
      accountId: unggahans.socialAccountId,
      uploadedAt: unggahans.uploadedAt,
    })
    .from(unggahans)
    .where(gte(unggahans.uploadedAt, new Date(now - HISTORY_MS).toISOString()))
  if (posts.length === 0) return []

  const snapshots = await db
    .select({
      unggahanId: unggahanMetrics.unggahanId,
      metrics: unggahanMetrics.metrics,
      measuredAt: unggahanMetrics.measuredAt,
    })
    .from(unggahanMetrics)
    .where(
      and(
        inArray(unggahanMetrics.unggahanId, posts.map((post) => post.id)),
        // A hand-typed sales figure repeats the views of an earlier reading; that is not a measurement.
        ne(unggahanMetrics.source, 'manual'),
      ),
    )
  const byPost = Map.groupBy(snapshots, (snapshot) => snapshot.unggahanId)
  return posts.map((post) => ({
    ...post,
    checkpoints: pickCheckpoints(post.uploadedAt, byPost.get(post.id) ?? []),
  }))
}
