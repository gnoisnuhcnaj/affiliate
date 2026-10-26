'use client'

import { AlertCircleIcon, CheckCircle2Icon, CircleIcon } from 'lucide-react'
import { Badge } from '@/components/reui/badge'
import { Button } from '@/components/ui/button'
import {
  Trace,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from '@/components/ui/trace'
import { Spinner } from '@/components/ui/spinner'
import type { CreatorSpaceConnection } from '@/hooks/use-creator-space-events'

export type CreatorSpaceSubmitFeedbackStatus = 'idle' | 'checking' | 'success' | 'error'

export type CreatorSpaceSubmitFeedbackProps = {
  status: CreatorSpaceSubmitFeedbackStatus
  errorMessage?: string
  successSummary?: string
  onRetry?: () => void
  className?: string
}

export const CREATOR_SPACE_SUBMIT_SUCCESS_DIALOG_CLASS =
  'bg-transparent p-0 text-foreground ring-0 shadow-none'

export function CreatorSpaceSubmitFeedback({
  status,
  errorMessage,
  successSummary,
  onRetry,
  className,
}: CreatorSpaceSubmitFeedbackProps) {
  if (status === 'idle') return null

  if (status === 'checking') {
    return (
      <Trace
        aria-label="Status pengiriman"
        aria-live="polite"
        className={className}
        role="status"
      >
        <TraceLine status="running">
          <TraceIcon><Spinner aria-hidden="true" /></TraceIcon>
          <TraceTitle>Memeriksa link dan akses media…</TraceTitle>
        </TraceLine>
        <TraceLine status="pending">
          <TraceIcon><CircleIcon /></TraceIcon>
          <TraceTitle>Menunggu konfirmasi server…</TraceTitle>
        </TraceLine>
      </Trace>
    )
  }

  if (status === 'success') {
    return (
      <Trace
        aria-label="Status pengiriman"
        aria-live="polite"
        className={className}
        role="status"
      >
        <TraceLine>
          <TraceIcon><CheckCircle2Icon className="text-success" /></TraceIcon>
          <TraceTitle>Kiriman berhasil disimpan</TraceTitle>
        </TraceLine>
        <TraceLine>
          <TraceIcon><CircleIcon /></TraceIcon>
          <TraceTitle className="line-clamp-2 whitespace-normal [overflow-wrap:anywhere]">{successSummary ?? 'Konfirmasi penyimpanan diterima server.'}</TraceTitle>
        </TraceLine>
      </Trace>
    )
  }

  const message = errorMessage?.trim() || 'Kiriman tidak dapat disimpan.'

  return (
    <Trace
      aria-label="Status pengiriman"
      aria-live="assertive"
      className={className}
      role="alert"
    >
      <TraceLine status="error">
        <TraceIcon><AlertCircleIcon /></TraceIcon>
        <TraceTitle>Kiriman gagal disimpan</TraceTitle>
        {onRetry && (
          <Button onClick={onRetry} size="xs" variant="destructive">
            Coba lagi
          </Button>
        )}
      </TraceLine>
      <TraceLine status="error">
        <TraceIcon><CircleIcon /></TraceIcon>
        <TraceTitle className="line-clamp-2 whitespace-normal [overflow-wrap:anywhere]">
          {message}
        </TraceTitle>
      </TraceLine>
    </Trace>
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
