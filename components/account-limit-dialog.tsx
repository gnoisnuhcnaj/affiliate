'use client'

import { useEffect, useState } from 'react'
import { useTouchedField } from '@/hooks/use-touched-field'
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
import type { AccountView } from '@/lib/api-accounts'
import { ACCOUNTS_API } from '@/lib/api-paths'

/**
 * "Set batas harian…" row action — the only place a daily limit is managed
 * now that the identity form stays clean. A non-null limit marks the account
 * as an agent-commenting Akun Threads (ADR-0009); clearing it revokes that.
 */
export function AccountLimitDialog({
  account,
  open,
  onOpenChange,
  onChanged,
}: {
  account: AccountView | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onChanged?: () => void
}) {
  const [saving, setSaving] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [value, setValue] = useState('')
  // Blur speaks up; the Save button stays enabled (2026-09-24).
  const limitField = useTouchedField(setValue)

  useEffect(() => {
    if (!open) return
    setValue(account?.dailyLimit === null || account?.dailyLimit === undefined ? '' : String(account.dailyLimit))
    setAttempted(false)
    limitField.reset()
  }, [open, account])

  const invalid = value.trim() !== '' && (!Number.isInteger(Number(value)) || Number(value) < 0)

  const handleSave = async () => {
    if (!account || invalid) {
      setAttempted(true)
      return
    }
    setSaving(true)
    try {
      const res = await fetch(`${ACCOUNTS_API}/${account.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ dailyLimit: value.trim() === '' ? null : Number(value) }),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Gagal menyimpan batas harian')
        return
      }
      toast.success(
        value.trim() === ''
          ? 'Batas harian dikosongkan — akun bukan akun komentar agent lagi'
          : `Batas harian disimpan (${value.trim()}/hari)`,
      )
      onOpenChange(false)
      onChanged?.()
    } catch {
      toast.error('Gagal menyimpan batas harian')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Set batas harian</DialogTitle>
          <DialogDescription>
            Akun dengan batas harian dipakai Hermes untuk berkomentar ({account?.username}). Kosongkan lalu simpan
            untuk mencabut status itu.
          </DialogDescription>
        </DialogHeader>
        <FieldGroup>
        <Field data-invalid={limitField.invalid(invalid, attempted)}>
          <FieldLabel htmlFor="account-limit-value">Komentar per hari</FieldLabel>
          <Input
            id="account-limit-value"
            type="number"
            min={0}
            value={value}
            onChange={(e) => limitField.handlers.onChange(e.target.value)}
            onBlur={limitField.handlers.onBlur}
            placeholder="Mis. 50"
            aria-invalid={limitField.invalid(invalid, attempted)}
          />
          {limitField.show(invalid, attempted) && <FieldError>Batas harian harus angka bulat ≥ 0.</FieldError>}
        </Field>
        </FieldGroup>
        <DialogFooter>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? 'Menyimpan...' : 'Simpan'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
