'use client'

import { TrendingDown, TrendingUp } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import {
  Card,
  CardAction,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { formatCount } from '@/lib/format'

export interface OverviewStats {
  todayPostings: number
  weekDelta: number | null // % change this week vs previous week (posted comments)
  totalPostings: number
  activeCollections: number
  topCollectionName: string | null
  activeAccounts: number
  pendingTasks: number
}

export function OverviewCards({ stats }: { stats: OverviewStats }) {
  const { todayPostings, weekDelta, totalPostings, activeCollections, topCollectionName, activeAccounts, pendingTasks } =
    stats
  const up = (weekDelta ?? 0) >= 0

  return (
    <div className="grid grid-cols-1 gap-4 *:data-[slot=card]:bg-gradient-to-t *:data-[slot=card]:from-primary/5 *:data-[slot=card]:to-card *:data-[slot=card]:shadow-xs @xl/main:grid-cols-2 @5xl/main:grid-cols-4 dark:*:data-[slot=card]:bg-card">
      <Card className="@container/card">
        <CardHeader>
          <CardDescription>Komentar hari ini</CardDescription>
          <CardTitle className="text-2xl font-semibold tabular-nums @[250px]/card:text-3xl">
            {formatCount(todayPostings)}
          </CardTitle>
          <CardAction>
            {weekDelta === null ? (
              <Badge variant="outline">Belum ada riwayat mingguan</Badge>
            ) : (
              <Badge variant="outline">
                {up ? <TrendingUp /> : <TrendingDown />}
                {up ? '+' : ''}
                {weekDelta}% minggu ini
              </Badge>
            )}
          </CardAction>
        </CardHeader>
        <CardFooter className="flex-col items-start gap-1.5 text-sm">
          <div className="text-muted-foreground">Komentar agent yang tersebar hari ini.</div>
        </CardFooter>
      </Card>
      <Card className="@container/card">
        <CardHeader>
          <CardDescription>Total tersebar</CardDescription>
          <CardTitle className="text-2xl font-semibold tabular-nums @[250px]/card:text-3xl">
            {formatCount(totalPostings)}
          </CardTitle>
          <CardAction>
            <Badge variant="outline">
              <TrendingUp />
              {formatCount(todayPostings)} hari ini
            </Badge>
          </CardAction>
        </CardHeader>
        <CardFooter className="flex-col items-start gap-1.5 text-sm">
          <div className="text-muted-foreground">Seluruh komentar yang pernah disebarkan agent.</div>
        </CardFooter>
      </Card>
      <Card className="@container/card">
        <CardHeader>
          <CardDescription>Koleksi aktif</CardDescription>
          <CardTitle className="text-2xl font-semibold tabular-nums @[250px]/card:text-3xl">
            {formatCount(activeCollections)}
          </CardTitle>
        </CardHeader>
        <CardFooter className="flex-col items-start gap-1.5 text-sm">
          <div className="text-muted-foreground">
            {topCollectionName ? `Sebaran terbanyak: ${topCollectionName}` : 'Album yang siap dipakai agent.'}
          </div>
        </CardFooter>
      </Card>
      <Card className="@container/card">
        <CardHeader>
          <CardDescription>Akun aktif</CardDescription>
          <CardTitle className="text-2xl font-semibold tabular-nums @[250px]/card:text-3xl">
            {formatCount(activeAccounts)}
          </CardTitle>
          <CardAction>
            <Badge variant="outline">{formatCount(pendingTasks)} task antre</Badge>
          </CardAction>
        </CardHeader>
        <CardFooter className="flex-col items-start gap-1.5 text-sm">
          <div className="text-muted-foreground">Akun Threads milik agent yang siap berkomentar.</div>
        </CardFooter>
      </Card>
    </div>
  )
}
