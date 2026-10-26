'use client'

import { useEffect, useMemo, useState } from 'react'
import { MessageCircleIcon } from 'lucide-react'
import { useReducedMotion } from 'motion/react'
import { BorderTrail } from '@/components/core/border-trail'
import { Badge } from '@/components/reui/badge'
import {
  Kanban,
  KanbanBoard,
  KanbanColumn,
  KanbanColumnContent,
  KanbanItem,
} from '@/components/reui/kanban'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import {
  creatorSpacePaymentLabel,
  CREATOR_SPACE_STATUS_LABELS,
  type CreatorSpaceStatus,
  type CreatorSpaceSubmissionView,
} from '@/lib/creator-space-types'
import theme from './creator-space-theme.module.css'
import { cn } from '@/lib/utils'

const STATUS_ORDER: CreatorSpaceStatus[] = ['need_review', 'rejected', 'approved']
const getItemValue = (row: CreatorSpaceSubmissionView) => row.id
const statusVariant = {
  need_review: 'warning-light',
  rejected: 'destructive-light',
  approved: 'success-light',
} as const
const statusTitles: Record<CreatorSpaceStatus, string> = {
  need_review: CREATOR_SPACE_STATUS_LABELS.need_review,
  rejected: 'Need Revise',
  approved: CREATOR_SPACE_STATUS_LABELS.approved,
}

type StatusFilter = CreatorSpaceStatus | 'all'

interface CreatorSpaceKanbanProps {
  rows: CreatorSpaceSubmissionView[]
  selectedId: string | null
  onSelect: (id: string) => void
  onHistory: (id: string) => void
  onOpenDiscussion?: (row: CreatorSpaceSubmissionView) => void
  canOpenContent?: boolean
  error?: boolean
  onRetry?: () => void
}

