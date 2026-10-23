'use client'
import { isValidAccountPassword } from '@/lib/auth/password-policy'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

type InviteState = 'ready' | 'uncertain' | 'completed' | 'invalid'
type InvitationStatus = { state: InviteState; realm?: 'staff' | 'creator'; username?: string; expiresAt?: string; operationId?: string; identityId?: string }

const GENERIC_ERROR = 'Undangan belum dapat diverifikasi. Periksa link yang diterima atau hubungi pengelola.'
let exchangeInFlight: Promise<boolean> | null = null

export function InvitationJoinForm() {
  const [status, setStatus] = useState<InvitationStatus>({ state: 'invalid' })
  const [initializing, setInitializing] = useState(true)
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const trimmedFirstName = firstName.trim()
  const trimmedLastName = lastName.trim()
  const trimmedEmail = email.trim()
  const combinedName = `${trimmedFirstName} ${trimmedLastName}`.trim()
  const invalidCombinedName = combinedName.length > 100
  const invalidEmail = !/^\S+@\S+\.\S+$/.test(trimmedEmail) || trimmedEmail.length > 320
  const invalidPassword = !isValidAccountPassword(password)
  const invalidFirstName = !trimmedFirstName
  const invalidLastName = !trimmedLastName

  const readStatus = useCallback(async () => {
    try {
      const response = await fetch('/api/auth/invitations/status', { method: 'GET', cache: 'no-store' })
      const data = await response.json().catch(() => null) as InvitationStatus | null
      if (!response.ok || !data || !['ready', 'uncertain', 'completed'].includes(data.state)) {
        setStatus({ state: 'invalid' })
        return
      }
      setStatus((current) => ({
        ...current,
        ...data,
        realm: data.realm ?? current.realm,
        username: data.username ?? current.username,
      }))
    } catch {
      setStatus({ state: 'invalid' })
    }
  }, [])

  useEffect(() => {
    let active = true
    const exchange = async () => {
      const fragment = window.location.hash.slice(1)
      const params = new URLSearchParams(fragment)
      const invitationToken = params.get('token') ?? fragment
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
      if (!active) return
      if (!invitationToken) {
        try {
          const pendingExchange = exchangeInFlight
          if (pendingExchange && !(await pendingExchange)) {
            if (active) setStatus({ state: 'invalid' })
            return
          }
          if (active) await readStatus()
        } catch {
          if (active) setStatus({ state: 'invalid' })
        } finally {
          if (active) setInitializing(false)
        }
        return
      }
      try {
        if (!exchangeInFlight) {
          exchangeInFlight = fetch('/api/auth/invitations/exchange', {
            method: 'POST',
            cache: 'no-store',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ token: invitationToken }),
          }).then((response) => response.ok).finally(() => { exchangeInFlight = null })
        }
        const exchanged = await exchangeInFlight
        if (active && exchanged) await readStatus()
        else if (active) setStatus({ state: 'invalid' })
      } catch {
        if (active) setStatus({ state: 'invalid' })
      } finally {
        if (active) setInitializing(false)
      }
    }
    void exchange()
    return () => { active = false }
  }, [readStatus])

  const submitClaim = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setAttempted(true)
    setError('')
    if (invalidFirstName || invalidLastName || invalidCombinedName || invalidEmail || invalidPassword || saving) return
    setSaving(true)
    try {
      const response = await fetch('/api/auth/invitations/claim', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ firstName: trimmedFirstName, lastName: trimmedLastName, email: trimmedEmail, password }),
      })
      const data = await response.json().catch(() => null) as InvitationStatus | null
      if (!response.ok || !data || !['uncertain', 'completed'].includes(data.state)) {
        setError('Data belum dapat diproses. Jika operasi sudah dimulai, jangan ulangi pembuatan akun; hubungi pengelola.')
        await readStatus()
        return
      }
      setStatus((current) => ({
        ...current,
        ...data,
        realm: data.realm ?? current.realm,
        username: data.username ?? current.username,
      }))
      setAttempted(false)
      if (data.state === 'uncertain') setError('Proses belum dapat dipastikan. Jangan ulangi pembuatan akun; hubungi pengelola dengan referensi di bawah.')
    } catch {
      setPassword('')
      setStatus({ state: 'uncertain', realm: status.realm })
      setError('Proses belum dapat dipastikan. Jangan ulangi pembuatan akun; hubungi pengelola dengan referensi di bawah.')
    } finally {
      setPassword('')
      setSaving(false)
    }
  }

  const isInvalid = status.state === 'invalid'
  const realmName = status.realm === 'creator' ? 'Creator' : 'Staff'

  return <Card className="w-full max-w-lg">
    <CardHeader>
      <CardTitle>Gabung {realmName}</CardTitle>
      <CardDescription>Undangan privat untuk Affiliate LivouGroup</CardDescription>
    </CardHeader>
    <CardContent>
      {initializing ? <p role="status" className="text-sm text-muted-foreground">Memeriksa undangan…</p> : isInvalid ? <div className="flex flex-col gap-3">
        <p role="alert" className="text-sm text-muted-foreground">{GENERIC_ERROR}</p>
        <Link className="text-sm underline underline-offset-4" href={status.realm === 'creator' ? '/creator-space/login' : '/login'}>Kembali ke login</Link>
      </div> : status.state === 'ready' ? <form onSubmit={(event) => void submitClaim(event)} noValidate>
        <FieldGroup>
          <Field data-invalid={attempted && (invalidFirstName || invalidCombinedName)}><FieldLabel htmlFor="invitation-first-name">Nama depan</FieldLabel><Input id="invitation-first-name" required maxLength={100} autoComplete="given-name" value={firstName} onChange={(event) => setFirstName(event.target.value)} aria-invalid={attempted && (invalidFirstName || invalidCombinedName)} />{attempted && invalidFirstName && <FieldError>Nama depan wajib diisi.</FieldError>}</Field>
          <Field data-invalid={attempted && (invalidLastName || invalidCombinedName)}><FieldLabel htmlFor="invitation-last-name">Nama belakang</FieldLabel><Input id="invitation-last-name" required maxLength={100} autoComplete="family-name" value={lastName} onChange={(event) => setLastName(event.target.value)} aria-invalid={attempted && (invalidLastName || invalidCombinedName)} />{attempted && invalidLastName && <FieldError>Nama belakang wajib diisi.</FieldError>}{attempted && !invalidFirstName && !invalidLastName && invalidCombinedName && <FieldError>Gabungan nama maksimal 100 karakter.</FieldError>}</Field>
          <Field data-invalid={attempted && invalidEmail}><FieldLabel htmlFor="invitation-email">Email</FieldLabel><Input id="invitation-email" required type="email" maxLength={320} autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} aria-invalid={attempted && invalidEmail} />{attempted && invalidEmail && <FieldError>Masukkan email yang valid (maksimal 320 karakter).</FieldError>}</Field>
          <Field data-invalid={attempted && invalidPassword}><FieldLabel htmlFor="invitation-password">Password</FieldLabel><Input id="invitation-password" required type="password" minLength={6} maxLength={256} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} aria-invalid={attempted && invalidPassword} /><p className="text-xs text-muted-foreground">Password 6–256 karakter.</p>{attempted && invalidPassword && <FieldError>Password harus 6–256 karakter.</FieldError>}</Field>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" disabled={saving}>{saving ? 'Memproses…' : 'Lanjutkan pendaftaran'}</Button>
        </FieldGroup>
      </form> : status.state === 'uncertain' ? <div className="flex flex-col gap-3">
        <p role="alert" className="text-sm text-muted-foreground">Pembuatan akun belum dapat dipastikan. Jangan ulangi pendaftaran. Hubungi pengelola.</p>
        {(status.operationId || status.identityId) && <p className="font-mono text-xs text-muted-foreground">Ref: {status.operationId ?? status.identityId}</p>}
        <Link className="text-sm underline underline-offset-4" href={status.realm === 'creator' ? '/creator-space/login' : '/login'}>Kembali ke login</Link>
      </div> : <div className="flex flex-col gap-3">
        <p role="status" className="text-sm">Pendaftaran {realmName} selesai. Akun sudah aktif.</p>
        <Field><FieldLabel>Username</FieldLabel><Input value={status.username ?? 'Username tersedia setelah status diperbarui'} readOnly aria-readonly="true" /></Field>
        <p className="text-sm text-muted-foreground">Login menggunakan username atau email dan password yang baru dibuat. Email belum diverifikasi; jika lupa password, hubungi owner/admin pengelola untuk bantuan melalui Team.</p>
        <Button asChild><Link href={status.realm === 'creator' ? '/creator-space/login' : '/login'}>Ke halaman login</Link></Button>
      </div>}
    </CardContent>
  </Card>
}
