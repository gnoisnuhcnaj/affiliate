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
import { Textarea } from '@/components/ui/textarea'

export const ACCOUNT_VIEW = '/api/accounts'

export interface AccountData {
  id: string
  platform: string
  username: string
  email: string | null
  persona: string | null
  pic: string | null
  hasPassword: boolean
  dailyLimit: number | null
  handledBy: string | null
  status: string
  archivedAt: string | null
  createdAt: string
}

const PLATFORM_SUGGESTIONS = ['threads', 'facebook', 'instagram', 'tiktok', 'shopee']

/** Controlled create/edit dialog for one registry Akun. `account === null` = create mode. */
export function AccountFormDialog({
  account,
  open,
  onOpenChange,
  onChanged,
}: {
  account: AccountData | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onChanged?: () => void
}) {
  const [saving, setSaving] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [platform, setPlatform] = useState('')
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [persona, setPersona] = useState('')
  const [pic, setPic] = useState('')
  const [dailyLimit, setDailyLimit] = useState('')
  const [handledBy, setHandledBy] = useState<string>('none')
  const [status, setStatus] = useState('active')

  useEffect(() => {
    if (!open) return
    setPlatform(account?.platform ?? '')
    setUsername(account?.username ?? '')
    setEmail(account?.email ?? '')
    setPassword('') // edit: blank = keep the stored password (never echoed back)
    setPersona(account?.persona ?? '')
    setPic(account?.pic ?? '')
    setDailyLimit(account?.dailyLimit === null ? '' : String(account?.dailyLimit ?? ''))
    setHandledBy(account?.handledBy ?? 'none')
    setStatus(account?.status ?? 'active')
    setAttempted(false)
  }, [open, account])

  const platformFilled = platform.trim().length > 0
  const usernameFilled = username.trim().length > 0
  const limitInvalid = dailyLimit.trim() !== '' && (!Number.isInteger(Number(dailyLimit)) || Number(dailyLimit) < 0)

  const handleSubmit = async () => {
    if (!platformFilled || !usernameFilled || limitInvalid) {
      setAttempted(true)
      return
    }
    setSaving(true)
    try {
      const payload: Record<string, unknown> = {
        platform: platform.trim(),
        username: username.trim(),
        email: email.trim() || null,
        persona: persona.trim() || null,
        pic: pic.trim() || null,
        handledBy: handledBy === 'none' ? null : handledBy,
        status,
      }
      if (password) payload.password = password
      if (dailyLimit.trim()) {
        payload.dailyLimit = Number(dailyLimit)
      } else {
        payload.dailyLimit = null
      }

      const res = account
        ? await fetch(`${ACCOUNT_VIEW}/${account.id}`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          })
        : await fetch(ACCOUNT_VIEW, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Gagal menyimpan akun')
        return
      }
      toast.success(account ? 'Akun diperbarui — perubahan tercatat di riwayat' : 'Akun ditambahkan')
      onOpenChange(false)
      onChanged?.()
    } catch {
      toast.error('Gagal menyimpan akun')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{account ? 'Edit Akun' : 'Tambah Akun'}</DialogTitle>
          <DialogDescription>
            Registry login milik tim. Password tersimpan terenkripsi; tiap perubahan tercatat di Riwayat Akun.
          </DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <Field data-invalid={(attempted && !platformFilled) || undefined}>
            <FieldLabel htmlFor="account-platform">Platform</FieldLabel>
            <Input
              id="account-platform"
              value={platform}
              onChange={(e) => setPlatform(e.target.value)}
              placeholder="Mis. threads atau gmail"
              aria-invalid={attempted && !platformFilled ? true : undefined}
            />
            <div className="flex flex-wrap gap-1">
              {PLATFORM_SUGGESTIONS.map((p) => (
                <Button key={p} type="button" variant="outline" size="xs" onClick={() => setPlatform(p)}>
                  {p}
                </Button>
              ))}
            </div>
            {attempted && !platformFilled && <FieldError>Platform wajib diisi.</FieldError>}
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field data-invalid={(attempted && !usernameFilled) || undefined}>
              <FieldLabel htmlFor="account-username">Username</FieldLabel>
              <Input
                id="account-username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="@livougroup"
                aria-invalid={attempted && !usernameFilled ? true : undefined}
              />
              {attempted && !usernameFilled && <FieldError>Username wajib diisi.</FieldError>}
            </Field>
            <Field>
              <FieldLabel htmlFor="account-email">Email (opsional)</FieldLabel>
              <Input
                id="account-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="akun@email.com"
              />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor="account-password">Password {account ? '(biarkan kosong untuk tetap)' : '(opsional)'}</FieldLabel>
            <Input
              id="account-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={account ? '••••••••' : 'Kosongkan bila belum ada'}
              autoComplete="new-password"
            />
            {account && hasPasswordNote(account.hasPassword)}
          </Field>
          <Field>
            <FieldLabel htmlFor="account-persona">Persona (opsional)</FieldLabel>
            <Textarea
              id="account-persona"
              rows={2}
              value={persona}
              onChange={(e) => setPersona(e.target.value)}
              placeholder="Mis. ibu muda 30-an, suka promo & review jujur"
            />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="account-pic">PIC (opsional)</FieldLabel>
              <Input id="account-pic" value={pic} onChange={(e) => setPic(e.target.value)} placeholder="Mis. Rina" />
            </Field>
            <Field data-invalid={(attempted && limitInvalid) || undefined}>
              <FieldLabel htmlFor="account-limit">Batas harian (opsional)</FieldLabel>
              <Input
                id="account-limit"
                type="number"
                min={1}
                max={250}
                value={dailyLimit}
                onChange={(e) => setDailyLimit(e.target.value)}
                placeholder="Kosong = bukan akun komentar agent"
                aria-invalid={attempted && limitInvalid ? true : undefined}
              />
              {attempted && limitInvalid && <FieldError>Batas harian harus angka bulat ≥ 0.</FieldError>}
            </Field>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel>Ditangani</FieldLabel>
              <Select value={handledBy} onValueChange={setHandledBy}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">—</SelectItem>
                  <SelectItem value="agent">Agent</SelectItem>
                  <SelectItem value="staff">Staff</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel>Status</FieldLabel>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Aktif</SelectItem>
                  <SelectItem value="paused">Paused</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          </div>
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

function hasPasswordNote(hasPassword: boolean) {
  if (!hasPassword) {
    return <p className="text-xs text-muted-foreground">Belum ada password tersimpan.</p>
  }
  return <p className="text-xs text-muted-foreground">Password tersimpan terenkripsi — kosongkan berarti tidak diubah.</p>
}