export function CreatorSpaceKanban({
  rows,
  selectedId,
  onSelect,
  onOpenDiscussion,
  canOpenContent = false,
  error = false,
  onRetry,
}: CreatorSpaceKanbanProps) {
  const [mobileStatus, setMobileStatus] = useState<StatusFilter>('all')
  const reduceMotion = useReducedMotion()
  const columns = useMemo(() => {
    const grouped: Record<CreatorSpaceStatus, CreatorSpaceSubmissionView[]> = {
      need_review: [],
      rejected: [],
      approved: [],
    }
    rows.forEach((row) => grouped[row.status].push(row))
    return grouped
  }, [rows])

  return (
    <div className={`${theme.space} flex min-h-0 min-w-0 flex-1 flex-col gap-3`}>
      <ToggleGroup
        type="single"
        value={mobileStatus}
        onValueChange={(value) => {
          if (value === 'all' || STATUS_ORDER.includes(value as CreatorSpaceStatus)) {
            setMobileStatus(value as StatusFilter)
          }
        }}
        variant="outline"
        size="sm"
        spacing={1}
        aria-label="Filter status Kanban"
        className="w-full flex-wrap md:hidden"
      >
        <ToggleGroupItem value="all">Semua</ToggleGroupItem>
        {STATUS_ORDER.map((status) => (
          <ToggleGroupItem key={status} value={status}>
            {statusTitles[status]}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {error && (
        <div role="alert" className="flex items-center justify-between gap-3 text-xs text-destructive">
          <span>Gagal memuat sebagian atau seluruh kiriman.</span>
          {onRetry && (
            <Button variant="outline" size="sm" onClick={onRetry}>
              Coba lagi
            </Button>
          )}
        </div>
      )}

      <Kanban
        value={columns}
        onValueChange={() => {}}
        getItemValue={getItemValue}
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
      >
        <KanbanBoard className="grid w-full min-h-0 max-w-full flex-1 grid-cols-1 gap-3 overflow-x-hidden overflow-y-auto md:auto-rows-fr md:grid-cols-[repeat(3,minmax(16rem,1fr))] md:overflow-x-auto md:overflow-y-hidden">
          {STATUS_ORDER.map((status) => {
            const statusRows = columns[status]
            const hiddenOnMobile = mobileStatus !== 'all' && mobileStatus !== status
            return (
              <KanbanColumn
                key={status}
                value={status}
                disabled
                role="region"
                aria-label={`${statusTitles[status]} · ${statusRows.length}`}
                className={`${hiddenOnMobile ? 'hidden md:flex' : ''} min-h-0 min-w-0 opacity-100 md:h-full`}
              >
                <Card className="min-h-0 min-w-0 flex-1 gap-0 border border-border p-0 md:h-full">
                  <CardHeader className="flex shrink-0 flex-row items-center justify-between gap-2 border-b px-3 py-2 [.border-b]:pb-2">
                    <span className="truncate text-base font-semibold leading-6">{statusTitles[status]}</span>
                    <Badge variant="outline" className="ml-auto shrink-0 tabular-nums" aria-label={`${statusRows.length} kiriman`}>
                      {statusRows.length}
                    </Badge>
                  </CardHeader>
                  <CardContent className="flex min-h-0 flex-col gap-3 p-3 md:flex-1 md:overflow-y-auto md:overscroll-contain">
                    <KanbanColumnContent value={status} className="flex flex-col gap-3">
                      {statusRows.map((row) => (
                        <KanbanItem
                          key={row.id}
                          value={row.id}
                          disabled
                          role="group"
                          className="min-w-0 opacity-100"
                        >
                          <SubmissionCard
                            row={row}
                            selected={selectedId === row.id}
                            reduceMotion={reduceMotion}
                            onSelect={onSelect}
                            onOpenDiscussion={onOpenDiscussion}
                            canOpenContent={canOpenContent}
                          />
                        </KanbanItem>
                      ))}
                    </KanbanColumnContent>
                    {statusRows.length === 0 && (
                      <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                        {error ? 'Kiriman tidak dapat dimuat.' : 'Belum ada kiriman.'}
                      </p>
                    )}
                  </CardContent>
                </Card>
              </KanbanColumn>
            )
          })}
        </KanbanBoard>
      </Kanban>
    </div>
  )
}

function SubmissionCard({
  row,
  selected,
  reduceMotion,
  onSelect,
  onOpenDiscussion,
}: {
  row: CreatorSpaceSubmissionView
  selected: boolean
  reduceMotion: boolean | null
  onSelect: (id: string) => void
  onOpenDiscussion?: (row: CreatorSpaceSubmissionView) => void
  canOpenContent: boolean
}) {
  const paymentLabel = creatorSpacePaymentLabel(row)
  const [statusIndex, setStatusIndex] = useState(0)
  const rotating = row.status === 'approved'
  useEffect(() => {
    if (!rotating) return
    const timer = setInterval(() => setStatusIndex(index => (index + 1) % 2), 5000)
    return () => clearInterval(timer)
  }, [rotating])
  const badge = row.status !== 'approved'
    ? { label: statusTitles[row.status], variant: statusVariant[row.status] }
    : statusIndex === 0
      ? { label: paymentLabel || 'Approve', variant: paymentLabel === 'Ready To Pay' ? 'info-light' as const : 'success-light' as const }
      : { label: row.linkedContentId ? 'Di Library' : 'Add to Library', variant: 'primary-light' as const }
  const unreadCount = row.unreadDiscussionCount ?? (row.unreadDiscussionAuthors ?? []).reduce((total, author) => total + author.count, 0)

  return (
    <Card
      data-creator-space-kanban-selected={selected ? '' : undefined}
      className="relative min-w-0 cursor-pointer border border-border p-0 transition-colors"
      onClick={event => {
        if (event.target instanceof Element && event.target.closest('button, a, [role="menuitem"]')) return
        onSelect(row.id)
      }}
    >
      <CardContent className="flex flex-col gap-1.5 p-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 text-xs text-muted-foreground">Version {row.latestSequence}</span>
          <div className="ml-auto min-w-0" aria-label={`Status ${row.submissionCode}: ${statusTitles[row.status]}`}>
            <Badge variant={badge.variant}>{badge.label}</Badge>
          </div>
        </div>

        <Button
          type="button"
          variant="ghost"
          aria-pressed={selected}
          aria-label={`Pilih kiriman ${row.submissionCode}`}
          onClick={() => onSelect(row.id)}
          className="h-auto min-w-0 justify-start whitespace-normal rounded-md p-0 text-left transition-colors hover:bg-transparent dark:hover:bg-transparent"
        >
          <span className="flex min-w-0 flex-col items-start gap-1.5">
            <span className="max-w-full truncate font-mono text-lg font-semibold">
              {row.submissionCode}
            </span>
          </span>
        </Button>

        <div className="flex min-w-0 items-center justify-between gap-3">
          <span className="truncate text-sm font-medium">{row.creatorName}</span>
          <Button type="button" variant="ghost" size="icon-sm" className={cn('relative shrink-0 hover:bg-transparent dark:hover:bg-transparent', unreadCount > 0 && 'text-destructive hover:text-destructive')} aria-label={unreadCount > 0 ? `Buka diskusi ${row.submissionCode}, ${unreadCount} pesan belum dibaca` : `Buka diskusi ${row.submissionCode}`} onClick={() => onOpenDiscussion?.({ ...row, firstUnreadRevisionId: row.firstUnreadRevisionId ?? row.unreadDiscussionAuthors?.[0]?.firstUnreadRevisionId })}>
            <MessageCircleIcon aria-hidden="true" />
            {unreadCount > 0 && <Badge variant="destructive" radius="full" className="absolute -top-1 -right-1 border-2 border-card">{unreadCount}</Badge>}
          </Button>
        </div>
      </CardContent>
      {selected &&
        (reduceMotion ? (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-[inherit] border-2 border-blue-500" />
        ) : (
          <BorderTrail
            key={row.id}
            size={120}
            transition={{ type: 'tween', repeat: Infinity, duration: 8, ease: 'linear' }}
            className="from-blue-200 via-blue-500 to-blue-200 dark:from-blue-400 dark:via-blue-500 dark:to-blue-700"
          />
        ))}
    </Card>
  )
}
