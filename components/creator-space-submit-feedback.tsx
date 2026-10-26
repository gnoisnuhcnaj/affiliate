'use client'

import { CheckCircle2Icon, XIcon } from 'lucide-react'
import { Badge } from '@/components/reui/badge'
import { CardContent } from '@/components/ui/card'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'
import type { CreatorSpaceConnection } from '@/hooks/use-creator-space-events'

export type CreatorSpaceSubmitFeedbackStatus = 'idle' | 'checking' | 'success' | 'error'

export type CreatorSpaceSubmitFeedbackProps = {
  status: CreatorSpaceSubmitFeedbackStatus
  errorMessage?: string
  className?: string
}

export const CREATOR_SPACE_SUBMIT_SUCCESS_DIALOG_CLASS =
  'bg-transparent p-0 text-foreground ring-0 shadow-none'

export function CreatorSpaceSubmitFeedback({
  status,
  errorMessage,
  className,
}: CreatorSpaceSubmitFeedbackProps) {
  if (status === 'idle') return null

  const message = status === 'checking'
    ? 'Memeriksa dan mengirim kiriman…'
    : status === 'success'
      ? 'Kiriman berhasil dikirim'
      : errorMessage?.trim() || 'Kiriman tidak dapat disimpan.'

  return (
    <CardContent
      aria-label="Status pengiriman"
      aria-live={status === 'error' ? 'assertive' : 'polite'}
      className={cn(
        'flex min-h-[200px] grow flex-col items-center justify-center gap-4 text-center',
        className,
      )}
      role={status === 'error' ? 'alert' : 'status'}
    >
      {status === 'checking' ? (
        <Spinner aria-hidden="true" />
      ) : status === 'success' ? (
        <CheckCircle2Icon aria-hidden="true" className="size-6 text-success" />
      ) : (
        <XIcon aria-hidden="true" className="size-6 text-destructive" />
      )}
      <p className="text-sm font-medium whitespace-normal [overflow-wrap:anywhere]">{message}</p>
    </CardContent>
  )
}

export type CreatorSpaceConnectionBadgeProps = {
  connection: CreatorSpaceConnection
  className?: string
}

export function CreatorSpaceConnectionBadge({
  connection,
  className,
}: CreatorSpaceConnectionBadgeProps) {
  if (connection === 'live') {
    return <Badge className={className} variant="success-light">Connected</Badge>
  }

  if (connection === 'fallback') {
    return (
      <Badge className={className} variant="info-light">
        <Spinner data-icon="inline-start" />
        Syncing
      </Badge>
    )
  }

  const label = connection === 'offline'
    ? 'Offline'
    : connection === 'denied'
      ? 'Akses berakhir'
      : 'Menyambungkan…'

  return <Badge className={className} variant="outline">{label}</Badge>
}
