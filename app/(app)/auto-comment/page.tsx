import Link from 'next/link'
import { MobileNavigationTitle } from '@/components/mobile-navigation'
import { desc, eq, gte } from 'drizzle-orm'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { PostingsChart, type DailyPosting } from '@/components/postings-chart'
import { ResetTaskButton } from '@/components/reset-task-button'
import { DateFilter } from '@/components/date-filter'
import { TrackerKanban } from '@/components/tracker-kanban'
import { requirePageAccess } from '@/lib/page-access'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { getDb } from '@/db'
import { accounts, contents, hunts, postings, tasks } from '@/db/schema'
import { formatCount, formatDateTime } from '@/lib/format'
import { encodedMediaKey } from '@/lib/media-object-key'
import { normalizeAccountStatus } from '@/lib/api-postings'
import { trackerHref, type TrackerAccount } from '@/lib/tracker'
import { businessDayKey, daysAgoIso, startOfTodayIso } from '@/lib/day-window'
import { METRIC_KEYS } from '@/db/schema'

export const dynamic = 'force-dynamic'

type Posting = typeof postings.$inferSelect

/**
 * Business-day span [startIso, endIso) for an inclusive YYYY-MM-DD date range.
 * Boundaries are pinned to WIB midnight — the window a user picks in the date
 * picker must not shift with the server's timezone.
 */
function rangeFilterIso(fromStr: string, toStr: string): { startIso: string; endIso: string } {
  const start = new Date(`${fromStr}T00:00:00+07:00`)
  const endExclusive = new Date(`${toStr}T00:00:00+07:00`)
  endExclusive.setUTCDate(endExclusive.getUTCDate() + 1)
  return { startIso: start.toISOString(), endIso: endExclusive.toISOString() }
}

/** Indonesian per-metric column headers — one column per metric for analysis. */
const METRIC_HEADERS: Record<(typeof METRIC_KEYS)[number], string> = {
  likes: 'Suka',
  replies: 'Balasan',
  reposts: 'Repost',
  quotes: 'Kutipan',
}

