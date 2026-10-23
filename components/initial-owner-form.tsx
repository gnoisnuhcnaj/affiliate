'use client'
import { isValidAccountPassword } from '@/lib/auth/password-policy'

import { useId, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { clearCurrentUserCache } from '@/hooks/use-current-user'

export function InitialOwnerForm() {
  const id = useId()
  const router = useRouter()
  const [name, setName] = useState('')
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [token, setToken] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [blocked, setBlocked] = useState(false)
  const [recovery, setRecovery] = useState<{ operationId: string; staffId: string } | null>(null)
  const missingName = !name.trim() || name.trim().length > 100
  const invalidUsername = !/^[a-z0-9._-]{3,20}$/.test(username.trim().toLowerCase())
  const invalidEmail = !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
  const invalidPassword = !isValidAccountPassword(password)
  const missingToken = !token.trim()

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setAttempted(true)
    if (saving || blocked || missingName || invalidUsername || invalidEmail || invalidPassword || missingToken || !confirmed) return
    setSaving(true); setError(null)
    // After any dispatched request, a retry needs operator review: the remote
    // creation may have succeeded even if this browser never received a response.
    setBlocked(true)
    try {
      const response = await fetch('/api/setup/owner', { method: 'POST', headers: {
        'content-type': 'application/json', 'x-auth-bootstrap-token': token.trim(),
      }, body: JSON.stringify({ name: name.trim(), username: username.trim().toLowerCase(), email: email.trim(), password, emailOwnershipConfirmed: confirmed }) })
      const data = await response.json().catch(() => null) as { state?: string; error?: string; operationId?: string; staffId?: string } | null
      if ([400, 401, 403, 404].includes(response.status)) setBlocked(false)
      if (!response.ok) { setError(data?.error ?? 'Setup belum pasti. Jangan ulangi sebelum status reservasi diperiksa.'); return }
      if (data?.state === 'provisioned') {
        clearCurrentUserCache(); router.replace('/login'); return
      }
      if (data?.operationId && data.staffId) setRecovery({ operationId: data.operationId, staffId: data.staffId })
      setError('Hasil setup belum pasti. Jangan mendaftar ulang atau membuat akun lewat email yang sama. Hubungi operator untuk rekonsiliasi.')
    } catch {
      setError('Respons setup tidak diterima. Akun mungkin sudah direservasi; jangan kirim ulang sebelum operator memeriksa status.')
    } finally { setPassword(''); setToken(''); setSaving(false) }
  }

  return <Card className="w-full max-w-md">
    <CardHeader><CardTitle>Daftarkan pengelola pertama</CardTitle><CardDescription>Setup awal Affiliate LivouGroup. Akun langsung menggunakan Supabase Auth; tidak membuat password login lokal. Bukan pendaftaran publik.</CardDescription></CardHeader>
    <CardContent><form onSubmit={submit} noValidate><FieldGroup>
      <Field data-invalid={attempted && missingName}><FieldLabel htmlFor={`${id}-name`}>Nama</FieldLabel>
        <Input id={`${id}-name`} value={name} maxLength={100} autoComplete="name" onChange={event => setName(event.target.value)} aria-invalid={attempted && missingName} />
        {attempted && missingName && <FieldError>Nama wajib diisi, maksimal 100 karakter.</FieldError>}
      </Field>
      <Field data-invalid={attempted && invalidUsername}><FieldLabel htmlFor={`${id}-username`}>Username</FieldLabel>
        <Input id={`${id}-username`} value={username} maxLength={20} autoComplete="username" autoCapitalize="none" onChange={event => setUsername(event.target.value)} aria-invalid={attempted && invalidUsername} />
        <FieldDescription>3–20 karakter: huruf, angka, titik, garis bawah, atau strip. Login tetap memakai username ini.</FieldDescription>
        {attempted && invalidUsername && <FieldError>Username belum valid.</FieldError>}
      </Field>
      <Field data-invalid={attempted && invalidEmail}><FieldLabel htmlFor={`${id}-email`}>Email nyata</FieldLabel>
        <Input id={`${id}-email`} type="email" value={email} autoComplete="email" onChange={event => setEmail(event.target.value)} aria-invalid={attempted && invalidEmail} />
        {attempted && invalidEmail && <FieldError>Email valid yang kamu kuasai wajib diisi.</FieldError>}
      </Field>
      <Field data-invalid={attempted && invalidPassword}><FieldLabel htmlFor={`${id}-password`}>Password baru</FieldLabel>
        <Input id={`${id}-password`} type="password" value={password} autoComplete="new-password" maxLength={256} onChange={event => setPassword(event.target.value)} aria-invalid={attempted && invalidPassword} />
        {attempted && invalidPassword && <FieldError>Password harus 6–256 karakter.</FieldError>}
      </Field>
      <Field data-invalid={attempted && missingToken}><FieldLabel htmlFor={`${id}-token`}>Token setup operator</FieldLabel>
        <Input id={`${id}-token`} type="password" value={token} autoComplete="off" onChange={event => setToken(event.target.value)} aria-invalid={attempted && missingToken} />
        <FieldDescription>Gunakan AUTH_OWNER_BOOTSTRAP_TOKEN dari Openship. Bukan anon key, service-role key, atau token legacy.</FieldDescription>
        {attempted && missingToken && <FieldError>Token setup wajib diisi.</FieldError>}
      </Field>
      <Field orientation="horizontal" data-invalid={attempted && !confirmed}>
        <Checkbox id={`${id}-ownership`} checked={confirmed} onCheckedChange={value => setConfirmed(value === true)} aria-invalid={attempted && !confirmed} />
        <FieldLabel htmlFor={`${id}-ownership`}>Saya memastikan email ini benar-benar saya kuasai.</FieldLabel>
      </Field>
      {attempted && !confirmed && <FieldError>Konfirmasi kepemilikan email diperlukan.</FieldError>}
      {error && <FieldError>{error}</FieldError>}
      {recovery && <FieldDescription>Referensi pemulihan — Operasi: {recovery.operationId}; Staff: {recovery.staffId}. Ini bukan password atau token.</FieldDescription>}
      <FieldDescription>Sesudah berhasil, masuk dengan username dan password baru. Tidak memerlukan autentikator; tidak ada email otomatis yang dijanjikan.</FieldDescription>
      {!blocked && <Button type="submit" disabled={saving}>{saving ? 'Menyiapkan…' : 'Daftarkan admin pertama'}</Button>}
      {blocked && <FieldDescription>{saving ? 'Pendaftaran sedang diproses. Jangan tutup halaman atau kirim ulang.' : 'Pengiriman ulang ditutup sampai hasil setup diperiksa.'}</FieldDescription>}
      <Button asChild variant="outline"><Link href="/login">Kembali ke login</Link></Button>
    </FieldGroup></form></CardContent>
  </Card>
}
