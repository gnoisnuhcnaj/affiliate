'use client'

import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'

export type AgentGrantRow = {
  id: string
  clientName: string
  workspaceName: string
  deviceNames: string[]
  scope: 'devices:read' | 'devices:control'
  expiresAt: string
}

export function AgentGrantList({ grants, onRevoke }: {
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
    return `${new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: 'Asia/Jakarta' }).format(date)} WIB`
  }

  return <div className="flex min-w-0 flex-col gap-3">
    <h2 className="text-base font-medium">Akses agent aktif</h2>
    {grants.length === 0 ? <FieldDescription>Belum ada akses agent aktif.</FieldDescription> : <FieldGroup>
      {grants.map(grant => <Field key={grant.id} className="rounded-xl border bg-card p-3">
        <FieldLabel>{grant.clientName}</FieldLabel>
        <p className="text-sm text-muted-foreground">Workspace: {grant.workspaceName}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{grant.scope}</Badge>
          <span className="text-sm">{grant.deviceNames.length ? grant.deviceNames.join(', ') : 'Tidak ada perangkat'}</span>
        </div>
        <p className="text-xs text-muted-foreground">Berlaku sampai {formatExpiry(grant.expiresAt)}</p>
        <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => { setError(''); setSelected(grant) }}>Cabut akses</Button>
      </Field>)}
    </FieldGroup>}
    <AlertDialog open={!!selected} onOpenChange={open => { if (!open && !saving) { setSelected(null); setError('') } }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Cabut akses agent?</AlertDialogTitle>
          <AlertDialogDescription>{selected ? `Akses ${selected.clientName} ke ${selected.workspaceName} dan perangkat yang dipilih akan dicabut.` : 'Akses agent akan dicabut.'}</AlertDialogDescription>
        </AlertDialogHeader>
        {error && <FieldError>{error}</FieldError>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={saving}>Batal</AlertDialogCancel>
          <Button variant="destructive" disabled={saving} onClick={() => void revoke()}>{saving ? 'Mencabut…' : 'Cabut akses'}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
}
