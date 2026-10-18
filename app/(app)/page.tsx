import Link from 'next/link'
import { and, desc, eq, exists, gte, inArray } from 'drizzle-orm'
import { Button } from '@/components/ui/button'
import { OverviewCards, type OverviewStats } from '@/components/overview-cards'
import { PostingsChart, type DailyPosting } from '@/components/postings-chart'
import { PostingsTable, type PostingRow } from '@/components/postings-table'
import { getDb } from '@/db'
import { accounts, contentProducts, contents, postings, tasks } from '@/db/schema'
import { POSTABLE_JENIS } from '@/lib/task-generation'
import { isAgentOnline, lastHeartbeatAt } from '@/lib/heartbeat'
import { businessDayKey, daysAgoIso, startOfTodayIso } from '@/lib/day-window'
import { timeAgo } from '@/lib/format'
import { requirePageAccess } from '@/lib/page-access'

export const dynamic = 'force-dynamic'

export default async function OverviewPage() {
  await requirePageAccess('overview')
  const db = await getDb()
  if (!db) return <div className="text-destructive">Database not available</div>

  const [todayRows, allPostings, postableContents, activeAccounts, pendingTasks, recentRows, last90, accountRows, heartbeat] =
    await Promise.all([
      db.select().from(postings).where(gte(postings.postedAt, startOfTodayIso())),
      db.select().from(postings),
      // Content the agent can actually spread: single photo / carousel with at
      // least one product (same eligibility rule as lib/task-generation.ts).
      db
        .select({ id: contents.id })
        .from(contents)
        .where(
          and(
            inArray(contents.jenis, POSTABLE_JENIS),
            exists(db.select().from(contentProducts).where(eq(contentProducts.contentId, contents.id))),
          ),
        ),
      db.select().from(accounts).where(eq(accounts.status, 'active')),
      db.select().from(tasks).where(eq(tasks.status, 'pending')),
      db
        .select()
        .from(postings)
        .orderBy(desc(postings.postedAt))
        .limit(50),
      // One query for the last 90 days feeds both the weekly trend and the
      // daily series.
      db.select().from(postings).where(gte(postings.postedAt, daysAgoIso(90))),
      db.select().from(accounts),
      lastHeartbeatAt(db),
    ])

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

  // Daily series for the last 90 days, zero-filled. Day keys are WIB calendar
  // dates (see lib/day-window.ts) so posts near midnight land on the day the
  // team actually worked — UTC slicing would shift them a day.
  const byDay = new Map<string, number>()
  for (const p of last90) {
    const day = businessDayKey(p.postedAt)
    byDay.set(day, (byDay.get(day) ?? 0) + 1)
  }
  const chartData: DailyPosting[] = []
  for (let i = 90; i >= 0; i -= 1) {
    const key = businessDayKey(daysAgoIso(i))
    chartData.push({ date: key, comments: byDay.get(key) ?? 0 })
  }

  const accountById = new Map(accountRows.map((a: typeof accounts.$inferSelect) => [a.id, a.username]))
  const tableRows: PostingRow[] = recentRows.map((p: typeof postings.$inferSelect) => ({
    id: p.id,
    captionUsed: p.captionUsed,
    accountUsername: accountById.get(p.accountId) ?? '?',
    targetPostUrl: p.targetPostUrl,
    commentPermalink: p.commentPermalink,
    postedAt: p.postedAt,
  }))

  const online = isAgentOnline(heartbeat)

  const stats: OverviewStats = {
    todayPostings: todayRows.length,
    weekDelta,
    totalPostings: allPostings.length,
    postableContents: postableContents.length,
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
          <Link href="/auto-comment">Lihat auto comment</Link>
        </Button>
      </div>
    </div>
  )
}
