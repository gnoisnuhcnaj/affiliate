'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Tabs, TabsList, TabsTrigger } from '@/components/motion/tabs'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Skeleton } from '@/components/ui/skeleton'
import { Badge } from '@/components/reui/badge'
import { PAGE_ACCESS_GROUPS, type PagePermission, type PagePermissions } from '@/lib/pages'
import type { TeamMemberData } from './team-member-dialog'
import { clearCurrentUserCache } from '@/hooks/use-current-user'

const LEVELS: { value: PagePermission; label: string }[] = [
  { value: 'hide', label: 'Hide' }, { value: 'view', label: 'View' }, { value: 'edit', label: 'Edit' }, { value: 'manage', label: 'Manage' },
]
interface AccessResponse {
  member: { id: string; name: string; accountLevel: 'founder' | 'admin' }
  pagePermissions: PagePermissions
  revision: string
}

export function TeamAccessDialog({ member, onClose, onChanged }: {
  member: TeamMemberData | null
  onClose: () => void
  onChanged?: () => unknown | Promise<unknown>
}) {
  return <Dialog open={!!member} onOpenChange={open => { if (!open) onClose() }}>
    {member && <TeamAccessContent key={member.id} member={member} onClose={onClose} onChanged={onChanged} />}
  </Dialog>
}

function TeamAccessContent({ member, onClose, onChanged }: {
  member: TeamMemberData
  onClose: () => void
  onChanged?: () => unknown | Promise<unknown>
}) {
  const [loaded, setLoaded] = useState<AccessResponse | null>(null)
  const [permissions, setPermissions] = useState<PagePermissions>({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [retry, setRetry] = useState(0)
  const [conflict, setConflict] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    void fetch(`/api/team/${member.id}/access`, { cache: 'no-store', signal: controller.signal }).then(async response => {
      const data: AccessResponse & { error?: string } = await response.json()
      if (!response.ok) throw new Error(data.error ?? 'Akses anggota tidak dapat dimuat.')
      if (controller.signal.aborted) return
      setLoaded(data)
      setPermissions(data.pagePermissions)
      setError('')
      setConflict(false)
    }).catch(error => { if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Akses anggota tidak dapat dimuat.') })
    return () => controller.abort()
  }, [member.id, retry])
  const founder = loaded?.member.accountLevel === 'founder'
  const allHidden = !Object.values(permissions).some(value => value !== 'hide')
  const save = async () => {
    setAttempted(true)
    if (!loaded || founder || allHidden || saving) return
    setSaving(true)
    try {
      const response = await fetch(`/api/team/${member.id}/access`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pagePermissions: permissions, expectedRevision: loaded.revision }) })
      const result: { error?: string } = await response.json()
      if (!response.ok) { setError(result.error ?? 'Akses belum dapat disimpan.'); setConflict(response.status === 409); return }
      clearCurrentUserCache()
      toast.success('Akses anggota diperbarui')
      await onChanged?.()
      onClose()
    } catch { setError('Akses belum dapat disimpan.') }
    finally { setSaving(false) }
  }
  return <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl" showCloseButton={!saving} onInteractOutside={event => { if (saving) event.preventDefault() }} onEscapeKeyDown={event => { if (saving) event.preventDefault() }}>
    <DialogHeader><DialogTitle>Akses · {member.name}</DialogTitle><DialogDescription>Pengaturan akses halaman hanya dapat diubah oleh Founder.</DialogDescription></DialogHeader>
    {!loaded ? error ? <FieldError>{error}<Button variant="outline" size="sm" onClick={() => setRetry(value => value + 1)}>Coba lagi</Button></FieldError> : <div className="flex flex-col gap-3"><Skeleton className="h-12 w-full" /><Skeleton className="h-12 w-full" /><Skeleton className="h-12 w-full" /></div> : <FieldGroup>
      <Field><FieldLabel>Level akun</FieldLabel><Badge variant="outline">{founder ? 'Founder' : 'Admin'}</Badge><FieldDescription>{founder ? 'Founder selalu memiliki akses penuh. Status Founder tidak dapat diubah melalui pengaturan halaman.' : 'Admin mengikuti izin per halaman. Manage Team tidak memberikan izin mengubah akses anggota.'}</FieldDescription></Field>
      <p className="text-xs text-muted-foreground">Hide: tidak terlihat. View: melihat. Edit: tambah/ubah. Manage: termasuk hapus, arsip, dan pengaturan.</p>
      {PAGE_ACCESS_GROUPS.map(group => <div key={group.label} className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold">{group.label}</h3>
        {group.pages.map(page => <Field key={page.key} orientation="responsive" className="items-center">
          <FieldLabel id={`access-label-${page.key.replace(/\W/g, '') || 'overview'}`}>{page.label}</FieldLabel>
          <Tabs variant="pill" value={founder ? 'manage' : permissions[page.key] ?? 'hide'} onValueChange={value => { setPermissions(before => ({ ...before, [page.key]: value as PagePermission })); setError('') }} className="min-w-0">
            <TabsList aria-labelledby={`access-label-${page.key.replace(/\W/g, '') || 'overview'}`}>
              {LEVELS.map(level => <TabsTrigger key={level.value} value={level.value} disabled={saving || founder}>{level.label}</TabsTrigger>)}
            </TabsList>
          </Tabs>
        </Field>)}
      </div>)}
      {attempted && allHidden && !founder && <FieldError>Berikan minimal satu halaman dengan akses View, Edit, atau Manage.</FieldError>}
      {error && <FieldError>{error}</FieldError>}
      {conflict && <Button variant="outline" disabled={saving} onClick={() => { setLoaded(null); setRetry(value => value + 1) }}>Muat akses terbaru</Button>}
    </FieldGroup>}
    <DialogFooter><Button variant="outline" disabled={saving} onClick={onClose}>Tutup</Button>{loaded && !founder && <Button disabled={saving} onClick={() => void save()}>{saving ? 'Menyimpan…' : 'Simpan akses'}</Button>}</DialogFooter>
  </DialogContent>
}
