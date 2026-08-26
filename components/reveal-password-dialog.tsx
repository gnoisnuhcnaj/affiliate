'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

/**
 * Confirmed password reveal (ADR-0009): the viewer must TYPE their own name
 * to proceed — the name is what gets recorded in the activity log. On success
 * the decrypted value is shown with a copy button inside the same dialog.
 */
export function RevealPasswordDialog({
  open,
  onOpenChange,
  title,
  description,
  resolveValue,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  /** Performs the reveal call; returns the decrypted value or an error message. */
  resolveValue: (revealedBy: string) => Promise<{ value: string } | { error: string }>
}) {
  const [name, setName] = useState('')
  const [attempted, setAttempted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [revealed, setRevealed] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setName('')
    setAttempted(false)
    setRevealed(null)
  }, [open])

  const nameFilled = name.trim().length > 0

  const handleConfirm = async () => {
    if (!nameFilled) {
      setAttempted(true)
      return
    }
    setBusy(true)
    try {
      const result = await resolveValue(name.trim())
      if ('error' in result) {
        toast.error(result.error)
        return
      }
      setRevealed(result.value)
    } catch {
      toast.error('Gagal membuka password')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        {revealed === null ? (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle>{title}</AlertDialogTitle>
              <AlertDialogDescription>{description}</AlertDialogDescription>
            </AlertDialogHeader>
            <Field data-invalid={(attempted && !nameFilled) || undefined}>
              <FieldLabel htmlFor="reveal-name">Namamu</FieldLabel>
              <Input
                id="reveal-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Mis. Rina"
                aria-invalid={attempted && !nameFilled ? true : undefined}
              />
              {attempted && !nameFilled && <FieldError>Ketik namamu dulu untuk konfirmasi.</FieldError>}
            </Field>
            <AlertDialogFooter>
              <AlertDialogCancel>Batal</AlertDialogCancel>
              <AlertDialogAction onClick={() => void handleConfirm()} disabled={busy}>
                {busy ? 'Membuka...' : 'Buka Password'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </>
        ) : (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle>Password terbuka</AlertDialogTitle>
              <AlertDialogDescription>
                Pembukaan ini tercatat atas nama {name.trim()}. Salin bila perlu, lalu tutup.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <p className="rounded-md bg-muted px-3 py-2 font-mono text-sm break-all select-all">{revealed}</p>
            <AlertDialogFooter>
              <Button variant="outline" onClick={() => void navigator.clipboard.writeText(revealed)}>
                Salin
              </Button>
              <AlertDialogAction>Tutup</AlertDialogAction>
            </AlertDialogFooter>
          </>
        )}
      </AlertDialogContent>
    </AlertDialog>
  )
}
