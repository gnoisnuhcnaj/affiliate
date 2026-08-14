import Link from 'next/link'
import { desc, eq, gte } from 'drizzle-orm'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { db } from '@/db'
import { accounts, collections, postings, tasks } from '@/db/schema'
import { formatCount, formatDateTime } from '@/lib/format'

export const dynamic = 'force-dynamic'

function startOfTodayIso(): string {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  return start.toISOString()
}

export default async function TrackerPage({
  searchParams,
}: {
  searchParams: Promise<{ collection?: string }>
}) {
  const { collection: collectionFilter } = await searchParams

  const allPostings = await db.select().from(postings).orderBy(desc(postings.postedAt))
  const collectionRows = await db.select().from(collections)
  const accountRows = await db.select().from(accounts)
  const failedTasks = await db
    .select()
    .from(tasks)
    .where(eq(tasks.status, 'failed'))
    .orderBy(desc(tasks.completedAt))
  const todayCount = (
    await db.select().from(postings).where(gte(postings.postedAt, startOfTodayIso()))
  ).length

  const collectionById = new Map(collectionRows.map((c) => [c.id, c.name]))
  const accountById = new Map(accountRows.map((a) => [a.id, a.username]))
  const visible = collectionFilter ? allPostings.filter((p) => p.collectionId === collectionFilter) : allPostings

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Posting Tracker</h2>
        <p className="text-sm text-muted-foreground">Semua komentar affiliate yang sudah disebarkan agent.</p>
      </div>

      <div className="flex gap-4">
        <Card className="flex-1">
          <CardHeader className="pb-1">
            <CardTitle className="text-sm font-medium text-muted-foreground">Komentar hari ini</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold">{formatCount(todayCount)}</CardContent>
        </Card>
        <Card className="flex-1">
          <CardHeader className="pb-1">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total tersebar</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold">{formatCount(allPostings.length)}</CardContent>
        </Card>
        <Card className="flex-1">
          <CardHeader className="pb-1">
            <CardTitle className="text-sm font-medium text-muted-foreground">Task gagal</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold">{formatCount(failedTasks.length)}</CardContent>
        </Card>
      </div>

      {collectionRows.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <Badge variant={!collectionFilter ? 'default' : 'outline'} className="cursor-pointer" asChild>
            <Link href="/tracker">Semua</Link>
          </Badge>
          {collectionRows.map((c) => (
            <Badge
              key={c.id}
              variant={collectionFilter === c.id ? 'default' : 'outline'}
              className="cursor-pointer"
              asChild
            >
              <Link href={`/tracker?collection=${c.id}`}>{c.name}</Link>
            </Badge>
          ))}
        </div>
      )}

      <Card>
        <CardContent className="p-0">
          {visible.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">Belum ada komentar yang dilaporkan agent.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Waktu</TableHead>
                  <TableHead>Koleksi</TableHead>
                  <TableHead>Akun</TableHead>
                  <TableHead>Postingan target</TableHead>
                  <TableHead>Komentar</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{formatDateTime(p.postedAt)}</TableCell>
                    <TableCell>{collectionById.get(p.collectionId) ?? '—'}</TableCell>
                    <TableCell>@{accountById.get(p.accountId) ?? '—'}</TableCell>
                    <TableCell>
                      <a href={p.targetPostUrl} target="_blank" rel="noopener noreferrer" className="text-primary underline-offset-2 hover:underline">
                        Buka postingan ↗
                      </a>
                    </TableCell>
                    <TableCell>
                      <a href={p.commentPermalink} target="_blank" rel="noopener noreferrer" className="text-primary underline-offset-2 hover:underline">
                        Lihat komentar ↗
                      </a>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {failedTasks.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Task gagal terbaru</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Waktu</TableHead>
                  <TableHead>Alasan</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {failedTasks.slice(0, 10).map((t) => (
                  <TableRow key={t.id}>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                      {t.completedAt ? formatDateTime(t.completedAt) : '—'}
                    </TableCell>
                    <TableCell className="text-sm">{t.failureReason ?? '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
