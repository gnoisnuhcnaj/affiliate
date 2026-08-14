import Link from 'next/link'
import { eq, gte, sql } from 'drizzle-orm'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { getDb } from '@/db'
import { accounts, collections, postings, tasks } from '@/db/schema'
import { isAgentOnline, lastHeartbeatAt } from '@/lib/heartbeat'
import { formatCount, timeAgo } from '@/lib/format'

export const dynamic = 'force-dynamic'

function startOfTodayIso(): string {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  return start.toISOString()
}

export default async function OverviewPage() {
  const db = await getDb()
  const [todayPostings, totalPostings, activeCollections, activeAccounts, pendingTasks] = await Promise.all([
    db.select().from(postings).where(gte(postings.postedAt, startOfTodayIso())),
    db.select().from(postings),
    db.select().from(collections).where(eq(collections.status, 'active')),
    db.select().from(accounts).where(eq(accounts.status, 'active')),
    db.select().from(tasks).where(eq(tasks.status, 'pending')),
  ])

  const perCollection = await db
    .select({ collectionId: postings.collectionId, count: sql<number>`count(*)` })
    .from(postings)
    .groupBy(postings.collectionId)
  const collectionRows = await db.select().from(collections)
  const nameById = new Map(collectionRows.map((c) => [c.id, c.name]))
  const spread = perCollection
    .map((r) => ({ name: nameById.get(r.collectionId) ?? '?', count: Number(r.count), id: r.collectionId }))
    .sort((a, b) => b.count - a.count)

  const heartbeat = await lastHeartbeatAt(db)
  const online = isAgentOnline(heartbeat)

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

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-sm font-medium text-muted-foreground">Komentar hari ini</CardTitle>
          </CardHeader>
          <CardContent className="text-3xl font-semibold">{formatCount(todayPostings.length)}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total tersebar</CardTitle>
          </CardHeader>
          <CardContent className="text-3xl font-semibold">{formatCount(totalPostings.length)}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-sm font-medium text-muted-foreground">Koleksi aktif</CardTitle>
          </CardHeader>
          <CardContent className="text-3xl font-semibold">{formatCount(activeCollections.length)}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-sm font-medium text-muted-foreground">Akun aktif</CardTitle>
          </CardHeader>
          <CardContent className="text-3xl font-semibold">{formatCount(activeAccounts.length)}</CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Sebaran per koleksi</CardTitle>
          </CardHeader>
          <CardContent>
            {spread.length === 0 ? (
              <p className="text-sm text-muted-foreground">Belum ada komentar tersebar.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {spread.map((s) => (
                  <li key={s.id}>
                    <Link href={`/tracker?collection=${s.id}`} className="flex items-center justify-between text-sm hover:underline">
                      <span>{s.name}</span>
                      <Badge variant="secondary">{formatCount(s.count)} komentar</Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Antrian tugas</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">
              {formatCount(pendingTasks.length)} task menunggu diambil agent.
            </p>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" asChild>
                <Link href="/hunting">Lihat hasil hunting</Link>
              </Button>
              <Button variant="outline" size="sm" asChild>
                <Link href="/tracker">Lihat tracker</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
