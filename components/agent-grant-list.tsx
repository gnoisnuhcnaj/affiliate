'use client'

import { useState } from 'react'
import { Smartphone } from 'lucide-react'
import { Badge } from '@/components/reui/badge'
import { IconTile } from '@/components/reui/icon-tile'
import { Button } from '@/components/ui/button'
import { FieldError } from '@/components/ui/field'
import { isNeverExpiringAgentTimestamp } from '@/lib/agent-auth/durations'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'

export type AgentGrantRow = {
  id: string
  clientName: string
  workspaceName: string
  deviceNames: string[]
  scope: 'devices:read' | 'devices:control'
  expiresAt: string
  /** Also reads the website data; absent where that cannot be given. */
  websiteData?: boolean
  /** Also covers phones that are added later. */
  allPhones?: boolean
}

export function AgentGrantList({
  grants,
  onRevoke,
}: {
  grants: AgentGrantRow[]
  onRevoke: (grantId: string) => Promise<void>
}) {
  const [selected, setSelected] = useState<AgentGrantRow | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const revoke = async () => {
    if (!selected || saving) return
    setSaving(true)
    setError('')
    try {
      await onRevoke(selected.id)
      setSelected(null)
    } catch {
      setError('Akses belum dicabut. Coba lagi.')
    } finally {
      setSaving(false)
    }
  }

  const formatExpiry = (value: string) => {
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) return value
    return `${new Intl.DateTimeFormat('id-ID', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Jakarta',
    }).format(date)} WIB`
  }

  return (
    <section className="flex min-w-0 flex-col gap-3">
      <h2 className="font-heading text-sm font-medium text-foreground">Agent yang terhubung</h2>
      {grants.length === 0 ? (
        <p className="text-sm text-muted-foreground">Belum ada agent yang terhubung.</p>
      ) : (
        <div className="flex min-w-0 flex-col gap-2">
          {grants.map(grant => {
            const control = grant.scope === 'devices:control'
            const deviceLabel = grant.deviceNames.length > 0
              ? grant.deviceNames.join(', ')
              : 'Tidak ada perangkat'
            return (
              <div
                key={grant.id}
                className="flex min-w-0 items-center justify-between gap-3 rounded-lg border bg-card p-3"
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <IconTile
                    aria-hidden="true"
                    size="sm"
                    variant="soft"
                    className={control ? 'text-primary' : 'text-info'}
                  >
                    <Smartphone />
                  </IconTile>
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-medium text-foreground">{grant.clientName}</span>
                      <Badge variant={control ? 'primary-light' : 'info-light'} size="sm">
                        {control ? 'Kontrol HP' : 'Baca status'}
                      </Badge>
                    </div>
                    <p className="break-words text-xs text-muted-foreground">
                      {deviceLabel} ·{' '}
                      {isNeverExpiringAgentTimestamp(grant.expiresAt)
                        ? 'Tanpa batas waktu (sampai dicabut)'
                        : `Berlaku sampai ${formatExpiry(grant.expiresAt)}`}
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="shrink-0 text-muted-foreground hover:text-destructive"
                  disabled={saving}
                  onClick={() => {
                    setError('')
                    setSelected(grant)
                  }}
                >
                  Cabut
                </Button>
              </div>
            )
          })}
        </div>
      )}

      <AlertDialog
        open={!!selected}
        onOpenChange={open => {
          if (!open && !saving) {
            setSelected(null)
            setError('')
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cabut akses agent?</AlertDialogTitle>
            <AlertDialogDescription>
              {selected
                ? `Akses ${selected.clientName} di ${selected.workspaceName} akan langsung dihentikan.`
                : 'Akses agent akan dicabut.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {error && <FieldError>{error}</FieldError>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>Batal</AlertDialogCancel>
            <Button variant="destructive" disabled={saving} onClick={() => void revoke()}>
              {saving ? 'Mencabut…' : 'Cabut akses'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
