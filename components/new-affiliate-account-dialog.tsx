'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

const PLATFORM_LABELS = { shopee: 'Shopee', tiktok: 'TikTok' } as const

export function NewAffiliateAccountDialog({ onChanged }: { onChanged?: () => void }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [name, setName] = useState('')
  const [platform, setPlatform] = useState<string | null>(null)
  const [notes, setNotes] = useState('')

  const nameFilled = name.trim().length > 0
  const platformFilled = platform !== null

  const resetForm = () => {
    setName('')
    setPlatform(null)
    setNotes('')
    setAttempted(false)
  }

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    if (!next) resetForm()
  }

  const handleSubmit = async () => {
    if (!nameFilled || !platformFilled) {
      setAttempted(true)
      return
    }
    setSaving(true)
    try {
      const res = await fetch('/api/affiliate-accounts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), platform, notes: notes.trim() }),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Gagal menambah akun affiliate')
        return
      }
      toast.success('Akun affiliate ditambahkan')
      resetForm()
      setOpen(false)
      onChanged?.()
      router.refresh()
    } catch {
      toast.error('Gagal menambah akun affiliate')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button>+ Tambah Akun Affiliate</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Akun Affiliate</DialogTitle>
          <DialogDescription>
            Registrasi satu orang pada satu program afiliasi (satu baris per program). Pemilik link — komisi cair ke sini.
          </DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <Field data-invalid={(attempted && !nameFilled) || undefined}>
            <FieldLabel htmlFor="affiliate-name">Nama</FieldLabel>
            <Input
              id="affiliate-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Rina"
              aria-invalid={attempted && !nameFilled ? true : undefined}
            />
            {attempted && !nameFilled && <FieldError>Nama wajib diisi.</FieldError>}
          </Field>
          <Field data-invalid={(attempted && !platformFilled) || undefined}>
            <FieldLabel>Platform</FieldLabel>
            <Select open={undefined} value={platform ?? undefined} onValueChange={setPlatform}>
              <SelectTrigger className="w-full" aria-invalid={attempted && !platformFilled ? true : undefined}>
                <SelectValue placeholder="Pilih program afiliasi" />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(PLATFORM_LABELS) as Array<keyof typeof PLATFORM_LABELS>).map((p) => (
                  <SelectItem key={p} value={p}>
                    {PLATFORM_LABELS[p]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {attempted && !platformFilled && <FieldError>Pilih platform terlebih dahulu.</FieldError>}
          </Field>
          <Field>
            <FieldLabel htmlFor="affiliate-notes">Catatan (opsional)</FieldLabel>
            <Input id="affiliate-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Mis. nama toko" />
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
