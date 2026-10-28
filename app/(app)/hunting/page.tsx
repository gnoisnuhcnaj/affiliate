import { desc } from 'drizzle-orm'
import { MobileNavigationAvatar } from '@/components/mobile-navigation'
import { requirePageAccess } from '@/lib/page-access'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { SkipHuntButton } from '@/components/skip-hunt-button'
import { getDb } from '@/db'
import { huntMetrics, hunts } from '@/db/schema'
import { formatCount, timeAgo } from '@/lib/format'

export const dynamic = 'force-dynamic'

const STATUS_LABEL: Record<string, string> = {
  new: 'Baru',
  used: 'Sudah dipakai',
  skipped: 'Di-skip',
}

export default async function HuntingPage() {
  await requirePageAccess('/hunting')
  const db = await getDb()
  if (!db) return <div className="text-destructive">Database not available</div>

  // Independent queries — run them together instead of sequentially.
  const [allHunts, allMetrics] = await Promise.all([
    db.select().from(hunts).orderBy(desc(hunts.huntedAt)),
    db.select().from(huntMetrics),
  ])

  // Latest metrics snapshot per hunt (by measuredAt)
  const latestMetrics = new Map<string, (typeof allMetrics)[number]>()
  for (const m of allMetrics) {
    const prev = latestMetrics.get(m.huntId)
    if (!prev || new Date(m.measuredAt) > new Date(prev.measuredAt)) {
      latestMetrics.set(m.huntId, m)
    }
  }

  const rows = allHunts
    .map((h: typeof hunts.$inferSelect) => {
      const m = latestMetrics.get(h.id)
      const engagement = m ? m.likes + m.replies + m.reposts + m.quotes : 0
      return { hunt: h, metrics: m ?? null, engagement }
    })
    .sort((a: { engagement: number; hunt: typeof hunts.$inferSelect }, b: { engagement: number; hunt: typeof hunts.$inferSelect }) => b.engagement - a.engagement || (a.hunt.huntedAt < b.hunt.huntedAt ? 1 : -1))

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Viral Hunting</h2>
          <p className="text-sm text-muted-foreground">
            Postingan ramai yang ditemukan agent, diurutkan dari engagement tertinggi.
          </p>
        </div>
        <MobileNavigationAvatar />
      </div>

      <Card>
        <CardContent className="p-0">
          {rows.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">
              Belum ada hasil hunting. Agent akan mengirimkannya via API setelah hunting pertama.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Postingan</TableHead>
                  <TableHead>Likes</TableHead>
                  <TableHead>Komentar</TableHead>
                  <TableHead>Repost</TableHead>
                  <TableHead>Quotes</TableHead>
                  <TableHead>Ditemukan</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row: { hunt: typeof hunts.$inferSelect; metrics: typeof huntMetrics.$inferSelect | null; engagement: number }) => {
                  const { hunt, metrics } = row
                  return (
                    <TableRow key={hunt.id}>
                      <TableCell className="max-w-md">
                        <a href={hunt.postUrl} target="_blank" rel="noopener noreferrer" className="font-medium underline-offset-2 hover:underline">
                          @{hunt.authorUsername}
                        </a>
                        {hunt.postText && <p className="line-clamp-2 text-sm text-muted-foreground">{hunt.postText}</p>}
                      </TableCell>
                      <TableCell>{metrics ? formatCount(metrics.likes) : '—'}</TableCell>
                      <TableCell>{metrics ? formatCount(metrics.replies) : '—'}</TableCell>
                      <TableCell>{metrics ? formatCount(metrics.reposts) : '—'}</TableCell>
                      <TableCell>{metrics ? formatCount(metrics.quotes) : '—'}</TableCell>
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{timeAgo(hunt.huntedAt)}</TableCell>
                      <TableCell>
                        <Badge variant={hunt.status === 'new' ? 'default' : 'secondary'}>
                          {STATUS_LABEL[hunt.status] ?? hunt.status}
                        </Badge>
                      </TableCell>
                      <TableCell>{hunt.status === 'new' ? <SkipHuntButton huntId={hunt.id} /> : null}</TableCell>
                    </TableRow>
                  )})}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}