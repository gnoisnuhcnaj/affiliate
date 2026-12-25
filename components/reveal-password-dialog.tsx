'use client'

import { useEffect, useState } from 'react'
import { useTouchedField } from '@/hooks/use-touched-field'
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
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { SETTINGS_BLOCK } from '@/lib/settings-list-styles'
import { cn } from '@/lib/utils'
import { Input } from '@/components/ui/input'

/**
 * Confirmed password access (ADR-0009): the viewer must TYPE their own name
 * to proceed — the name is what gets recorded in the activity log.
 * - mode "show" (default): on success the decrypted value is displayed with a
 *   copy button inside the same dialog.
 * - mode "copy": on success the value goes straight to the clipboard and is
 *   never rendered — copy without revealing, same audit trail.
 */
export function RevealPasswordDialog({
  open,
  onOpenChange,
  title,
  description,
  resolveValue,
  mode = 'show',
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  /** Performs the reveal call; returns the decrypted value or an error message. */
  resolveValue: (revealedBy: string) => Promise<{ value: string } | { error: string }>
  mode?: 'show' | 'copy'
}) {
  const [name, setName] = useState('')
  const [attempted, setAttempted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [revealed, setRevealed] = useState<string | null>(null)

  const nameFilled = name.trim().length > 0
  // Blur reveals the problem, not the submit button (2026-09-24).
  const nameField = useTouchedField(setName)
  const { reset: resetNameField } = nameField

  useEffect(() => {
    if (!open) return
    setName('')
    setAttempted(false)
    resetNameField()
    setRevealed(null)
    // Destructure `reset` because `useTouchedField` recomputes `handleBlur`
    // once `edited` flips, changing the wrapper object reference on the first
    // keystroke; listing `nameField` here would wipe the input mid-typing.
  }, [open, resetNameField])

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
      if (mode === 'copy') {
        await navigator.clipboard.writeText(result.value)
        toast.success('Password tersalin ke clipboard')
        onOpenChange(false)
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
            <FieldGroup>
            <Field data-invalid={nameField.invalid(!nameFilled, attempted)}>
              <FieldLabel htmlFor="reveal-name">Namamu</FieldLabel>
              <Input
                id="reveal-name"
                value={name}
                onChange={(e) => nameField.handlers.onChange(e.target.value)}
                onBlur={nameField.handlers.onBlur}
                placeholder="Mis. Rina"
                aria-invalid={nameField.invalid(!nameFilled, attempted)}
              />
              {nameField.show(!nameFilled, attempted) && (
                <FieldError>Ketik namamu dulu untuk konfirmasi.</FieldError>
              )}
            </Field>
            </FieldGroup>
            <AlertDialogFooter>
              <AlertDialogCancel>Batal</AlertDialogCancel>
              {/* preventDefault keeps the two-phase dialog open while the async
                  confirm resolves — Radix closes AlertDialog.Action by default. */}
              <AlertDialogAction
                onClick={(e) => {
                  e.preventDefault()
                  void handleConfirm()
                }}
                disabled={busy}
              >
                {busy ? 'Membuka...' : mode === 'copy' ? 'Salin Password' : 'Buka Password'}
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
            <p className={cn(SETTINGS_BLOCK, 'text-center font-mono text-base break-all select-all')}>{revealed}</p>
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
