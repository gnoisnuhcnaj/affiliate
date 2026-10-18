'use client'

import { Badge } from '@/components/reui/badge'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { timeAgo } from '@/lib/format'

/**
 * Whether an Akun is connected to the publishing engine.
 *
 * Four states, and they are NOT three (ADR-0037): `unknown` covers both "never
 * linked" and "linked but never verified", and the schema (@/db/schema.ts,
 * postnify_status) is explicit that it must not be presented as a failure.
 * `mismatch` IS a failure, but a different one from `broken` — the connection
 * is live and points at the wrong account, so the fix is to re-pick the account,
 * never to reconnect the tool.
 */

/**
 * English, all four — a column that mixes two languages reads as unfinished.
 * "Not Connected" is deliberately NOT "Disconnected": the latter means the
 * link broke, and only `broken` may claim that (see CONTEXT.md). "Wrong Account"
 * names the FACT rather than the health, which is the point — it is the only
 * label that tells the reader not to go and reconnect anything.
 */
const LABELS: Record<string, string> = {
  connected: 'Connected',
  broken: 'Disconnected',
  unknown: 'Not Connected',
  mismatch: 'Wrong Account',
}

const VARIANTS: Record<string, 'success-light' | 'destructive-light'> = {
  connected: 'success-light',
  broken: 'destructive-light',
  unknown: 'destructive-light',
  // Same destructive as `broken`, on purpose: a wrong-account mapping blocks
  // posting just as hard. The label and the subtext carry the distinction —
  // failing toward "not a problem" is the one direction this badge must never
  // fail, because `?? LABELS.unknown` below would render it as harmless.
  mismatch: 'destructive-light',
}

export function AccountAutomateToolBadge({
  status,
  integrationId,
  checkedAt,
  onClick,
  connectionName,
}: {
  status: string
  integrationId: string | null
  checkedAt: string | null
  connectionName?: string
  /** When given, the cell becomes a control that opens the linking dialog. */
  onClick?: () => void
}) {
  const label = status === 'connected' && connectionName ? connectionName : LABELS[status] ?? LABELS.unknown
  const variant = VARIANTS[status] ?? VARIANTS.unknown

  // How long ago the engine was last asked. Absent for `unknown`, because
  // nothing was checked — showing a stale time there would invent a check.
  const checked = status !== 'unknown' && checkedAt ? timeAgo(checkedAt) : null
  // An account can carry a mapping whose check never ran (linking is not
  // verifying). Saying so is what stops it looking broken.
  const awaitingCheck = integrationId !== null && status === 'unknown'
  // Says WHAT is wrong, so the reader does not try the wrong fix: reconnecting
  // the tool cannot repair a mapping that points at someone else's account.
  const wrongAccount = status === 'mismatch'

  const body = (
    <>
      <Badge variant={variant}>{label}</Badge>
      {wrongAccount && <span className="text-xs text-muted-foreground">wrong account linked</span>}
      {awaitingCheck && <span className="text-xs text-muted-foreground">needs checking</span>}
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
          aria-label="Kelola sambungan Automate Tools untuk akun ini"
        >
          <div className="flex flex-col items-start gap-1">{body}</div>
        </Button>
      </TooltipTrigger>
      <TooltipContent>Kelola sambungan Automate Tools</TooltipContent>
    </Tooltip>
  )
}
