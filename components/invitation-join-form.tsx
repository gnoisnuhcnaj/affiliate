'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { SignUpForm, type SignUpValues } from '@/components/motion/signup-form'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

type InviteState = 'ready' | 'uncertain' | 'completed' | 'invalid'
type InvitationStatus = { state: InviteState; realm?: 'staff' | 'creator'; username?: string; expiresAt?: string; operationId?: string; identityId?: string }

const GENERIC_ERROR = 'Undangan belum dapat diverifikasi. Periksa link yang diterima atau hubungi pengelola.'
let exchangeInFlight: Promise<boolean> | null = null

export function InvitationJoinForm() {
  const [status, setStatus] = useState<InvitationStatus>({ state: 'invalid' })
  const [initializing, setInitializing] = useState(true)
  const [values, setValues] = useState<SignUpValues>({ firstName: '', lastName: '', email: '', password: '', confirmPassword: '' })
  const claimInFlight = useRef(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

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

  const submitClaim = async (form: SignUpValues) => {
    if (claimInFlight.current || status.state !== 'ready') return
    claimInFlight.current = true
    setError('')
    setSaving(true)
    try {
      const response = await fetch('/api/auth/invitations/claim', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ firstName: form.firstName.trim(), lastName: form.lastName.trim(), email: form.email.trim(), password: form.password }),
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
      if (data.state === 'uncertain') setError('Proses belum dapat dipastikan. Jangan ulangi pembuatan akun; hubungi pengelola dengan referensi di bawah.')
    } catch {
      setValues(before => ({ ...before, password: '', confirmPassword: '' }))
      setStatus({ state: 'uncertain', realm: status.realm })
      setError('Proses belum dapat dipastikan. Jangan ulangi pembuatan akun; hubungi pengelola dengan referensi di bawah.')
    } finally {
      setValues(before => ({ ...before, password: '', confirmPassword: '' }))
      setSaving(false)
      claimInFlight.current = false
    }
  }

  const isInvalid = status.state === 'invalid'
  const realmName = status.realm === 'creator' ? 'Creator' : 'Staff'

  if (!initializing && status.state === 'ready') return <SignUpForm
    title={`Gabung ${realmName}`}
    description="Undangan privat untuk Affiliate LivouGroup"
    values={values}
    onValuesChange={setValues}
    onSubmit={submitClaim}
    status={saving ? 'loading' : error ? 'error' : 'idle'}
    errorMessage={error}
    submitLabel="Lanjutkan pendaftaran"
  />

  return <Card className="w-full max-w-lg">
    <CardHeader>
      <CardTitle>Gabung {realmName}</CardTitle>
      <CardDescription>Undangan privat untuk Affiliate LivouGroup</CardDescription>
    </CardHeader>
    <CardContent>
      {initializing ? <p role="status" className="text-sm text-muted-foreground">Memeriksa undangan…</p> : isInvalid ? <div className="flex flex-col gap-3">
        <p role="alert" className="text-sm text-muted-foreground">{GENERIC_ERROR}</p>
        <Link className="text-sm underline underline-offset-4" href={status.realm === 'creator' ? '/creator-space/login' : '/login'}>Kembali ke login</Link>
      </div> : status.state === 'uncertain' ? <div className="flex flex-col gap-3">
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
