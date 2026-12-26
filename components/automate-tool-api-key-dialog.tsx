'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field, FieldLabel, FieldError, FieldGroup } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { AUTOMATE_TOOLS_API } from '@/lib/api-paths'

export function AutomateToolApiKeyDialog({ open, onOpenChange, onConnected, connection }: {
  open: boolean; onOpenChange: (open: boolean) => void; onConnected: () => void
  connection?: { id: string; revision: number }
}) {
  const [apiKey, setApiKey] = useState('')
  const [organizations, setOrganizations] = useState<{ id: string; name: string }[] | null>(null)
  const [organizationId, setOrganizationId] = useState<string | undefined>()
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveAttempted, setSaveAttempted] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const close = (next: boolean) => {
    if (!next && saving) return
    if (!next) { setApiKey(''); setOrganizations(null); setOrganizationId(undefined); setAttempted(false); setSaveAttempted(false); setError(null) }
    onOpenChange(next)
  }
  const inspect = async () => {
    setAttempted(true)
    if (!apiKey.trim()) return
    setSaving(true); setError(null); setOrganizations(null); setOrganizationId(undefined); setSaveAttempted(false)
    try {
      const response = await fetch(`${AUTOMATE_TOOLS_API}/buffer/inspect`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apiKey }) })
      const data = await response.json() as { organizations?: { id: string; name: string }[]; revision?: number; error?: string }
      if (!response.ok) { setError(data.error ?? 'Buffer tidak dapat diperiksa'); return }
      setOrganizations(data.organizations ?? []); setOrganizationId(undefined)
    } catch { setError('Buffer tidak dapat diperiksa') } finally { setSaving(false) }
  }
  const save = async () => {
    setAttempted(true); setSaveAttempted(true)
    if (!apiKey.trim()) return
    if (!organizations) { setError('Periksa koneksi terlebih dahulu.'); return }
    if (!organizationId) return
    setSaving(true); setError(null)
    try {
      const response = await fetch(`${AUTOMATE_TOOLS_API}/buffer/connections`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apiKey, organizationId, ...(connection ? { id: connection.id, expectedRevision: connection.revision } : {}) }) })
      const data = await response.json() as { error?: string }
      if (!response.ok) { setError(data.error ?? 'Koneksi tidak dapat disimpan'); return }
      setApiKey(''); setOrganizations(null); setOrganizationId(undefined); setAttempted(false)
      toast.success('Koneksi Buffer disimpan'); onConnected(); onOpenChange(false)
    } catch { setError('Koneksi Buffer tidak dapat disimpan') } finally { setSaving(false) }
  }
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader><DialogTitle>Sambungkan Buffer</DialogTitle><DialogDescription>Masukkan personal API key, periksa akses, lalu pilih organisasi. Kunci disimpan terenkripsi di server.</DialogDescription></DialogHeader>
        <FieldGroup>
          <Field data-invalid={attempted && !apiKey.trim()}>
            <FieldLabel htmlFor="buffer-api-key">API key</FieldLabel>
            <Input id="buffer-api-key" type="password" autoComplete="off" placeholder="Tempel kunci" value={apiKey} disabled={saving} aria-invalid={attempted && !apiKey.trim()} onChange={(event) => { setApiKey(event.target.value); setOrganizations(null); setOrganizationId(undefined); setSaveAttempted(false); setError(null) }} />
            {attempted && !apiKey.trim() && <FieldError>API key wajib diisi.</FieldError>}
          </Field>
          <Button variant="outline" disabled={saving} onClick={() => void inspect()}>{saving ? 'Memproses…' : 'Periksa koneksi'}</Button>
          {organizations !== null && <Field data-invalid={saveAttempted && !organizationId}>
            <FieldLabel>Organisasi Buffer</FieldLabel>
            <Select value={organizationId} onValueChange={setOrganizationId} disabled={saving}><SelectTrigger className="w-full" aria-invalid={saveAttempted && !organizationId}><SelectValue placeholder="Pilih organisasi" /></SelectTrigger><SelectContent>{organizations.map((organization) => <SelectItem key={organization.id} value={organization.id}>{organization.name}</SelectItem>)}</SelectContent></Select>
            {organizations.length === 0 && <FieldError>Tidak ada organisasi yang dapat diakses.</FieldError>}
            {saveAttempted && !organizationId && <FieldError>Pilih organisasi sebelum menyimpan.</FieldError>}
          </Field>}
          {error && <FieldError>{error}</FieldError>}
        </FieldGroup>
        <DialogFooter><Button variant="outline" disabled={saving} onClick={() => close(false)}>Batal</Button><Button disabled={saving} onClick={() => void save()}>Simpan koneksi</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
