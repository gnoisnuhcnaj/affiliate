'use client'

import { Badge } from '@/components/reui/badge'
import type { ManagedAccountAuth } from '@/components/account-management-types'

export function AccountAuthStatus({ auth }: { auth?: ManagedAccountAuth }) {
  if (!auth) return null
  if (auth.state === 'none') return <Badge variant="outline">Belum ada login</Badge>
  const variant = auth.state === 'provisioned' ? 'success-light' : auth.state === 'failed' ? 'destructive-light' : 'warning-light'
  return (
    <div className="flex flex-col items-start gap-1">
      <Badge variant={variant}>{auth.state}</Badge>
      {auth.state !== 'provisioned' && (auth.operationId || auth.identityId) && <span className="max-w-48 truncate font-mono text-xs text-muted-foreground">Ref: {auth.operationId ?? auth.identityId}</span>}
    </div>
  )
}
