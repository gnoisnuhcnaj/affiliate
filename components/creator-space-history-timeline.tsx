'use client'

import { Timeline, TimelineContent, TimelineDate, TimelineHeader, TimelineIndicator, TimelineItem, TimelineSeparator } from '@/components/reui/timeline'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { formatDateTime } from '@/lib/format'

export interface CreatorSpaceHistory {
  subscriptions?: { staffId: string; name: string; occurredAt: string }[]
  library?: { contentId: string | null; occurredAt: string }[]
  submission: { paidAt: string | null; paidByName: string | null }
  revisions: { id: string; sequence: number; driveUrl: string; submittedAt: string }[]
  reviews: { id: string; revisionId: string; decision: string; reason: string | null; reviewerName: string; occurredAt: string }[]
}

export function CreatorSpaceHistoryTimeline({ history }: { history: CreatorSpaceHistory }) {
  const activities = [
    ...(history.subscriptions ?? []).map(subscription => ({
      id: `subscription:${subscription.staffId}`, user: subscription.name, action: 'mulai mengikuti', target: 'Diskusi', at: subscription.occurredAt,
    })),
    ...(history.library ?? []).map(event => ({
      id: `library:${event.contentId}`, user: 'Kiriman', action: 'ditambahkan ke', target: 'Library', at: event.occurredAt,
    })),
    ...history.revisions.map(revision => ({
      id: `revision:${revision.id}`, user: 'Creator', action: revision.sequence === 1 ? 'mengirim' : 'mengirim revisi', target: `Versi ${revision.sequence}`,
      at: revision.submittedAt,
    })),
    ...history.reviews.map(review => ({
      id: `review:${review.id}`, user: review.reviewerName,
      action: review.decision === 'approved' ? 'menyetujui' : review.decision === 'rejected' ? 'meminta revisi untuk' : review.decision,
      target: `Versi ${history.revisions.find(revision => revision.id === review.revisionId)?.sequence ?? '—'}`,
      at: review.occurredAt,
    })),
    ...(history.submission.paidAt ? [{
      id: 'payment', user: history.submission.paidByName || 'Staff', action: 'menandai pembayaran', target: 'Paid',
      at: history.submission.paidAt,
    }] : []),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))

  if (!activities.length) return <p className="text-sm text-muted-foreground">Belum ada riwayat kiriman.</p>

  return <Timeline defaultValue={activities.length} className="px-4 py-2 sm:px-6">
    {activities.map((activity, index) => <TimelineItem key={activity.id} step={index + 1} className="group-data-[orientation=vertical]/timeline:ms-10">
      <TimelineHeader>
        <TimelineSeparator className="bg-input! group-data-[orientation=vertical]/timeline:top-2 group-data-[orientation=vertical]/timeline:-left-8 group-data-[orientation=vertical]/timeline:h-[calc(100%-2.5rem)] group-data-[orientation=vertical]/timeline:translate-y-7" />
        <TimelineIndicator className="size-8 overflow-hidden rounded-full border-none group-data-[orientation=vertical]/timeline:-left-8">
          <Avatar className="size-8"><AvatarFallback>{activity.user.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join('')}</AvatarFallback></Avatar>
        </TimelineIndicator>
      </TimelineHeader>
      <TimelineContent>
        <p className="text-sm"><span className="font-medium">{activity.user}</span>{' '}<span className="text-muted-foreground">{activity.action}</span>{' '}<span className="font-medium">{activity.target}</span></p>
        <TimelineDate dateTime={activity.at} className="mt-0.5 mb-0">{formatDateTime(activity.at)}</TimelineDate>
      </TimelineContent>
    </TimelineItem>)}
  </Timeline>
}
