import Link from 'next/link'
import { desc, eq, gte } from 'drizzle-orm'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { ResetTaskButton } from '@/components/reset-task-button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { getDb } from '@/db'
import { accounts, collections, postings, tasks } from '@/db/schema'
import { formatCount, formatDateTime } from '@/lib/format'

export const dynamic = 'force-dynamic'

function startOfTodayIso(): string {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  return start.toISOString()
}

/** Local-day range [start, end) for a YYYY-MM-DD string, as ISO timestamps. */
function dayRangeIso(dateStr: string): { startIso: string; endIso: string } {
  const start = new Date(`${dateStr}T00:00:00`)
  start.setHours(0, 0, 0, 0)
  const end = new Date(start)
  end.setDate(end.getDate() + 1)
  return { startIso: start.toISOString(), endIso: end.toISOString() }
}

function trackerHref(params: { collection?: string; account?: string; date?: string }): string {
  const sp = new URLSearchParams()
  if (params.collection) sp.set('collection', params.collection)
  if (params.account) sp.set('account', params.account)
  if (params.date) sp.set('date', params.date)
  const qs = sp.toString()
  return qs ? `/tracker?${qs}` : '/tracker'
}

export default async function TrackerPage({
  searchParams,
}: {
  searchParams: Promise<{ collection?: string; account?: string; date?: string }>
}) {
  const { collection: collectionFilter, account: accountFilter, date: rawDate } = await searchParams
  const dateFilter = rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : undefined

  const db = await getDb()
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
  let visible = collectionFilter ? allPostings.filter((p) => p.collectionId === collectionFilter) : allPostings
  if (accountFilter) visible = visible.filter((p) => p.accountId === accountFilter)
  if (dateFilter) {
    const { startIso, endIso } = dayRangeIso(dateFilter)
    visible = visible.filter((p) => p.postedAt >= startIso && p.postedAt < endIso)
  }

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
            <Link href={trackerHref({ account: accountFilter, date: dateFilter })}>Semua</Link>
          </Badge>
          {collectionRows.map((c) => (
            <Badge
              key={c.id}
              variant={collectionFilter === c.id ? 'default' : 'outline'}
              className="cursor-pointer"
              asChild
            >
              <Link href={trackerHref({ collection: c.id, account: accountFilter, date: dateFilter })}>{c.name}</Link>
            </Badge>
          ))}
        </div>
      )}

      {accountRows.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <Badge variant={!accountFilter ? 'default' : 'outline'} className="cursor-pointer" asChild>
            <Link href={trackerHref({ collection: collectionFilter, date: dateFilter })}>Semua akun</Link>
          </Badge>
          {accountRows.map((a) => (
            <Badge
              key={a.id}
              variant={accountFilter === a.id ? 'default' : 'outline'}
              className="cursor-pointer"
              asChild
            >
              <Link href={trackerHref({ collection: collectionFilter, account: a.id, date: dateFilter })}>
                @{a.username}
              </Link>
            </Badge>
          ))}
        </div>
      )}

      <form method="get" className="flex items-center gap-2">
        {collectionFilter && <input type="hidden" name="collection" value={collectionFilter} />}
        {accountFilter && <input type="hidden" name="account" value={accountFilter} />}
        <Input type="date" name="date" defaultValue={dateFilter ?? ''} className="w-auto" />
        <Button type="submit" variant="secondary" size="sm">
          Filter tanggal
        </Button>
        {dateFilter && (
          <Link
            href={trackerHref({ collection: collectionFilter, account: accountFilter })}
            className="text-sm text-primary underline-offset-2 hover:underline"
          >
            Hapus filter tanggal
          </Link>
        )}
      </form>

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
                  <TableHead>Caption</TableHead>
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
                      <details>
                        <summary className="max-w-[220px] cursor-pointer truncate">{p.captionUsed}</summary>
                        <p className="mt-1 max-w-[320px] whitespace-pre-wrap text-sm">{p.captionUsed}</p>
                      </details>
                    </TableCell>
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
                  <TableHead>Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {failedTasks.slice(0, 10).map((t) => (
                  <TableRow key={t.id}>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                      {t.completedAt ? formatDateTime(t.completedAt) : '—'}
                    </TableCell>
                    <TableCell className="text-sm">
                      <span className="flex items-center gap-2">
                        <Badge variant="destructive">Gagal</Badge>
                        {t.failureReason ?? '—'}
                      </span>
                    </TableCell>
                    <TableCell>
                      <ResetTaskButton taskId={t.id} />
                    </TableCell>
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
