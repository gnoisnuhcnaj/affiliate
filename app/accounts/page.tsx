import { desc, gte, sql } from 'drizzle-orm'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { AccountActions } from '@/components/account-actions'
import { NewAccountDialog } from '@/components/new-account-dialog'
import { AffiliateAccountsPanel } from '@/components/affiliate-accounts-panel'
import { SocialAccountsPanel } from '@/components/social-accounts-panel'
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

async function ThreadsAccounts() {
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

  if (all.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">Belum ada akun. Tambahkan akun Threads milik Hermes agent.</p>
    )
  }

  return (
    <>
      <NewAccountDialog />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {all.map((a: typeof accounts.$inferSelect) => {
          const usedToday = today.get(a.id) ?? 0
          // Null dailyLimit = non-agent account; this legacy tab only shows agents.
          const dailyLimit = a.dailyLimit ?? 0
          const percent = Math.min(100, Math.round((usedToday / dailyLimit) * 100))
          return (
            <Card key={a.id}>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="text-base">@{a.username}</CardTitle>
                  <Badge variant={a.status === 'active' ? 'default' : 'secondary'}>
                    {a.status === 'active' ? 'Aktif' : 'Paused'}
                  </Badge>
                </div>
                <CardDescription>Batas {formatCount(dailyLimit)} komentar/hari</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="mb-2 flex justify-between text-sm">
                  <span>Pemakaian hari ini</span>
                  <span className="font-medium">
                    {formatCount(usedToday)}/{formatCount(dailyLimit)}
                  </span>
                </div>
                <Progress value={percent} />
                <AccountActions accountId={a.id} status={a.status} dailyLimit={dailyLimit} />
              </CardContent>
            </Card>
          )
        })}
      </div>
    </>
  )
}

export default async function AccountsPage() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Akun</h2>
        <p className="text-sm text-muted-foreground">
          Akun Threads yang dipakai agent berkomentar dan akun affiliate pemilik link.
        </p>
      </div>
      <Tabs defaultValue="threads" className="gap-6">
        <TabsList>
          <TabsTrigger value="threads">Akun Threads</TabsTrigger>
          <TabsTrigger value="affiliate">Akun Affiliate</TabsTrigger>
          <TabsTrigger value="sosmed">Akun Sosmed</TabsTrigger>
        </TabsList>
        <TabsContent value="threads" className="flex flex-col gap-6">
          <ThreadsAccounts />
        </TabsContent>
        <TabsContent value="affiliate" className="flex flex-col gap-6">
          <AffiliateAccountsPanel />
        </TabsContent>
        <TabsContent value="sosmed" className="flex flex-col gap-6">
          <SocialAccountsPanel />
        </TabsContent>
      </Tabs>
    </div>
  )
}
