import Link from 'next/link'
import { desc, eq, gte, sql } from 'drizzle-orm'
import { Button } from '@/components/ui/button'
import { OverviewCards, type OverviewStats } from '@/components/overview-cards'
import { PostingsChart, type DailyPosting } from '@/components/postings-chart'
import { PostingsTable, type PostingRow } from '@/components/postings-table'
import { getDb } from '@/db'
import { accounts, collections, postings, tasks } from '@/db/schema'
import { isAgentOnline, lastHeartbeatAt } from '@/lib/heartbeat'
import { timeAgo } from '@/lib/format'

export const dynamic = 'force-dynamic'

function startOfTodayIso(): string {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  return start.toISOString()
}

function daysAgoIso(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() - days)
  d.setHours(0, 0, 0, 0)
  return d.toISOString()
}

export default async function OverviewPage() {
  const db = await getDb()
  if (!db) return <div className="text-destructive">Database not available</div>

  const [todayRows, allPostings, activeCollections, activeAccounts, pendingTasks, recentRows, perCollection] =
    await Promise.all([
      db.select().from(postings).where(gte(postings.postedAt, startOfTodayIso())),
      db.select().from(postings),
      db.select().from(collections).where(eq(collections.status, 'active')),
      db.select().from(accounts).where(eq(accounts.status, 'active')),
      db.select().from(tasks).where(eq(tasks.status, 'pending')),
      db
        .select()
        .from(postings)
        .orderBy(desc(postings.postedAt))
        .limit(50),
      db
        .select({ collectionId: postings.collectionId, count: sql<number>`count(*)` })
        .from(postings)
        .groupBy(postings.collectionId),
    ])

  const collectionRows = await db.select().from(collections)
  const nameById = new Map(collectionRows.map((c: typeof collections.$inferSelect) => [c.id, c.name]))
  const sorted = perCollection.sort((a: { collectionId: string; count: number | string }, b: { collectionId: string; count: number | string }) => Number(b.count) - Number(a.count))
  const topCollection = sorted.length > 0 ? sorted[0] : undefined

  // One query for the last 90 days feeds both the weekly trend and the daily series.
  const last90 = await db.select().from(postings).where(gte(postings.postedAt, daysAgoIso(90)))

  // Weekly trend: comments posted this week vs the previous week.
  const weekBoundary = daysAgoIso(7)
  const twoWeeksAgo = daysAgoIso(14)
  let thisWeek = 0
  let lastWeek = 0
  for (const p of last90) {
    if (p.postedAt >= weekBoundary) thisWeek += 1
    else if (p.postedAt >= twoWeeksAgo) lastWeek += 1
  }
  const weekDelta = lastWeek === 0 ? null : Math.round(((thisWeek - lastWeek) / lastWeek) * 100)

  // Daily series for the last 90 days, zero-filled.
  const byDay = new Map<string, number>()
  for (const p of last90) {
    const day = p.postedAt.slice(0, 10)
    byDay.set(day, (byDay.get(day) ?? 0) + 1)
  }
  const chartData: DailyPosting[] = []
  for (let i = 90; i >= 0; i -= 1) {
    const d = new Date()
    d.setDate(d.getDate() - i)
    const key = d.toISOString().slice(0, 10)
    chartData.push({ date: key, comments: byDay.get(key) ?? 0 })
  }

  const accountById = new Map((await db.select().from(accounts)).map((a: typeof accounts.$inferSelect) => [a.id, a.username]))
  const tableRows: PostingRow[] = recentRows.map((p: typeof postings.$inferSelect) => ({
    id: p.id,
    captionUsed: p.captionUsed,
    accountUsername: accountById.get(p.accountId) ?? '?',
    targetPostUrl: p.targetPostUrl,
    commentPermalink: p.commentPermalink,
    postedAt: p.postedAt,
  }))

  const heartbeat = await lastHeartbeatAt(db)
  const online = isAgentOnline(heartbeat)

  const stats: OverviewStats = {
    todayPostings: todayRows.length,
    weekDelta,
    totalPostings: allPostings.length,
    activeCollections: activeCollections.length,
    topCollectionName: (topCollection && nameById.get((topCollection as { collectionId: string }).collectionId)) ?? null,
    activeAccounts: activeAccounts.length,
    pendingTasks: pendingTasks.length,
  }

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

      <OverviewCards stats={stats} />
      <PostingsChart data={chartData} />
      <PostingsTable postings={tableRows} />

      <div className="flex gap-2">
        <Button variant="outline" size="sm" asChild>
          <Link href="/hunting">Lihat hasil hunting</Link>
        </Button>
        <Button variant="outline" size="sm" asChild>
          <Link href="/tracker">Lihat tracker</Link>
        </Button>
      </div>
    </div>
  )
}
