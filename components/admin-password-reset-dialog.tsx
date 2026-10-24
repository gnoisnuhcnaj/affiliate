'use client'

import { useState } from 'react'
import { AdminPasswordField } from './admin-password-field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

/** Mounted beside the row menu, never inside its transient content. */
export function AdminPasswordResetDialog({ target, onClose, onChanged }: { target: { id: string; name: string; endpoint: string } | null; onClose: () => void; onChanged: () => void | Promise<void> }) {
  const [saving, setSaving] = useState(false)
  return <Dialog open={target !== null} onOpenChange={(open) => { if (!open && !saving) onClose() }}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Reset password{target ? ` — ${target.name}` : ''}</DialogTitle>
        <DialogDescription>Tetapkan password baru. Sesi login lama akan diakhiri.</DialogDescription>
      </DialogHeader>
      {target && <AdminPasswordField key={target.id} endpoint={target.endpoint} onSavingChange={setSaving} onChanged={async () => { await onChanged(); onClose() }} />}
      <DialogFooter><Button type="button" variant="outline" disabled={saving} onClick={onClose}>Batal</Button></DialogFooter>
    </DialogContent>
  </Dialog>
}
