'use client'

import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/reui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import type { ManagedAccountAuth } from '@/components/account-management-types'

export function AccountAuthStatus({ auth }: { auth?: ManagedAccountAuth }) {
  if (!auth) return null
  if (auth.state === 'none') return <Badge variant="outline">Belum ada login</Badge>
  const variant = auth.state === 'provisioned' ? 'success-light' : auth.state === 'failed' ? 'destructive-light' : 'warning-light'
  return (
    <div className="flex flex-col items-start gap-1">
      <Badge variant={variant}>{auth.state}</Badge>
      {auth.state !== 'provisioned' && (auth.operationId || auth.identityId) && <span className="max-w-48 truncate font-mono text-xs text-muted-foreground">Ref: {auth.operationId ?? auth.identityId}</span>}
    </div>
  )
}

export function AccountPasswordResetDialog({
  endpoint,
  name,
  auth,
  canManage,
  selfServiceEnabled,
  onChanged,
  onReadStatus,
  menuActions,
}: {
  endpoint: string
  name: string
  auth?: ManagedAccountAuth
  canManage: boolean
  selfServiceEnabled: boolean
  onChanged: () => Promise<void> | void
  onReadStatus: () => Promise<ManagedAccountAuth | undefined>
  menuActions?: (resetItem: ReactNode) => ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [blocked, setBlocked] = useState(false)

  const sendRecovery = async () => {
    if (!canManage || !selfServiceEnabled || saving || blocked || (auth?.state !== 'provisioned' || auth.emailVerified !== true)) return
    setSaving(true)
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      })
      if (!response.ok) {
        if (response.status >= 500) {
          setBlocked(true)
          await onChanged()
          await onReadStatus().catch(() => undefined)
        }
        toast.error('Link pemulihan belum dapat dikirim. Coba lagi nanti.')
        return
      }
      await onChanged()
      setBlocked(false)
      setOpen(false)
      toast.success('Permintaan pemulihan password dikirim jika akun memenuhi syarat.')
    } catch {
      setBlocked(true)
      await Promise.resolve(onChanged()).catch(() => undefined)
      await onReadStatus().catch(() => undefined)
      toast.error('Status permintaan belum dapat dipastikan. Jangan kirim ulang; muat ulang daftar akun.')
    } finally {
      setSaving(false)
    }
  }

  const disabledReason = !canManage
    ? 'Hanya owner perusahaan yang juga admin aplikasi dapat mengirim pemulihan password.'
    : !selfServiceEnabled
      ? 'Pemulihan mandiri belum tersedia di lingkungan ini.'
      : auth?.emailVerified !== true
        ? 'Email belum terverifikasi; hubungi pengelola untuk bantuan akses.'
      : blocked
        ? 'Status permintaan belum dipastikan. Muat ulang sebelum mencoba kembali.'
        : (auth?.state !== 'provisioned' || auth.emailVerified !== true)
          ? 'Akun ini belum siap menerima pemulihan password.'
          : null

  return <>
    {menuActions ? menuActions(<DropdownMenuItem disabled={!canManage || !selfServiceEnabled || blocked || (auth?.state !== 'provisioned' || auth.emailVerified !== true)} onSelect={() => setOpen(true)} title={disabledReason ?? undefined}>Kirim pemulihan password</DropdownMenuItem>) : null}
    <Dialog open={open} onOpenChange={(next) => { if (!saving) setOpen(next) }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Kirim pemulihan password — {name}</DialogTitle>
          <DialogDescription>Pengguna akan menerima instruksi untuk mengatur password sendiri. Password saat ini tidak ditampilkan atau diganti oleh admin.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <AccountAuthStatus auth={auth} />
          {disabledReason && <p className="text-sm text-muted-foreground">{disabledReason}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={() => setOpen(false)}>Batal</Button>
            <Button type="button" disabled={saving || !canManage || !selfServiceEnabled || blocked || (auth?.state !== 'provisioned' || auth.emailVerified !== true)} onClick={() => void sendRecovery()}>{saving ? 'Mengirim…' : 'Kirim pemulihan'}</Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  </>
}
