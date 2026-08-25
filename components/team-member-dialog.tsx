'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

const TYPE_LABELS = { staff: 'Staff', agent: 'Agent' } as const

export interface TeamMemberData {
  id: string
  name: string
  type: string
  status: string
  notes: string | null
}

/**
 * Controlled create/edit dialog for one Anggota Tim. `member === null` means
 * create mode; pass an existing member to edit it.
 */
export function TeamMemberDialog({
  member,
  open,
  onOpenChange,
  onChanged,
}: {
  member: TeamMemberData | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onChanged?: () => void
}) {
  const [saving, setSaving] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [name, setName] = useState('')
  const [type, setType] = useState<string | null>(null)
  const [notes, setNotes] = useState('')

  // Reseed the form each time the dialog opens for a different target.
  useEffect(() => {
    if (!open) return
    setName(member?.name ?? '')
    setType(member?.type ?? null)
    setNotes(member?.notes ?? '')
    setAttempted(false)
  }, [open, member])

  const nameFilled = name.trim().length > 0
  const typeFilled = type !== null

  const handleSubmit = async () => {
    if (!nameFilled || !typeFilled) {
      setAttempted(true)
      return
    }
    setSaving(true)
    try {
      const res = member
        ? await fetch(`/api/team/${member.id}`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ name: name.trim(), type, notes: notes.trim() }),
          })
        : await fetch('/api/team', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ name: name.trim(), type, notes: notes.trim() }),
          })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Gagal menyimpan anggota tim')
        return
      }
      toast.success(member ? 'Anggota tim diperbarui' : 'Anggota tim ditambahkan')
      onOpenChange(false)
      onChanged?.()
    } catch {
      toast.error('Gagal menyimpan anggota tim')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{member ? 'Edit Anggota Tim' : 'Anggota Tim'}</DialogTitle>
          <DialogDescription>
            {member
              ? 'Perbarui data anggota. Menonaktifkan dilakukan lewat aksi baris di tabel.'
              : 'Daftarkan pelaku operasional — staff eksekutor konten atau identitas agent.'}
          </DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <Field data-invalid={(attempted && !nameFilled) || undefined}>
            <FieldLabel htmlFor="team-name">Nama</FieldLabel>
            <Input
              id="team-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Rina"
              aria-invalid={attempted && !nameFilled ? true : undefined}
            />
            {attempted && !nameFilled && <FieldError>Nama wajib diisi.</FieldError>}
          </Field>
          <Field data-invalid={(attempted && !typeFilled) || undefined}>
            <FieldLabel>Tipe</FieldLabel>
            <Select value={type ?? undefined} onValueChange={setType}>
              <SelectTrigger className="w-full" aria-invalid={attempted && !typeFilled ? true : undefined}>
                <SelectValue placeholder="Pilih tipe anggota" />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(TYPE_LABELS) as Array<keyof typeof TYPE_LABELS>).map((t) => (
                  <SelectItem key={t} value={t}>
                    {TYPE_LABELS[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {attempted && !typeFilled && <FieldError>Pilih tipe terlebih dahulu.</FieldError>}
          </Field>
          <Field>
            <FieldLabel htmlFor="team-notes">Catatan (opsional)</FieldLabel>
            <Input
              id="team-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Mis. handle yang dipegang"
            />
          </Field>
        </FieldGroup>
        <DialogFooter>
          <Button onClick={handleSubmit} disabled={saving}>
            {saving ? 'Menyimpan...' : 'Simpan'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
