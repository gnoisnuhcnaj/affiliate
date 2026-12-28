'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { MoreVerticalIcon, PlusIcon } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { NewActionButton } from '@/components/new-action-button'
import { SETTINGS_BLOCK, SETTINGS_FOOTER_BUTTONS, SETTINGS_HEADING, SETTINGS_SEARCH } from '@/lib/settings-list-styles'
import { cn } from '@/lib/utils'
import { Input } from '@/components/ui/input'
import { Field, FieldGroup, FieldLabel, FieldError } from '@/components/ui/field'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel } from '@/components/ui/alert-dialog'
import { Badge } from '@/components/reui/badge'
import { CREATOR_STATUSES, CREATOR_STATUS_LABELS, validateCreator, type CreatorStatus, type CreatorView } from '@/lib/creators'
import { refreshCreatorRegistry, useCreatorRegistry } from '@/hooks/use-creator-registry'
import { useCurrentUser } from '@/hooks/use-current-user'

export function CreatorRegistryDialog() {
  const { creators, error } = useCreatorRegistry()
  const { user } = useCurrentUser()
  const isAdmin = user?.role === 'admin'
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<CreatorView | null>(null)
  const [name, setName] = useState('')
  const [status, setStatus] = useState<CreatorStatus | ''>('')
  const [dateJoin, setDateJoin] = useState('')
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [target, setTarget] = useState<CreatorView | null>(null)
  const [search, setSearch] = useState('')
  const reset = () => { setEditing(null); setName(''); setStatus(''); setDateJoin(''); setAttempted(false) }
  let dateValid = false
  try { validateCreator({ name: 'valid', employmentStatus: 'fulltime', dateJoin }); dateValid = true } catch { /* Field validation below. */ }
  const save = async () => {
    setAttempted(true)
    try { validateCreator({ name, employmentStatus: status, dateJoin }) } catch { return }
    setSaving(true)
    try {
      const response = await fetch(editing ? `/api/creators/${editing.id}` : '/api/creators', { method: editing ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, employmentStatus: status, dateJoin, ...(editing ? { expectedRevision: editing.revision } : {}) }) })
      const data: { error?: string } = await response.json()
      if (!response.ok) throw new Error(data.error ?? 'Gagal menyimpan Creator')
      reset(); setFormOpen(false); void refreshCreatorRegistry(); toast.success('Creator tersimpan')
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan Creator') } finally { setSaving(false) }
  }
  const filtered = creators.filter((creator) => creator.name.toLowerCase().includes(search.toLowerCase()))
  return <Dialog onOpenChange={(open) => { if (!open) { reset(); setFormOpen(false) } }}><DialogTrigger asChild><Button variant="outline">Creator</Button></DialogTrigger><DialogContent aria-describedby={undefined} className="sm:max-w-4xl">
    <DialogHeader className="flex-row items-center justify-between gap-3"><DialogTitle>Register Creator</DialogTitle>{isAdmin && <NewActionButton className="h-11 rounded-full px-5" disabled={saving} onClick={() => { reset(); setFormOpen(true) }}><PlusIcon data-icon="inline-start" />New</NewActionButton>}</DialogHeader>
    <div className={cn('grid items-start gap-5', isAdmin && formOpen && 'md:grid-cols-[minmax(0,1fr)_minmax(0,38%)]')}>
      <div className="flex min-w-0 flex-col gap-4">
        <Input className={SETTINGS_SEARCH} aria-label="Cari Creator" placeholder="Cari Creator" value={search} onChange={(event) => setSearch(event.target.value)} />
        {error && <FieldError>Gagal memuat Creator.</FieldError>}
        <div className={cn(SETTINGS_BLOCK, 'overflow-x-auto p-0 [&_td:first-child]:pl-5 [&_th:first-child]:pl-5')}><Table><TableHeader><TableRow><TableHead>Nama</TableHead><TableHead>Status</TableHead><TableHead>Date Join</TableHead><TableHead>Keadaan</TableHead>{isAdmin && <TableHead className="w-12 min-w-12 max-w-12 px-2" />}</TableRow></TableHeader><TableBody>
          {filtered.map((creator) => <TableRow key={creator.id}><TableCell>{creator.name}</TableCell><TableCell><Badge variant="outline">{creator.employmentStatus ? CREATOR_STATUS_LABELS[creator.employmentStatus] : 'Staff'}</Badge></TableCell><TableCell>{creator.dateJoin?.split('-').reverse().join('/') ?? '—'}</TableCell><TableCell><Badge variant={creator.archivedAt ? 'invert' : 'success-light'} size="sm">{creator.archivedAt ? 'Arsip' : 'Aktif'}</Badge></TableCell>{isAdmin && <TableCell className="w-12 min-w-12 max-w-12 px-2 text-right"><DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" disabled={saving} aria-label={`Aksi Creator ${creator.name}`}><MoreVerticalIcon /></Button></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuGroup><DropdownMenuItem onSelect={() => { setEditing(creator); setName(creator.name); setStatus(creator.employmentStatus ?? ''); setDateJoin(creator.dateJoin ?? ''); setAttempted(false); setFormOpen(true) }}>Edit</DropdownMenuItem></DropdownMenuGroup><DropdownMenuSeparator /><DropdownMenuGroup><DropdownMenuItem variant={creator.archivedAt ? 'default' : 'destructive'} onSelect={() => setTarget(creator)}>{creator.archivedAt ? 'Aktifkan' : 'Arsipkan'}</DropdownMenuItem></DropdownMenuGroup></DropdownMenuContent></DropdownMenu></TableCell>}</TableRow>)}
          {!filtered.length && <TableRow><TableCell colSpan={isAdmin ? 5 : 4} className="text-center text-muted-foreground">Belum ada Creator yang cocok.</TableCell></TableRow>}
        </TableBody></Table></div>
      </div>
      {isAdmin && formOpen && <div className="order-first flex min-w-0 flex-col gap-3 md:order-none"><p className={SETTINGS_HEADING}>{editing ? 'Edit Creator' : 'Creator baru'}</p><FieldGroup>
        <Field className="settings-required" data-invalid={attempted && (!name.trim() || name.trim().length > 128)}><FieldLabel htmlFor="creator-name">Nama</FieldLabel><Input id="creator-name" placeholder="Isi nama Creator" value={name} disabled={saving} aria-invalid={attempted && (!name.trim() || name.trim().length > 128)} onChange={(event) => setName(event.target.value)} />{attempted && (!name.trim() || name.trim().length > 128) && <FieldError>Nama wajib diisi, maksimal 128 karakter.</FieldError>}</Field>
        <Field className="settings-required" data-invalid={attempted && !status}><FieldLabel>Status</FieldLabel><Select value={status} disabled={saving} onValueChange={(value) => setStatus(value as CreatorStatus)}><SelectTrigger aria-invalid={attempted && !status}><SelectValue placeholder="Pilih status" /></SelectTrigger><SelectContent><SelectGroup>{CREATOR_STATUSES.map((value) => <SelectItem key={value} value={value}>{CREATOR_STATUS_LABELS[value]}</SelectItem>)}</SelectGroup></SelectContent></Select>{attempted && !status && <FieldError>Status wajib dipilih.</FieldError>}</Field>
        <Field data-invalid={attempted && !dateValid}><FieldLabel htmlFor="creator-date-join">Date Join</FieldLabel><Input id="creator-date-join" type="date" value={dateJoin} disabled={saving} aria-invalid={attempted && !dateValid} onChange={(event) => setDateJoin(event.target.value)} />{attempted && !dateValid && <FieldError>Date Join wajib berupa tanggal valid.</FieldError>}</Field>
      </FieldGroup><div className={cn(SETTINGS_FOOTER_BUTTONS, 'flex gap-2')}><Button variant="outline" disabled={saving} onClick={() => { reset(); setFormOpen(false) }}>Batal</Button><Button disabled={saving} onClick={() => void save()}>Simpan</Button></div></div>}
    </div>
    <AlertDialog open={target !== null} onOpenChange={(open) => { if (!open && !saving) setTarget(null) }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{target?.archivedAt ? 'Aktifkan' : 'Arsipkan'} Creator?</AlertDialogTitle><AlertDialogDescription>Creator pada Content lama tetap tersimpan. Creator arsip tidak dapat dipilih untuk Content lain.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={saving}>Batal</AlertDialogCancel><Button disabled={saving} onClick={async () => { if (!target) return; setSaving(true); try { const response = await fetch(`/api/creators/${target.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ archived: !target.archivedAt, expectedRevision: target.revision }) }); if (!response.ok) throw new Error('changed'); setTarget(null); void refreshCreatorRegistry() } catch { toast.error('Gagal mengubah arsip Creator') } finally { setSaving(false) } }}>Konfirmasi</Button></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </DialogContent></Dialog>
}
