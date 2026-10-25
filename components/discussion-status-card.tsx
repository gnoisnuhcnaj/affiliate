'use client'

import { Alert, AlertDescription, AlertTitle } from '@/components/reui/alert'
import { discussionDate, discussionClock, type DiscussionStatusEvent } from '@/lib/creator-space-types'

export function DiscussionStatusCard({ event, sequence, occurredAt }: { event: DiscussionStatusEvent; sequence: number; occurredAt: string }) {
  const title = event.status === 'need_review' ? 'Need Review' : event.status === 'approved' ? 'Approve' : 'Need Revise'
  const description = event.status === 'need_review' ? event.kind === 'revised' ? 'Versi revisi dikirim untuk direview.' : 'Konten dikirim untuk direview.' : event.status === 'approved' ? 'Konten disetujui.' : 'Perlu revisi.'
  return <Alert variant={event.status === 'need_review' ? 'info' : event.status === 'approved' ? 'success' : 'warning'} role="group" aria-label={`${title} versi ${sequence}`}><AlertTitle>{title} · Versi {sequence}</AlertTitle><AlertDescription><p>{description}</p>{event.status !== 'need_review' && event.reason && <p className="whitespace-pre-wrap break-words">{event.status === 'approved' ? 'Catatan' : 'Alasan revisi'}: {event.reason}</p>}<time dateTime={occurredAt} className="mt-1 text-xs">{discussionDate(occurredAt)} · {discussionClock(occurredAt)} WIB</time></AlertDescription></Alert>
}
