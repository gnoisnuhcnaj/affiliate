'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/reui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { isValidAccountPassword, type ManagedAccountAuth } from '@/components/account-management-types'

export function AccountAuthStatus({ auth }: { auth?: ManagedAccountAuth }) {
  if (!auth) return null
  if (auth.state === 'none') return <Badge variant="outline">Belum ada login</Badge>
  const variant = auth.state === 'provisioned' ? 'success-light' : auth.state === 'failed' ? 'destructive-light' : 'warning-light'
  return (
    <div className="flex flex-col items-start gap-1">
      <Badge variant={variant}>{auth.state}</Badge>
      {auth.state !== 'provisioned' && (auth.operationId || auth.identityId) && (
        <span className="max-w-48 truncate font-mono text-xs text-muted-foreground">
          Ref: {auth.operationId ?? auth.identityId}
        </span>
      )}
    </div>
  )
}

function isResettable(auth?: ManagedAccountAuth): boolean {
  if (auth?.state === 'provisioned') return auth.canReset !== false
  return auth?.state === 'uncertain' && auth.canReset === true && Boolean(auth.identityId)
}

export function AccountPasswordResetDialog({
  endpoint,
  name,
  auth,
  canManage,
  selfOwner,
  onChanged,
  onReadStatus,
}: {
  endpoint: string
  name: string
  auth?: ManagedAccountAuth
  canManage: boolean
  selfOwner?: boolean
  onChanged: () => Promise<void> | void
  onReadStatus: () => Promise<ManagedAccountAuth | undefined>
}) {
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [checkingStatus, setCheckingStatus] = useState(false)

  const canReset = canManage && isResettable(auth) && !selfOwner && !blocked && !checkingStatus
  const invalidPassword = !isValidAccountPassword(password)

  const reopenFromBlockedState = async () => {
    setBlocked(true)
    setCheckingStatus(true)
    setOpen(true)
    try {
      const latest = await onReadStatus()
      setBlocked(!isResettable(latest))
    } catch {
      setBlocked(true)
    } finally {
      setCheckingStatus(false)
    }
  }

  const refreshAfterAmbiguous = async () => {
    setBlocked(true)
    setCheckingStatus(true)
    try {
      const latest = await onReadStatus()
      setBlocked(!isResettable(latest))
    } catch {
      setBlocked(true)
    } finally {
      setCheckingStatus(false)
    }
  }

  const close = (next: boolean) => {
    if (saving) return
    setOpen(next)
    if (!next) {
      setPassword('')
      setAttempted(false)
    }
  }

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setAttempted(true)
    if (!canReset || invalidPassword || saving) return
    setSaving(true)
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password }),
      })
      const data = await response.json().catch(() => null) as { state?: string; error?: string } | null
      if (!response.ok) {
        if (response.status >= 500) {
          await onChanged()
          await refreshAfterAmbiguous()
          toast.warning(data?.error ?? 'Hasil reset belum pasti; status Auth sudah dibaca kembali')
        } else {
          toast.error(data?.error ?? 'Reset password gagal')
        }
        return
      }
      setPassword('')
      await onChanged()
      if (data?.state === 'uncertain' || data?.state === 'pending') {
        await refreshAfterAmbiguous()
        toast.warning('Hasil reset belum pasti. Jangan ulangi sebelum status Auth dibaca kembali.')
        return
      }
      setOpen(false)
      toast.success('Password diperbarui; sesi lama dicabut')
    } catch (error) {
      await onChanged()
      if (error instanceof Error && error.message !== 'Reset password gagal') {
        await refreshAfterAmbiguous()
        toast.error(`${error.message}; status Auth sudah dibaca kembali`)
      } else {
        toast.error(error instanceof Error ? error.message : 'Reset password gagal')
      }
    } finally {
      setPassword('')
      setSaving(false)
    }
  }

  const disabledReason = selfOwner
    ? 'Pengelola owner yang sedang login tidak dapat mereset password-nya sendiri.'
    : !canManage
      ? 'Hanya owner perusahaan yang juga admin aplikasi dapat mereset password.'
      : blocked
        ? 'Status operasi harus dibaca kembali sebelum reset dapat diulang.'
        : !isResettable(auth)
          ? 'Akun belum siap untuk reset password.'
          : null

  return (
    <>
      <Button variant="ghost" size="sm" disabled={!canManage || !isResettable(auth) || !!selfOwner || checkingStatus} onClick={() => {
        if (blocked) void reopenFromBlockedState()
        else setOpen(true)
      }} title={disabledReason ?? undefined}>
        Reset password
      </Button>
      {selfOwner && disabledReason && <span className="text-xs text-muted-foreground" title={disabledReason}>Owner</span>}
      <Dialog open={open} onOpenChange={close}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reset password — {name}</DialogTitle>
            <DialogDescription>Perubahan ini terpisah dari simpan profil dan mencabut sesi yang sudah aktif.</DialogDescription>
          </DialogHeader>
          <form onSubmit={(event) => void submit(event)} noValidate>
            <div className="flex flex-col gap-5">
              <AccountAuthStatus auth={auth} />
              {disabledReason && <p className="text-sm text-muted-foreground">{disabledReason}</p>}
              <Field data-invalid={attempted && invalidPassword}>
                <FieldLabel htmlFor="account-reset-password">Password baru</FieldLabel>
                <Input
                  id="account-reset-password"
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  aria-invalid={attempted && invalidPassword}
                />
                <FieldDescription>Password harus 12–256 karakter.</FieldDescription>
                {attempted && invalidPassword && <FieldError>Password harus 12–256 karakter.</FieldError>}
              </Field>
              <DialogFooter>
                <Button type="button" variant="outline" disabled={saving} onClick={() => close(false)}>Batal</Button>
                <Button type="submit" disabled={saving || !canReset}>{saving ? 'Memproses…' : 'Reset password'}</Button>
              </DialogFooter>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
