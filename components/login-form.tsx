'use client'

import { useRef, useState } from 'react'
import { useTouchedField } from '@/hooks/use-touched-field'
import { useRouter, useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { clearCurrentUserCache } from '@/hooks/use-current-user'

type LoginRealm = 'staff' | 'creator'

/** Shared presentation only: each realm retains its own API, cookie and access gates. */
export function LoginForm({ authEnabled, initialRealm = null }: { authEnabled: boolean; initialRealm?: LoginRealm | null }) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [realm, setRealm] = useState<LoginRealm | null>(initialRealm)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inFlight = useRef(false)
  const usernameField = useTouchedField(setUsername)
  const passwordField = useTouchedField(setPassword)
  const missingUsername = usernameField.show(username.trim() === '', attempted)
  const missingPassword = passwordField.show(password === '', attempted)

  const selectRealm = (next: LoginRealm) => {
    if (inFlight.current || next === realm) return
    setRealm(next)
    setUsername('')
    setPassword('')
    setAttempted(false)
    setError(null)
    usernameField.reset()
    passwordField.reset()
  }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!realm || inFlight.current) return
    setAttempted(true)
    if (!username.trim() || !password) return
    inFlight.current = true
    setSaving(true)
    setError(null)
    let authenticated = false
    try {
      const next = searchParams.get('next') ?? '/'
      const endpoint = realm === 'staff' ? `/api/auth/login?next=${encodeURIComponent(next)}` : '/api/creator-space/auth/login'
      const response = await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) })
      const data = await response.json().catch(() => null) as { error?: string; next?: string } | null
      if (!response.ok) { setError(data?.error ?? 'Login gagal'); return }
      authenticated = true
      if (realm === 'creator') {
        router.replace('/creator-space')
        router.refresh()
        return
      }
      const target = data?.next && data.next.startsWith('/') && !data.next.startsWith('//') ? data.next : '/'
      clearCurrentUserCache()
      router.replace(target)
    } catch { setError('Login gagal — coba lagi') }
    finally {
      setPassword('')
      setAttempted(false)
      passwordField.reset()
      if (!authenticated) { setSaving(false); inFlight.current = false }
    }
  }

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle className="text-xl">Masuk</CardTitle>
        <CardDescription>Affiliate LivouGroup</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Pilih jenis login">
          <Button type="button" variant={realm === 'staff' ? 'default' : 'outline'} aria-pressed={realm === 'staff'} disabled={saving} onClick={() => selectRealm('staff')}>Login sebagai Staff</Button>
          <Button type="button" variant={realm === 'creator' ? 'default' : 'outline'} aria-pressed={realm === 'creator'} disabled={saving} onClick={() => selectRealm('creator')}>Login sebagai Creator</Button>
        </div>
        {!realm && <p className="text-sm text-muted-foreground">Pilih Staff atau Creator untuk masuk.</p>}
        {realm === 'staff' && !authEnabled ? <p className="text-sm text-muted-foreground">SESSION_SECRET belum diset di server — mode terbuka (dev). Set env tersebut untuk mengaktifkan login.</p> : realm && (
          <form onSubmit={submit} noValidate>
            <FieldGroup>
              <Field data-invalid={missingUsername || undefined}>
                <FieldLabel htmlFor="username">ID (Username atau Email)</FieldLabel>
                <Input id="username" autoComplete="username" autoCapitalize="none" spellCheck={false} value={username} onChange={(event) => usernameField.handlers.onChange(event.target.value)} onBlur={usernameField.handlers.onBlur} aria-invalid={missingUsername} />
                {missingUsername && <FieldError>ID wajib diisi.</FieldError>}
              </Field>
              <Field data-invalid={missingPassword || undefined}>
                <FieldLabel htmlFor="password">Password</FieldLabel>
                <Input id="password" type="password" autoComplete="current-password" value={password} onChange={(event) => passwordField.handlers.onChange(event.target.value)} onBlur={passwordField.handlers.onBlur} aria-invalid={missingPassword} />
                {missingPassword && <FieldError>Password wajib diisi.</FieldError>}
              </Field>
              {error && <FieldError role="alert">{error}</FieldError>}
              <Button type="submit" disabled={saving}>{saving ? 'Memeriksa…' : 'Masuk'}</Button>
              <p className="text-center text-sm text-muted-foreground">Lupa password? Hubungi pengelola.</p>
            </FieldGroup>
          </form>
        )}
      </CardContent>
    </Card>
  )
}
