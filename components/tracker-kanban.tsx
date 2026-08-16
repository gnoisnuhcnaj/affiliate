'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { formatDateTime, timeAgo } from '@/lib/format'
import { formatMetricParts, type TrackerAccount, type TrackerPosting } from '@/lib/tracker'

interface TrackerKanbanProps {
  postings: TrackerPosting[]
  accounts: TrackerAccount[]
  collectionNameById: Record<string, string>
  /** Unfiltered posting totals per account — kanban column headers show all-time counts. */
  postingCountByAccount: Record<string, number>
}

/** Kanban board: one column per Threads account, one card per posted comment. */
export function TrackerKanban({ postings, accounts, collectionNameById, postingCountByAccount }: TrackerKanbanProps) {
  const [activeId, setActiveId] = useState<string | null>(null)
  const active = postings.find((p) => p.id === activeId) ?? null
  const usernameById = new Map(accounts.map((a) => [a.id, a.username]))

  if (accounts.length === 0) {
    return <p className="text-sm text-muted-foreground">Belum ada akun Threads. Tambahkan akun dulu di halaman Akun.</p>
  }

  return (
    <>
      <div className="overflow-x-auto">
        <div className="flex items-start gap-4">
          {accounts.map((account) => {
            const cards = postings.filter((p) => p.accountId === account.id)
            return (
              <Card key={account.id} className="w-[320px] shrink-0">
                <CardHeader className="flex-row items-center justify-between space-y-0">
                  <CardTitle className="flex items-center gap-2 text-sm">
                    @{account.username}
                    {account.status === 'paused' && <Badge variant="outline">Dijeda</Badge>}
                  </CardTitle>
                  <Badge variant="secondary">{postingCountByAccount[account.id] ?? 0}</Badge>
                </CardHeader>
                <CardContent className="flex flex-col gap-2">
                  {cards.length === 0 ? (
                    <p className="py-2 text-xs text-muted-foreground">Belum ada komentar tersebar.</p>
                  ) : (
                    cards.map((posting) => (
                      <KanbanCard
                        key={posting.id}
                        posting={posting}
                        collectionName={collectionNameById[posting.collectionId]}
                        onOpen={() => setActiveId(posting.id)}
                      />
                    ))
                  )}
                </CardContent>
              </Card>
            )
          })}
        </div>
      </div>

      <Sheet open={active !== null} onOpenChange={(open) => !open && setActiveId(null)}>
        <SheetContent>
          {active && (() => {
            const metricParts = formatMetricParts(active.targetSnapshot?.metrics)
            return (
              <>
                <SheetHeader>
                  <SheetTitle>{formatDateTime(active.postedAt)}</SheetTitle>
                  <SheetDescription>@{usernameById.get(active.accountId) ?? '—'}</SheetDescription>
                </SheetHeader>
                <div className="flex-1 space-y-4 overflow-y-auto px-4">
                  <section className="space-y-1.5">
                    <h4 className="text-xs font-medium text-muted-foreground uppercase">Postingan target</h4>
                    {active.targetSnapshot?.authorUsername ? (
                      <p className="text-sm font-medium">@{active.targetSnapshot.authorUsername}</p>
                    ) : null}
                    {active.targetSnapshot?.postText ? (
                      <p className="whitespace-pre-wrap text-sm text-muted-foreground">{active.targetSnapshot.postText}</p>
                    ) : null}
                    {metricParts.length > 0 ? (
                      <p className="text-xs text-muted-foreground">
                        {metricParts.join(' · ')} — saat komentar diposting ({formatDateTime(active.postedAt)})
                      </p>
                    ) : null}
                  </section>
                  <Separator />
                  <section className="space-y-1.5">
                    <h4 className="text-xs font-medium text-muted-foreground uppercase">Koleksi</h4>
                    <Badge variant="secondary">{collectionNameById[active.collectionId] ?? '—'}</Badge>
                  </section>
                  <Separator />
                  <section className="space-y-1.5">
                    <h4 className="text-xs font-medium text-muted-foreground uppercase">Caption komentar</h4>
                    <p className="whitespace-pre-wrap text-sm">{active.captionUsed}</p>
                  </section>
                </div>
                <div className="flex gap-2 p-4">
                  <Button asChild variant="secondary" className="flex-1">
                    <a href={active.targetPostUrl} target="_blank" rel="noopener noreferrer">
                      Buka postingan
                    </a>
                  </Button>
                  <Button asChild className="flex-1">
                    <a href={active.commentPermalink} target="_blank" rel="noopener noreferrer">
                      Lihat komentar
                    </a>
                  </Button>
                </div>
              </>
            )
          })()}
        </SheetContent>
      </Sheet>
    </>
  )
}

/** Compact posting card. Clicking opens the detail Sheet; the comment link opens directly. */
function KanbanCard({ posting, collectionName, onOpen }: { posting: TrackerPosting; collectionName?: string; onOpen: () => void }) {
  const metricParts = formatMetricParts(posting.targetSnapshot?.metrics)
  return (
    <div className="rounded-lg bg-muted/50 p-3">
      <Button
        variant="ghost"
        onClick={onOpen}
        className="h-auto w-full flex-col items-stretch gap-1 whitespace-normal px-2 py-1.5 text-left"
      >
        <span className="flex w-full items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">{timeAgo(posting.postedAt)}</span>
          {collectionName && (
            <Badge variant="outline" className="max-w-[140px] truncate text-xs">
              {collectionName}
            </Badge>
          )}
        </span>
        <span className="line-clamp-2 w-full text-sm">{posting.captionUsed}</span>
        {metricParts.length > 0 && (
          <span className="w-full text-xs text-muted-foreground">{metricParts.join(' · ')}</span>
        )}
      </Button>
      <Link
        href={posting.commentPermalink}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-2 inline-block text-xs text-primary underline-offset-2 hover:underline"
      >
        Lihat komentar ↗
      </Link>
    </div>
  )
}
