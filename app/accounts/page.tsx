import { desc, gte, sql } from 'drizzle-orm'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { AccountActions } from '@/components/account-actions'
import { NewAccountDialog } from '@/components/new-account-dialog'
import { getDb } from '@/db'
import type { DbConnection } from '@/db'
import { accounts, postings } from '@/db/schema'
import { formatCount } from '@/lib/format'

export const dynamic = 'force-dynamic'

function startOfTodayIso(): string {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  return start.toISOString()
}

export default async function AccountsPage() {
  const db = await getDb()
  if (!db) return <div className="text-destructive">Database not available</div>

  // Type assertion - we know db has select() from the null check above
  const typedDb = db as DbConnection
  const all = await typedDb.select().from(accounts).orderBy(desc(accounts.createdAt))
  const todayRowsArray = await typedDb
    .select({ accountId: postings.accountId, count: sql<number>`count(*)` })
    .from(postings)
    .where(gte(postings.postedAt, startOfTodayIso()))
    .groupBy(postings.accountId) as Array<{ accountId: string; count: number }>
  const today = new Map<string, number>(todayRowsArray.map((r) => [r.accountId, Number(r.count)]))

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Akun Hermes</h2>
          <p className="text-sm text-muted-foreground">Akun Threads yang dipakai agent, bergiliran sesuai batas harian.</p>
        </div>
        <NewAccountDialog />
      </div>

      {all.length === 0 ? (
        <p className="text-sm text-muted-foreground">Belum ada akun. Tambahkan akun Threads milik Hermes agent.</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {all.map((a: typeof accounts.$inferSelect) => {
            const usedToday = today.get(a.id) ?? 0
            const percent = Math.min(100, Math.round((usedToday / a.dailyLimit) * 100))
            return (
              <Card key={a.id}>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-base">@{a.username}</CardTitle>
                    <Badge variant={a.status === 'active' ? 'default' : 'secondary'}>
                      {a.status === 'active' ? 'Aktif' : 'Paused'}
                    </Badge>
                  </div>
                  <CardDescription>Batas {formatCount(a.dailyLimit)} komentar/hari</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="mb-2 flex justify-between text-sm">
                    <span>Pemakaian hari ini</span>
                    <span className="font-medium">
                      {formatCount(usedToday)}/{formatCount(a.dailyLimit)}
                    </span>
                  </div>
                  <Progress value={percent} />
                  <AccountActions accountId={a.id} status={a.status} dailyLimit={a.dailyLimit} />
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
