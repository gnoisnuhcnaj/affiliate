'use client'

import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { isValidAccountPassword } from '@/lib/auth/password-policy'

/** Separate from profile save: provider and profile writes cannot be one transaction. */
export function AdminPasswordField({ endpoint, onChanged, onSavingChange, disabled = false }: { endpoint: string; onChanged: () => void | Promise<void>; onSavingChange: (saving: boolean) => void; disabled?: boolean }) {
  const [password, setPassword] = useState('')
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inFlight = useRef(false)
  const invalid = password !== '' && !isValidAccountPassword(password)
  const save = async () => {
    if (inFlight.current || disabled) return
    setAttempted(true)
    if (!password || invalid) return
    inFlight.current = true
    setSaving(true)
    onSavingChange(true)
    setError(null)
    try {
      const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) })
      const data: { state?: string; error?: string } = await response.json()
      setPassword('')
      if (!response.ok || data.state !== 'provisioned') throw new Error(data.state === 'uncertain' ? 'Hasil reset belum pasti. Akses akun ditahan; periksa status sebelum mencoba reset baru.' : data.error ?? 'Password belum terkonfirmasi tersimpan.')
      toast.success('Password baru tersimpan. Sesi login lama telah diakhiri.')
      await onChanged()
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Password belum terkonfirmasi tersimpan.') }
    finally { setPassword(''); setSaving(false); onSavingChange(false); inFlight.current = false }
  }
  return <FieldGroup><Field data-invalid={attempted && invalid}>
    <FieldLabel htmlFor="admin-new-password">Password baru</FieldLabel>
    <Input id="admin-new-password" type="password" autoComplete="new-password" placeholder="Ketik password" maxLength={256} value={password} disabled={saving || disabled} onChange={(event) => setPassword(event.target.value)} aria-invalid={attempted && invalid} />
    <FieldDescription>Kosong berarti tidak berubah. Password 6–256 karakter; penyimpanan mengakhiri sesi login lama.</FieldDescription>
    {attempted && invalid && <FieldError>Password harus 6–256 karakter.</FieldError>}
    {error && <FieldError>{error}</FieldError>}
  </Field>
  <Button type="button" variant="outline" disabled={saving || disabled} onClick={() => void save()}>{saving ? 'Menyimpan password…' : 'Simpan password'}</Button></FieldGroup>
}
