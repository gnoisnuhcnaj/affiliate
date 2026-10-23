'use client'
import { isValidAccountPassword } from '@/lib/auth/password-policy'

import Link from 'next/link'
import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

export function RecoveryForm({ realm }: { realm: 'staff' | 'creator' }) {
  const [step, setStep] = useState<'identifier' | 'verify' | 'password' | 'completed' | 'uncertain'>('identifier')
  const [identifier, setIdentifier] = useState('')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [completionPending, setCompletionPending] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setAttempted(true)
    setError('')
    setMessage('')
    if (saving) return
    if (step === 'identifier' && !identifier.trim()) return
    if (step === 'verify' && !code.trim()) return
    if (step === 'password' && (!isValidAccountPassword(password))) return
    if (step === 'password' && completionPending) return

    setSaving(true)
    try {
      const endpoint = step === 'identifier'
        ? '/api/auth/recovery/start'
        : step === 'verify'
          ? '/api/auth/recovery/verify'
          : '/api/auth/recovery/complete'
      const payload = step === 'identifier'
        ? { username: identifier.trim(), realm }
        : step === 'verify'
          ? { code: code.trim() }
          : { password }
      if (step === 'password') setCompletionPending(true)
      const response = await fetch(endpoint, {
        method: 'POST',
        cache: 'no-store',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await response.json().catch(() => null) as { state?: string } | null
      if (!response.ok) throw new Error('generic')
      if (step === 'identifier') {
        setMessage('Jika akun memenuhi syarat, instruksi pemulihan akan dikirim ke email terdaftar.')
        setAttempted(false)
        setStep('verify')
      } else if (step === 'verify') {
        if (data?.state !== 'verified') throw new Error('generic')
        setStep('password')
        setCode('')
        setAttempted(false)
      } else {
        if (data?.state !== 'completed') throw new Error('generic')
        setPassword('')
        setStep('completed')
      }
    } catch {
      setError(step === 'identifier'
        ? 'Permintaan belum dapat diproses. Jika akun memenuhi syarat, instruksi pemulihan akan dikirim.'
        : step === 'verify'
          ? 'Kode belum dapat diverifikasi. Coba lagi atau mulai permintaan baru.'
          : 'Status perubahan password belum dapat dipastikan. Jangan kirim ulang kode atau password; hubungi pengelola.')
      if (step === 'password') {
        setPassword('')
        setStep('uncertain')
      }
    } finally {
      setSaving(false)
    }
  }

  const title = realm === 'creator' ? 'Pemulihan Creator' : 'Pemulihan password Staff'
  return <Card className="w-full max-w-lg">
    <CardHeader>
      <CardTitle>{title}</CardTitle>
      <CardDescription>Atur ulang password dengan kode email terverifikasi.</CardDescription>
    </CardHeader>
    <CardContent>
      {(step === 'completed' || step === 'uncertain') ? <div className="flex flex-col gap-3">
        <p role={step === 'completed' ? 'status' : 'alert'} className="text-sm">{step === 'completed' ? 'Password diperbarui. Gunakan username atau email dan password baru untuk login.' : error}</p>
        {step === 'completed' && <Button asChild><Link href={realm === 'creator' ? '/creator-space/login' : '/login'}>Ke halaman login</Link></Button>}
      </div> : <form onSubmit={(event) => void submit(event)} noValidate>
        <FieldGroup>
          {step === 'identifier' && <Field data-invalid={attempted && !identifier.trim()}>
            <FieldLabel htmlFor="recovery-identifier">Username atau Email</FieldLabel>
            <Input id="recovery-identifier" required autoComplete="username" autoCapitalize="none" value={identifier} onChange={(event) => setIdentifier(event.target.value)} aria-invalid={attempted && !identifier.trim()} />
            {attempted && !identifier.trim() && <FieldError>Username atau email wajib diisi.</FieldError>}
          </Field>}
          {step === 'verify' && <Field data-invalid={attempted && !code.trim()}>
            <FieldLabel htmlFor="recovery-code">Kode pemulihan</FieldLabel>
            <Input id="recovery-code" required autoComplete="one-time-code" inputMode="numeric" value={code} onChange={(event) => setCode(event.target.value)} aria-invalid={attempted && !code.trim()} />
            {attempted && !code.trim() && <FieldError>Kode wajib diisi.</FieldError>}
          </Field>}
          {step === 'password' && <Field data-invalid={attempted && (!isValidAccountPassword(password))}>
            <FieldLabel htmlFor="recovery-password">Password baru</FieldLabel>
            <Input id="recovery-password" required type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} aria-invalid={attempted && (!isValidAccountPassword(password))} />
            <p className="text-xs text-muted-foreground">Password 6–256 karakter.</p>
            {attempted && (!isValidAccountPassword(password)) && <FieldError>Password harus 6–256 karakter.</FieldError>}
          </Field>}
          {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" disabled={saving}>{saving ? 'Memproses…' : step === 'identifier' ? 'Kirim instruksi' : step === 'verify' ? 'Verifikasi kode' : 'Simpan password baru'}</Button>
        </FieldGroup>
      </form>}
    </CardContent>
  </Card>
}
