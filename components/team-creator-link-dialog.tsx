'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel } from '@/components/ui/alert-dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Field, FieldGroup, FieldLabel, FieldError } from '@/components/ui/field'
import { refreshCreatorRegistry } from '@/hooks/use-creator-registry'
interface Options { creators: { id: string; name: string; contentCount: number; submissionCount: number }[]; targets: { id: string; name: string; kind: 'staff' | 'freelance' }[] }
export function TeamCreatorLinkDialog() {
  const [open, setOpen] = useState(false), [confirm, setConfirm] = useState(false), [saving, setSaving] = useState(false)
  const [options, setOptions] = useState<Options>({ creators: [], targets: [] })
  const [creatorId, setCreatorId] = useState(''), [target, setTarget] = useState(''), [attempted, setAttempted] = useState(false)
  return <><Button variant="outline" onClick={async () => {
    try { const response = await fetch('/api/team/creator-link'); if (!response.ok) throw new Error('Gagal memuat hubungan Creator'); setOptions(await response.json() as Options); setCreatorId(''); setTarget(''); setAttempted(false); setOpen(true) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal memuat') }
  }}>Hubungkan Creator Lama</Button><Dialog open={open} onOpenChange={(next) => { if (!saving) setOpen(next) }}><DialogContent><DialogHeader><DialogTitle>Hubungkan Creator Lama</DialogTitle></DialogHeader><FieldGroup>
    <Field data-invalid={attempted && !creatorId}><FieldLabel>Creator lama</FieldLabel><Select value={creatorId} onValueChange={setCreatorId}><SelectTrigger aria-invalid={attempted && !creatorId}><SelectValue placeholder="Pilih identitas lama" /></SelectTrigger><SelectContent>{options.creators.map((row) => <SelectItem key={row.id} value={row.id}>{row.name} · {row.contentCount} Content · {row.submissionCount} kiriman · {row.id}</SelectItem>)}</SelectContent></Select>{attempted && !creatorId && <FieldError>Pilih Creator lama.</FieldError>}</Field>
    <Field data-invalid={attempted && !target}><FieldLabel>Anggota Team</FieldLabel><Select value={target} onValueChange={setTarget}><SelectTrigger aria-invalid={attempted && !target}><SelectValue placeholder="Pilih anggota" /></SelectTrigger><SelectContent>{options.targets.map((row) => <SelectItem key={`${row.kind}:${row.id}`} value={`${row.kind}:${row.id}`}>{row.name} · {row.kind === 'staff' ? 'Staff' : 'Creator'} · {row.id}</SelectItem>)}</SelectContent></Select>{attempted && !target && <FieldError>Pilih anggota Team.</FieldError>}</Field>
    <p className="text-sm text-muted-foreground">Penghubungan dilakukan eksplisit, bukan berdasarkan kecocokan nama. Profil Creator yang sudah mempunyai kiriman tidak dapat dipindahkan.</p><Button onClick={() => { setAttempted(true); if (creatorId && target) setConfirm(true) }}>Hubungkan</Button>
  </FieldGroup></DialogContent></Dialog><AlertDialog open={confirm} onOpenChange={(next) => { if (!saving) setConfirm(next) }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Hubungkan identitas ini?</AlertDialogTitle><AlertDialogDescription>Creator {options.creators.find((row) => row.id === creatorId)?.name} akan terhubung ke {options.targets.find((row) => `${row.kind}:${row.id}` === target)?.name}. ID atribusi Content lama dipertahankan. Nama Staff mengikuti anggota Team. Hubungan sebelumnya tidak menghapus Content lama.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={saving}>Batal</AlertDialogCancel><Button disabled={saving} onClick={async () => {
    setSaving(true)
    const separator = target.indexOf(':')
    try { const response = await fetch('/api/team/creator-link', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ creatorId, kind: target.slice(0, separator), targetId: target.slice(separator + 1) }) }); const data: { error?: string } = await response.json(); if (!response.ok) throw new Error(data.error); setConfirm(false); setOpen(false); void refreshCreatorRegistry(); window.dispatchEvent(new Event('team-creator-linked')); toast.success('Creator lama terhubung ke Team') }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menghubungkan') } finally { setSaving(false) }
  }}>Konfirmasi</Button></AlertDialogFooter></AlertDialogContent></AlertDialog></>
}
