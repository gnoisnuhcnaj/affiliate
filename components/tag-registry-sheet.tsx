'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogClose } from '@/components/ui/dialog'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { NewActionButton } from '@/components/new-action-button'
import { MoreVerticalIcon, PlusIcon, XIcon } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Field, FieldGroup, FieldLabel, FieldError } from '@/components/ui/field'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Badge } from '@/components/reui/badge'
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel } from '@/components/ui/alert-dialog'
import { TAG_COLORS, TAG_COLOR_LABELS, TAG_BADGE_VARIANTS, type RegisteredTag, type TagColor } from '@/lib/tag-registry'
import { refreshTagRegistry, useTagRegistry } from '@/hooks/use-tag-registry'
import { useCurrentUser } from '@/hooks/use-current-user'

export function TagRegistrySheet() {
  const { tags, error } = useTagRegistry()
  const { user } = useCurrentUser()
  const isAdmin = user?.role === 'admin'
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<RegisteredTag | null>(null)
  const [name, setName] = useState('')
  const [color, setColor] = useState<TagColor | ''>('')
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [target, setTarget] = useState<RegisteredTag | null>(null)
  const [search, setSearch] = useState('')
  const reset = () => { setEditing(null); setName(''); setColor(''); setAttempted(false) }
  const save = async () => {
    setAttempted(true)
    if (!name.trim() || name.trim().length > 64 || !color) return
    setSaving(true)
    try {
      const response = await fetch(editing ? `/api/tags/${editing.id}` : '/api/tags', { method: editing ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, color, ...(editing ? { expectedRevision: editing.revision } : {}) }) })
      const data: { error?: string } = await response.json()
      if (!response.ok) throw new Error(data.error ?? 'Gagal menyimpan Tag')
      reset(); setFormOpen(false); refreshTagRegistry(); toast.success('Tag tersimpan')
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan Tag') } finally { setSaving(false) }
  }
  return <Dialog onOpenChange={(open) => { if (!open) { reset(); setFormOpen(false) } }}><DialogTrigger asChild><Button variant="outline">Tag</Button></DialogTrigger><DialogContent aria-describedby={undefined} showCloseButton={false} className="flex h-[min(680px,85dvh)] flex-col bg-transparent p-0 ring-0 sm:max-w-4xl">
    <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto md:grid-cols-[minmax(0,1fr)_minmax(0,34%)]">
      <Card className="min-h-0 min-w-0 flex-1 border-2 border-border"><CardContent className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><DialogHeader><DialogTitle className="text-2xl font-bold">Register Tag</DialogTitle></DialogHeader><div className="flex items-center gap-1">{isAdmin && <NewActionButton size="sm" disabled={saving} onClick={() => { reset(); setFormOpen(true) }}><PlusIcon data-icon="inline-start" />New</NewActionButton>}<DialogClose asChild><Button variant="ghost" size="icon-sm" aria-label="Tutup Register Tag"><XIcon /></Button></DialogClose></div></div>
      <Input aria-label="Cari Tag" placeholder="Cari Tag" value={search} onChange={(event) => setSearch(event.target.value)} />
      {error && <FieldError>Gagal memuat Tag.</FieldError>}
      {/* Reuse c-table-14's Card / Table composition with registry data. */}
      <Card className="min-h-0 md:flex-1 p-0"><CardContent className="overflow-auto p-0"><Table>
        <TableHeader><TableRow><TableHead>Tag</TableHead><TableHead>Warna</TableHead><TableHead>Status</TableHead>{isAdmin && <TableHead className="w-12 min-w-12 max-w-12 px-2" />}</TableRow></TableHeader>
        <TableBody>
          {tags.filter((tag) => tag.name.toLowerCase().includes(search.toLowerCase())).map((tag) => <TableRow key={tag.id}>
            <TableCell><Badge variant={TAG_BADGE_VARIANTS[tag.color]}>{tag.name}</Badge></TableCell>
            <TableCell><Badge variant="outline" size="xs">{TAG_COLOR_LABELS[tag.color]}</Badge></TableCell>
            <TableCell><Badge variant={tag.archivedAt ? 'invert' : 'success-light'} size="sm">{tag.archivedAt ? 'Arsip' : 'Aktif'}</Badge></TableCell>
            {isAdmin && <TableCell className="w-12 min-w-12 max-w-12 px-2 text-right"><DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" disabled={saving} aria-label={`Aksi Tag ${tag.name}`}><MoreVerticalIcon /></Button></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuGroup><DropdownMenuItem onSelect={() => { setEditing(tag); setName(tag.name); setColor(tag.color); setAttempted(false); setFormOpen(true) }}>Edit</DropdownMenuItem></DropdownMenuGroup><DropdownMenuSeparator /><DropdownMenuGroup><DropdownMenuItem variant={tag.archivedAt ? 'default' : 'destructive'} onSelect={() => setTarget(tag)}>{tag.archivedAt ? 'Aktifkan' : 'Arsipkan'}</DropdownMenuItem></DropdownMenuGroup></DropdownMenuContent></DropdownMenu></TableCell>}
          </TableRow>)}
          {!tags.some((tag) => tag.name.toLowerCase().includes(search.toLowerCase())) && <TableRow><TableCell colSpan={isAdmin ? 4 : 3} className="text-center text-muted-foreground">{tags.length ? 'Tidak ada Tag yang cocok.' : 'Belum ada Tag terdaftar.'}</TableCell></TableRow>}
        </TableBody>
      </Table></CardContent></Card>
      </CardContent></Card>
      {isAdmin && formOpen && <Card className="min-w-0 border-2 border-border"><CardHeader><CardTitle className="text-2xl font-bold">{editing ? 'Edit' : 'New'}</CardTitle></CardHeader><CardContent><FieldGroup><Field data-invalid={attempted && (!name.trim() || name.trim().length > 64)}><FieldLabel htmlFor="registry-tag-name">Name Tag</FieldLabel><Input id="registry-tag-name" value={name} disabled={saving} aria-invalid={attempted && (!name.trim() || name.trim().length > 64)} onChange={(event) => setName(event.target.value)} />{attempted && (!name.trim() || name.trim().length > 64) && <FieldError>Nama wajib diisi, maksimal 64 karakter.</FieldError>}</Field>
        <Field data-invalid={attempted && !color}><FieldLabel>Warna</FieldLabel><Select value={color} onValueChange={(next) => setColor(next as TagColor)} disabled={saving}><SelectTrigger aria-invalid={attempted && !color}><SelectValue placeholder="Pilih warna" /></SelectTrigger><SelectContent><SelectGroup>{TAG_COLORS.map((key) => <SelectItem key={key} value={key}><Badge variant={TAG_BADGE_VARIANTS[key]}>{TAG_COLOR_LABELS[key]}</Badge></SelectItem>)}</SelectGroup></SelectContent></Select>{attempted && !color && <FieldError>Warna wajib dipilih.</FieldError>}</Field>
        <div className="flex justify-end gap-2"><Button variant="outline" disabled={saving} onClick={() => { reset(); setFormOpen(false) }}>Batal</Button><Button disabled={saving} onClick={() => void save()}>Simpan</Button></div>
      </FieldGroup></CardContent></Card>}
    </div>
    <AlertDialog open={target !== null} onOpenChange={(open) => { if (!open && !saving) setTarget(null) }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{target?.archivedAt ? 'Aktifkan' : 'Arsipkan'} Tag?</AlertDialogTitle><AlertDialogDescription>Tag pada Content lama tetap tersimpan. Tag arsip tidak dapat dipilih untuk hubungan baru.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={saving}>Batal</AlertDialogCancel><Button disabled={saving} onClick={async () => { if (!target) return; setSaving(true); try { const response = await fetch(`/api/tags/${target.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ archived: !target.archivedAt, expectedRevision: target.revision }) }); if (!response.ok) throw new Error('Tag sudah berubah'); setTarget(null); refreshTagRegistry() } catch { toast.error('Gagal mengubah arsip Tag') } finally { setSaving(false) } }}>Konfirmasi</Button></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </DialogContent></Dialog>
}
