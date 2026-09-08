'use client'

import { Badge } from '@/components/ui/badge'
import { timeAgo } from '@/lib/format'

/**
 * Whether an Akun is connected to the publishing engine.
 *
 * Three states, and they are NOT two: `unknown` covers both "never linked" and
 * "linked but never verified", and the schema (@/db/schema.ts, postnify_status)
 * is explicit that it must not be presented as a failure — only `broken` is one.
 */

const LABELS: Record<string, string> = {
  connected: 'Terhubung',
  broken: 'Terputus',
  unknown: 'Belum Terhubung',
}

const VARIANTS: Record<string, 'default' | 'destructive' | 'outline'> = {
  connected: 'default',
  broken: 'destructive',
  unknown: 'outline',
}

export function AccountEngineBadge({
  status,
  integrationId,
  checkedAt,
}: {
  status: string
  integrationId: string | null
  checkedAt: string | null
}) {
  const label = LABELS[status] ?? LABELS.unknown
  const variant = VARIANTS[status] ?? VARIANTS.outline

  // How long ago the engine was last asked. Absent for `unknown`, because
  // nothing was checked — showing a stale time there would invent a check.
  const checked = status !== 'unknown' && checkedAt ? timeAgo(checkedAt) : null
  // An account can carry a mapping whose check never ran (linking is not
  // verifying). Saying so is what stops it looking broken.
  const awaitingCheck = integrationId !== null && status === 'unknown'

  return (
    <div className="flex flex-col gap-1">
      <Badge variant={variant}>{label}</Badge>
      {awaitingCheck && (
        <span className="text-xs text-muted-foreground">perlu diperiksa</span>
      )}
      {checked && <span className="text-xs text-muted-foreground">{checked}</span>}
    </div>
  )
}
