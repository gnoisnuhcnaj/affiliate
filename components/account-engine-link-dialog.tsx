'use client'

import { useEffect, useState } from 'react'
import { useTouchedField } from '@/hooks/use-touched-field'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { toast } from 'sonner'
import { ACCOUNTS_API } from '@/lib/api-paths'

/**
 * Link an Akun to the publishing engine's own account.
 *
 * The id comes from the engine's dashboard — it is not something this app
 * invents, which is why the field is plain text rather than a picker.
 *
 * Validation follows the repo rule: the button is never disabled for an empty
 * field. Clicking marks `attempted` and shows a FieldError instead.
 */
export function AccountEngineLinkDialog({
  account,
  onClose,
  onSaved,
}: {
  account: { id: string; username: string; platform: string } | null
  onClose: () => void
  onSaved: () => void
}) {
  const [integrationId, setIntegrationId] = useState('')
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  // Blur speaks up; the Save button stays enabled (2026-09-24).
  const idField = useTouchedField(setIntegrationId)

  useEffect(() => {
    if (!account) return
    setIntegrationId('')
    setAttempted(false)
    idField.reset()
  }, [account])

  const filled = integrationId.trim().length > 0

  const save = async () => {
    if (!account) return
    if (!filled) {
      setAttempted(true)
      return
    }
    setSaving(true)
    try {
      const res = await fetch(`${ACCOUNTS_API}/${account.id}/postnify`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ integrationId: integrationId.trim() }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null
        toast.error(data?.error ?? 'Gagal menghubungkan akun')
        return
      }
      toast.success('Akun terhubung — periksa koneksinya untuk memverifikasi')
      onSaved()
    } catch {
      toast.error('Gagal menghubungkan akun')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={account !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle>Sambungkan ke mesin</DialogTitle>
        <DialogDescription>
          Masukkan id integration untuk {account?.username} ({account?.platform}) dari dashboard
          mesin publikasi. Menyambungkan belum memverifikasi — statusnya baru benar-benar
          terhubung setelah koneksinya diperiksa.
        </DialogDescription>

        <Field data-invalid={idField.invalid(!filled, attempted)}>
          <FieldLabel htmlFor="engine-integration-id">Integration id</FieldLabel>
          <Input
            id="engine-integration-id"
            value={integrationId}
            onChange={(e) => idField.handlers.onChange(e.target.value)}
            onBlur={idField.handlers.onBlur}
            placeholder="Tempel id integration..."
            aria-invalid={idField.invalid(!filled, attempted)}
          />
          {idField.show(!filled, attempted) && <FieldError>Integration id wajib diisi</FieldError>}
        </Field>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button onClick={() => void save()} disabled={saving}>
            Sambungkan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
