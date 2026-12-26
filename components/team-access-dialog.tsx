'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Tabs, TabsList, TabsTrigger } from '@/components/motion/tabs'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Switch } from '@/components/ui/switch'
import { Skeleton } from '@/components/ui/skeleton'
import { Badge } from '@/components/reui/badge'
import { PAGE_ACCESS_GROUPS, type PagePermission, type PagePermissions } from '@/lib/pages'
import type { TeamMemberData } from './team-member-dialog'
import { clearCurrentUserCache } from '@/hooks/use-current-user'

const LEVELS: { value: PagePermission; label: string }[] = [
  { value: 'hide', label: 'Hide' }, { value: 'view', label: 'View' }, { value: 'edit', label: 'Edit' }, { value: 'manage', label: 'Manage' },
]
interface AccessResponse {
  member: { id: string; name: string; accountLevel: 'founder' | 'admin' | 'user' }
  pagePermissions: PagePermissions
  canManageDeviceConnections: boolean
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
  const [deviceGrant, setDeviceGrant] = useState(false)
  const [permissions, setPermissions] = useState<PagePermissions>({})
  const [accountLevel, setAccountLevel] = useState<'user' | 'admin'>('user')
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
      setDeviceGrant(data.canManageDeviceConnections === true)
      setAccountLevel(data.member.accountLevel === 'admin' ? 'admin' : 'user')
      setError('')
      setConflict(false)
    }).catch(error => { if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Akses anggota tidak dapat dimuat.') })
    return () => controller.abort()
  }, [member.id, retry])
  const founder = loaded?.member.accountLevel === 'founder'
  const allHidden = !Object.values(permissions).some(value => value !== 'hide')
  const save = async () => {
    setAttempted(true)
    if (!loaded || founder || (accountLevel === 'user' && allHidden) || saving) return
    setSaving(true)
    try {
      const response = await fetch(`/api/team/${member.id}/access`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ accountLevel, pagePermissions: permissions, expectedRevision: loaded.revision, ...(accountLevel === 'admin' && { canManageDeviceConnections: deviceGrant }) }) })
      const result: { error?: string } = await response.json()
      if (!response.ok) { setError(result.error ?? 'Akses belum dapat disimpan.'); setConflict(response.status === 409); return }
      clearCurrentUserCache()
      toast.success('Akses anggota diperbarui')
      await onChanged?.()
      onClose()
    } catch { setError('Akses belum dapat disimpan.') }
    finally { setSaving(false) }
  }
  return <DialogContent aria-describedby={undefined} className="sm:max-w-lg" showCloseButton={!saving} onInteractOutside={event => { if (saving) event.preventDefault() }} onEscapeKeyDown={event => { if (saving) event.preventDefault() }}>
    <DialogHeader><DialogTitle>Akses · {member.name}</DialogTitle></DialogHeader>
    {!loaded ? error ? <FieldError>{error}<Button variant="outline" size="sm" onClick={() => setRetry(value => value + 1)}>Coba lagi</Button></FieldError> : <div className="flex flex-col gap-3"><Skeleton className="h-12 w-full" /><Skeleton className="h-12 w-full" /><Skeleton className="h-12 w-full" /></div> : <FieldGroup>
      <Field className="flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:*:w-auto"><FieldLabel id="access-account-level" className="shrink-0 sm:text-[15px] sm:font-normal! sm:text-foreground!">Level akun</FieldLabel>{founder ? <Badge variant="outline">Founder</Badge> : <Tabs variant="pill" value={accountLevel} onValueChange={value => { setAccountLevel(value as 'user' | 'admin'); setError('') }}><TabsList aria-labelledby="access-account-level"><TabsTrigger value="user" disabled={saving}>User</TabsTrigger><TabsTrigger value="admin" disabled={saving}>Admin</TabsTrigger></TabsList></Tabs>}</Field>
      {!founder && accountLevel === 'admin' && <Field orientation="horizontal"><FieldLabel htmlFor="access-device-connections">Kelola koneksi perangkat</FieldLabel><Switch id="access-device-connections" checked={deviceGrant} onCheckedChange={setDeviceGrant} disabled={saving} /></Field>}
      {PAGE_ACCESS_GROUPS.flatMap(group => group.pages).map(page => <Field key={page.key} className="flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:*:w-auto">
          <FieldLabel className="shrink-0 sm:text-[15px] sm:font-normal! sm:text-foreground!" id={`access-label-${page.key.replace(/\W/g, '') || 'overview'}`}>{page.label}</FieldLabel>
          <Tabs variant="pill" value={founder || accountLevel === 'admin' ? 'manage' : permissions[page.key] ?? 'hide'} onValueChange={value => { setPermissions(before => ({ ...before, [page.key]: value as PagePermission })); setError('') }} className="min-w-0">
            <TabsList aria-labelledby={`access-label-${page.key.replace(/\W/g, '') || 'overview'}`}>
              {LEVELS.map(level => <TabsTrigger key={level.value} value={level.value} disabled={saving || founder || accountLevel === 'admin'}>{level.label}</TabsTrigger>)}
            </TabsList>
          </Tabs>
        </Field>)}
      {attempted && allHidden && !founder && accountLevel === 'user' && <FieldError>Berikan minimal satu halaman dengan akses View, Edit, atau Manage.</FieldError>}
      {error && <FieldError>{error}</FieldError>}
      {conflict && <Button variant="outline" disabled={saving} onClick={() => { setLoaded(null); setRetry(value => value + 1) }}>Muat akses terbaru</Button>}
    </FieldGroup>}
    <DialogFooter><Button variant="outline" disabled={saving} onClick={onClose}>Tutup</Button>{loaded && !founder && <Button disabled={saving} onClick={() => void save()}>{saving ? 'Menyimpan…' : 'Simpan akses'}</Button>}</DialogFooter>
  </DialogContent>
}