/** Target-post link; plain fallback text for rows reported before snapshots existed. */
function TargetLink({ posting }: { posting: Posting }) {
  return (
    <a
      href={posting.targetPostUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="text-primary underline-offset-2 hover:underline"
    >
      Buka postingan ↗
    </a>
  )
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

export default async function TrackerPage({
  searchParams,
}: {
  searchParams: Promise<{ account?: string; from?: string; to?: string; view?: string }>
}) {
  await requirePageAccess('/auto-comment')
  const { account: accountFilter, from: rawFrom, to: rawTo, view: rawView } = await searchParams
  const fromFilter = rawFrom && DAY_RE.test(rawFrom) ? rawFrom : undefined
  // A range needs a start; a missing end falls back to the start (single-day filter).
  const toFilter = fromFilter ? (rawTo && DAY_RE.test(rawTo) ? rawTo : fromFilter) : undefined
  const view = rawView === 'kanban' ? 'kanban' : 'table'

  const db = await getDb()
  if (!db) return <div className="text-destructive">Database not available</div>

  // All five queries only need `db`, so they run concurrently instead of
  // queueing five round-trips before the tracker can render.
  const [allPostings, accountRows, taskRows, failedTasks, todayRows] = await Promise.all([
    db.select().from(postings).orderBy(desc(postings.postedAt)),
    db.select().from(accounts),
    // Posting → the Content it spread, through its task (ADR-0012). Kept as a
    // lookup so the posting rows themselves keep their plain shape.
    db
      .select({ id: tasks.id, contentCode: contents.contentCode })
      .from(tasks)
      .leftJoin(contents, eq(tasks.contentId, contents.id)),
    db
      .select({ task: tasks, huntPostUrl: hunts.postUrl, huntAuthor: hunts.authorUsername, contentCode: contents.contentCode })
      .from(tasks)
      .leftJoin(hunts, eq(tasks.huntId, hunts.id))
      .leftJoin(contents, eq(tasks.contentId, contents.id))
      .where(eq(tasks.status, 'failed'))
      .orderBy(desc(tasks.completedAt)),
    db.select().from(postings).where(gte(postings.postedAt, startOfTodayIso())),
  ])
  const contentCodeByTaskId = new Map(taskRows.map((r) => [r.id, r.contentCode]))
  const todayCount = todayRows.length

  const accountUsernameById: Record<string, string> = {}
  for (const a of accountRows) {
    accountUsernameById[a.id] = a.username
  }
  // Unfiltered totals for the kanban column headers (spec: "jumlah total postingnya").
  const postingCountByAccount: Record<string, number> = {}
  for (const p of allPostings) {
    postingCountByAccount[p.accountId] = (postingCountByAccount[p.accountId] ?? 0) + 1
  }

  let finalVisible = accountFilter
    ? (allPostings as typeof postings.$inferSelect[]).filter((p) => p.accountId === accountFilter)
    : (allPostings as typeof postings.$inferSelect[])
  if (fromFilter && toFilter) {
    const { startIso, endIso } = rangeFilterIso(fromFilter, toFilter)
    finalVisible = (finalVisible as typeof postings.$inferSelect[]).filter((p) => p.postedAt >= startIso && p.postedAt < endIso)
  }

  // Daily series for the chart: zero-filled per day. With a date filter the
  // series follows the filter window; otherwise the last 14 days. Day bucketing
  // uses WIB calendar dates (postedAt is stored in UTC — a WIB post at 00:30
  // belongs to the WIB day, not the UTC one).
  const byDay = new Map<string, number>()
  for (const p of finalVisible as typeof postings.$inferSelect[]) {
    const day = businessDayKey(p.postedAt)
    byDay.set(day, (byDay.get(day) ?? 0) + 1)
  }
  const chartData: DailyPosting[] = []
  if (fromFilter && toFilter) {
    // Both ends are business-day dates; walk UTC calendar days across the span.
    const startDate = Date.parse(`${fromFilter}T00:00:00Z`)
    const endDate = Date.parse(`${toFilter}T00:00:00Z`)
    for (let t = startDate; t <= endDate; t += 86_400_000) {
      const key = new Date(t).toISOString().slice(0, 10)
      chartData.push({ date: key, comments: byDay.get(key) ?? 0 })
    }
  } else {
    for (let i = 13; i >= 0; i -= 1) {
      const key = businessDayKey(daysAgoIso(i))
      chartData.push({ date: key, comments: byDay.get(key) ?? 0 })
    }
  }

  // Kanban always shows every account as its own column — the account filter is table-only.
  const kanbanAccounts: TrackerAccount[] = (accountRows as typeof accounts.$inferSelect[]).map((a) => ({
    id: a.id,
    username: a.username,
    status: normalizeAccountStatus(a.status),
  }))

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start gap-1.5">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight"><MobileNavigationTitle>Auto Comment</MobileNavigationTitle></h2>
          <p className="text-sm text-muted-foreground">Riwayat komentar affiliate yang disebarkan agent ke postingan viral.</p>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        {view === 'table' && accountRows.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <Badge variant={!accountFilter ? 'default' : 'outline'} className="cursor-pointer" asChild>
              <Link href={trackerHref({ from: fromFilter, to: toFilter })}>
                Semua akun
              </Link>
            </Badge>
            {(accountRows as typeof accounts.$inferSelect[]).map((a) => (
              <Badge
                key={a.id}
                variant={accountFilter === a.id ? 'default' : 'outline'}
                className="cursor-pointer"
                asChild
              >
                <Link href={trackerHref({ account: a.id, from: fromFilter, to: toFilter })}>
                  @{a.username}
                </Link>
              </Badge>
            ))}
          </div>
        )}

        <DateFilter accountId={accountFilter} from={fromFilter} to={toFilter} view={view} />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-sm font-medium text-muted-foreground">Komentar hari ini</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold">{formatCount(todayCount)}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total komentar</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold">{formatCount(allPostings.length)}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-sm font-medium text-muted-foreground">Task gagal</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold">{formatCount(failedTasks.length)}</CardContent>
        </Card>
      </div>

      <PostingsChart data={chartData} fixedRange={Boolean(fromFilter && toFilter)} />

      <Tabs value={view} className="gap-4">
        <TabsList>
          <TabsTrigger value="table" asChild>
            <Link href={trackerHref({ account: accountFilter, from: fromFilter, to: toFilter })}>
              Tabel
            </Link>
          </TabsTrigger>
          <TabsTrigger value="kanban" asChild>
            {/* Kanban ignores the account filter — every account is its own column. */}
            <Link href={trackerHref({ from: fromFilter, to: toFilter, view: 'kanban' })}>
              Kanban
            </Link>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="table" className="flex flex-col gap-6">
          <Card>
            <CardContent className="p-0">
              {finalVisible.length === 0 ? (
                <p className="p-6 text-sm text-muted-foreground">Belum ada komentar yang dilaporkan agent.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Waktu</TableHead>
                      <TableHead>Content</TableHead>
                      <TableHead>Akun</TableHead>
                      <TableHead>Caption</TableHead>
                      <TableHead>Postingan target</TableHead>
                      <TableHead>Author target</TableHead>
                      <TableHead>Teks postingan</TableHead>
                      {METRIC_KEYS.map((key) => (
                        <TableHead key={key} className="text-right">
                          {METRIC_HEADERS[key]}
                        </TableHead>
                      ))}
                      <TableHead>Komentar</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(finalVisible as typeof postings.$inferSelect[]).map((p) => {
                      const snapshot = p.targetSnapshot
                      const metrics = snapshot?.metrics
                      return (
                        <TableRow key={p.id}>
                          <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{formatDateTime(p.postedAt)}</TableCell>
                          <TableCell className="whitespace-nowrap text-sm">{contentCodeByTaskId.get(p.taskId) ?? '—'}</TableCell>
                          <TableCell>@{accountUsernameById[p.accountId] ?? '—'}</TableCell>
                          <TableCell>
                            <details>
                              <summary className="max-w-[220px] cursor-pointer truncate">{p.captionUsed}</summary>
                              <p className="mt-1 max-w-[320px] whitespace-pre-wrap text-sm">{p.captionUsed}</p>
                            </details>
                          </TableCell>
                          <TableCell>
                            {snapshot ? (
                              <a
                                href={p.targetPostUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-primary underline-offset-2 hover:underline"
                              >
                                @{snapshot.authorUsername ?? 'Buka postingan'} ↗
                              </a>
                            ) : (
                              <TargetLink posting={p} />
                            )}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-sm">
                            {snapshot?.authorUsername ? `@${snapshot.authorUsername}` : '—'}
                          </TableCell>
                          <TableCell className="max-w-[280px]">
                            {snapshot?.postText ? (
                              <span className="line-clamp-2 text-sm text-muted-foreground">{snapshot.postText}</span>
                            ) : (
                              '—'
                            )}
                          </TableCell>
                          {METRIC_KEYS.map((key) => (
                            <TableCell key={key} className="whitespace-nowrap text-right tabular-nums">
                              {metrics?.[key] !== undefined ? formatCount(metrics[key]) : '—'}
                            </TableCell>
                          ))}
                          <TableCell>
                            <a href={p.commentPermalink} target="_blank" rel="noopener noreferrer" className="text-primary underline-offset-2 hover:underline">
                              Lihat komentar ↗
                            </a>
                          </TableCell>
                        </TableRow>
                      )
                    })}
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
                      <TableHead>Akun</TableHead>
                      <TableHead>Content</TableHead>
                      <TableHead>Postingan target</TableHead>
                      <TableHead>Alasan</TableHead>
                      <TableHead>Screenshot</TableHead>
                      <TableHead className="w-12 min-w-12 max-w-12 px-2" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(failedTasks as Array<{ task: typeof tasks.$inferSelect; huntPostUrl: string; huntAuthor: string; contentCode: string | null }>).slice(0, 10).map(({ task: t, huntPostUrl, huntAuthor, contentCode }) => (
                      <TableRow key={t.id}>
                        <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                          {t.completedAt ? formatDateTime(t.completedAt) : '—'}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-sm">@{accountUsernameById[t.accountId ?? ''] ?? '—'}</TableCell>
                        <TableCell className="text-sm">{contentCode ?? '—'}</TableCell>
                        <TableCell className="text-sm">
                          {huntPostUrl ? (
                            <a
                              href={huntPostUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-primary underline-offset-2 hover:underline"
                            >
                              {huntAuthor ? `@${huntAuthor}` : 'Buka postingan'} ↗
                            </a>
                          ) : (
                            '—'
                          )}
                        </TableCell>
                        <TableCell className="text-sm">
                          <span className="flex items-center gap-2">
                            <Badge variant="destructive">Gagal</Badge>
                            {t.failureReason ?? '—'}
                          </span>
                        </TableCell>
                        <TableCell>
                          {t.failureScreenshot ? (
                            <a href={`/api/mobile-upload/screenshots/${encodedMediaKey(t.failureScreenshot)}`} target="_blank" rel="noopener noreferrer">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={`/api/mobile-upload/screenshots/${encodedMediaKey(t.failureScreenshot)}`}
                                alt="Screenshot blocker"
                                className="h-10 w-14 rounded-md object-cover"
                              />
                            </a>
                          ) : (
                            <span className="text-sm text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="w-12 min-w-12 max-w-12 px-2 text-right">
                          <ResetTaskButton taskId={t.id} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="kanban">
          <TrackerKanban
            postings={finalVisible.map((p) => ({
              ...p,
              contentCode: contentCodeByTaskId.get(p.taskId) ?? null,
            }))}
            accounts={kanbanAccounts}
            postingCountByAccount={postingCountByAccount}
          />
        </TabsContent>
      </Tabs>
    </div>
  )
}
