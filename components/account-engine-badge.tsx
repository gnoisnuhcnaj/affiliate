'use client'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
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
  onClick,
}: {
  status: string
  integrationId: string | null
  checkedAt: string | null
  /** When given, the cell becomes a control that opens the linking dialog. */
  onClick?: () => void
}) {
  const label = LABELS[status] ?? LABELS.unknown
  const variant = VARIANTS[status] ?? VARIANTS.outline

  // How long ago the engine was last asked. Absent for `unknown`, because
  // nothing was checked — showing a stale time there would invent a check.
  const checked = status !== 'unknown' && checkedAt ? timeAgo(checkedAt) : null
  // An account can carry a mapping whose check never ran (linking is not
  // verifying). Saying so is what stops it looking broken.
  const awaitingCheck = integrationId !== null && status === 'unknown'

  const body = (
    <>
      <Badge variant={variant}>{label}</Badge>
      {awaitingCheck && <span className="text-xs text-muted-foreground">perlu diperiksa</span>}
      {checked && <span className="text-xs text-muted-foreground">{checked}</span>}
    </>
  )

  // Plain cell when nobody asked for a click — an archived Akun has nothing to
  // manage, and a control that goes nowhere is worse than no control.
  if (!onClick) {
    return <div className="flex flex-col gap-1">{body}</div>
  }

  // A shadcn Button rather than `Badge asChild`: the badge's hover styles are
  // anchor-scoped (`[a]:hover:`), so a button inside one gets no affordance at
  // all and the cell reads as inert. TooltipProvider is already global.
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          onClick={onClick}
          className="h-auto w-full justify-start whitespace-normal p-0 hover:bg-transparent"
          aria-label="Kelola sambungan mesin untuk akun ini"
        >
          <div className="flex flex-col items-start gap-1">{body}</div>
        </Button>
      </TooltipTrigger>
      <TooltipContent>Kelola sambungan mesin</TooltipContent>
    </Tooltip>
  )
}
