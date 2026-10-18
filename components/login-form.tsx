'use client'

import { useState } from 'react'
import { useTouchedField } from '@/hooks/use-touched-field'
import { useRouter, useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { clearCurrentUserCache } from '@/hooks/use-current-user'

/**
 * Single-step staff login (ADR-0010): each member signs in with their own
 * username + password — identity is established by the login itself.
 */
export function LoginForm({ authEnabled }: { authEnabled: boolean }) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [mfa, setMfa] = useState<{ secret?: string } | null>(null)
  const [code, setCode] = useState('')

  // Blur reveals the problem, submit still forces it (2026-09-24). Two fields,
  // so two pairs of flags — `attempted` remains the shared "show everything"
  // switch the submit path sets.
  const usernameField = useTouchedField(setUsername)
  const passwordField = useTouchedField(setPassword)
  const missingUsername = usernameField.show(username.trim() === '', attempted)
  const missingPassword = passwordField.show(password.trim() === '', attempted)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setAttempted(true)
    if (!username.trim() || !password.trim() || saving) return
    setSaving(true)
    try {
      const next = searchParams.get('next') ?? '/'
      const res = await fetch(`/api/auth/login?next=${encodeURIComponent(next)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username, password }),
      })
      const data = (await res.json().catch(() => null)) as { error?: string; next?: string; mfaRequired?: boolean; enrollment?: { secret?: string } } | null
      if (!res.ok) {
        toast.error(data?.error ?? 'Login gagal')
        return
      }
      if (data?.mfaRequired) {
        setMfa({ secret: data.enrollment?.secret })
        setPassword('')
        setAttempted(false)
        return
      }
      const target = data?.next && data.next.startsWith('/') && !data.next.startsWith('//') ? data.next : '/'
      // The sidebar's identity is cached for the lifetime of the page. Without
      // clearing it, a fresh login navigates into the dashboard still showing
      // the pre-login fallback ("Livou" / "Mode terbuka (dev)") until reload.
      clearCurrentUserCache()
      router.replace(target)
    } catch {
      toast.error('Login gagal — coba lagi')
    } finally {
      setSaving(false)
    }
  }

  const submitMfa = async (event: React.FormEvent) => {
    event.preventDefault()
    setAttempted(true)
    if (!/^\d{6}$/.test(code) || saving) return
    setSaving(true)
    try {
      const next = searchParams.get('next') ?? '/'
      const response = await fetch(`/api/auth/mfa?next=${encodeURIComponent(next)}`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }),
      })
      const data = await response.json().catch(() => null) as { error?: string; next?: string } | null
      if (!response.ok) { toast.error(data?.error ?? 'Verifikasi gagal'); setMfa(null); setCode(''); return }
      clearCurrentUserCache()
      router.replace(data?.next?.startsWith('/') && !data.next.startsWith('//') ? data.next : '/')
    } catch { toast.error('Verifikasi gagal — coba lagi') }
    finally { setSaving(false) }
  }

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle className="text-xl">Masuk Dashboard</CardTitle>
        <CardDescription>Affiliate LivouGroup</CardDescription>
      </CardHeader>
      <CardContent>
        {!authEnabled ? (
          <p className="rounded-md bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-400">
            SESSION_SECRET belum diset di server — mode terbuka (dev). Set env tersebut untuk mengaktifkan login.
          </p>
        ) : mfa ? (
          <form onSubmit={submitMfa} className="flex flex-col gap-4" noValidate>
            {mfa.secret && <Field>
              <FieldLabel htmlFor="mfa-secret">Setup autentikator</FieldLabel>
              <FieldDescription>Tambahkan kunci ini ke aplikasi autentikator. Jangan bagikan kunci kepada siapa pun.</FieldDescription>
              <Input id="mfa-secret" value={mfa.secret} readOnly autoComplete="off" />
            </Field>}
            <Field data-invalid={attempted && !/^\d{6}$/.test(code)}>
              <FieldLabel htmlFor="mfa-code">Kode autentikator</FieldLabel>
              <Input id="mfa-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
                onChange={event => setCode(event.target.value.replace(/\D/g, ''))} aria-invalid={attempted && !/^\d{6}$/.test(code)} autoFocus />
              {attempted && !/^\d{6}$/.test(code) && <FieldError>Masukkan kode 6 digit.</FieldError>}
            </Field>
            <Button type="submit" disabled={saving}>{saving ? 'Memeriksa…' : 'Verifikasi'}</Button>
            <Button type="button" variant="outline" disabled={saving} onClick={() => { setMfa(null); setCode(''); setAttempted(false) }}>Kembali</Button>
          </form>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
            <div className="grid gap-2">
              <Label htmlFor="username">Username</Label>
              <Input
                id="username"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                value={username}
                onChange={(e) => usernameField.handlers.onChange(e.target.value)}
                onBlur={usernameField.handlers.onBlur}
                aria-invalid={missingUsername}
                autoFocus
              />
              {missingUsername && <p className="text-sm text-destructive">Username wajib diisi.</p>}
            </div>
            <div className="grid gap-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => passwordField.handlers.onChange(e.target.value)}
                onBlur={passwordField.handlers.onBlur}
                aria-invalid={missingPassword}
              />
              {missingPassword && <p className="text-sm text-destructive">Password wajib diisi.</p>}
            </div>
            <Button type="submit" disabled={saving}>
              {saving ? 'Memeriksa…' : 'Masuk'}
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  )
}
