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

export const PLATFORM_LABELS: Record<string, string> = {
  threads: 'Threads',
  facebook: 'Facebook',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  shopee: 'Shopee',
}

const PLATFORM_KEYS = Object.keys(PLATFORM_LABELS)

const HANDLER_LABELS = { agent: 'Agent', staff: 'Staff' } as const

export interface SocialAccountData {
  id: string
  name: string
  platform: string
  handledBy: string
  status: string
  notes: string | null
}

/** Controlled create/edit dialog for one Akun Sosmed. `account === null` = create mode. */
export function SocialAccountDialog({
  account,
  open,
  onOpenChange,
  onChanged,
}: {
  account: SocialAccountData | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onChanged?: () => void
}) {
  const [saving, setSaving] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [name, setName] = useState('')
  const [platform, setPlatform] = useState<string | null>(null)
  const [handledBy, setHandledBy] = useState<string>('staff')
  const [notes, setNotes] = useState('')

  useEffect(() => {
    if (!open) return
    setName(account?.name ?? '')
    setPlatform(account?.platform ?? null)
    setHandledBy(account?.handledBy ?? 'staff')
    setNotes(account?.notes ?? '')
    setAttempted(false)
  }, [open, account])

  const nameFilled = name.trim().length > 0
  const platformFilled = platform !== null

  const handleSubmit = async () => {
    if (!nameFilled || !platformFilled) {
      setAttempted(true)
      return
    }
    setSaving(true)
    try {
      const payload = { name: name.trim(), platform, handledBy, notes: notes.trim() }
      const res = account
        ? await fetch(`/api/social-accounts/${account.id}`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          })
        : await fetch('/api/social-accounts', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Gagal menyimpan akun sosmed')
        return
      }
      toast.success(account ? 'Akun sosmed diperbarui' : 'Akun sosmed ditambahkan')
      onOpenChange(false)
      onChanged?.()
    } catch {
      toast.error('Gagal menyimpan akun sosmed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{account ? 'Edit Akun Sosmed' : 'Akun Sosmed'}</DialogTitle>
          <DialogDescription>
            Akun platform yang dipakai memublikasikan konten organik — berbeda dari Akun Threads dan Akun Affiliate.
          </DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <Field data-invalid={(attempted && !nameFilled) || undefined}>
            <FieldLabel htmlFor="social-name">Nama / Handle</FieldLabel>
            <Input
              id="social-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="@livougroup"
              aria-invalid={attempted && !nameFilled ? true : undefined}
            />
            {attempted && !nameFilled && <FieldError>Nama wajib diisi.</FieldError>}
          </Field>
          <Field data-invalid={(attempted && !platformFilled) || undefined}>
            <FieldLabel>Platform</FieldLabel>
            <Select value={platform ?? undefined} onValueChange={setPlatform}>
              <SelectTrigger className="w-full" aria-invalid={attempted && !platformFilled ? true : undefined}>
                <SelectValue placeholder="Pilih platform" />
              </SelectTrigger>
              <SelectContent>
                {PLATFORM_KEYS.map((p) => (
                  <SelectItem key={p} value={p}>
                    {PLATFORM_LABELS[p]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {attempted && !platformFilled && <FieldError>Pilih platform terlebih dahulu.</FieldError>}
          </Field>
          <Field>
            <FieldLabel>Ditangani</FieldLabel>
            <Select value={handledBy} onValueChange={setHandledBy}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(HANDLER_LABELS) as Array<keyof typeof HANDLER_LABELS>).map((h) => (
                  <SelectItem key={h} value={h}>
                    {HANDLER_LABELS[h]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="social-notes">Catatan (opsional)</FieldLabel>
            <Input id="social-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Mis. halaman utama brand" />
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
