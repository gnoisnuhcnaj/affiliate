'use client'

import { useEffect, useRef, useState } from 'react'
import { Collapsible, CollapsibleContent } from '@/components/motion/collapsible'
import { Loader } from '@/components/motion/loader'
import { LayoutGroup, motion, useReducedMotion } from 'motion/react'
import { SPRING_LAYOUT } from '@/lib/ease'
import { useTouchedField } from '@/hooks/use-touched-field'
import { useRouter, useSearchParams } from 'next/navigation'
import Image from 'next/image'
import { Eye, EyeOff, Lock, User } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { StatefulButton } from '@/components/motion/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/motion/tabs'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/motion/input'
import { clearCurrentUserCache } from '@/hooks/use-current-user'

type LoginRealm = 'staff' | 'creator'

const PASSWORD_VISIBILITY_LABELS = {
  hidden: 'Tampilkan password',
  visible: 'Sembunyikan password',
} as const

/** Shared presentation only: each realm retains its own API, cookie and access gates. */
export function LoginForm({ authEnabled, initialRealm = null }: { authEnabled: boolean; initialRealm?: LoginRealm | null }) {
  const router = useRouter()
  const reduceMotion = useReducedMotion()
  const searchParams = useSearchParams()
  const [realm, setRealm] = useState<LoginRealm | null>(initialRealm)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [revealPassword, setRevealPassword] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inFlight = useRef(false)
  const [authenticated, setAuthenticated] = useState(false)
  const redirectTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => {
    if (redirectTimer.current) clearTimeout(redirectTimer.current)
  }, [])
  const usernameField = useTouchedField(setUsername)
  const passwordField = useTouchedField(setPassword)
  const missingUsername = usernameField.show(username.trim() === '', attempted)
  const missingPassword = passwordField.show(password === '', attempted)

  const selectRealm = (next: LoginRealm) => {
    if (inFlight.current || next === realm) return
    setRealm(next)
    setUsername('')
    setPassword('')
    setRevealPassword(false)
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
    let loginSucceeded = false
    try {
      const next = searchParams.get('next') ?? '/'
      const endpoint = realm === 'staff' ? `/api/auth/login?next=${encodeURIComponent(next)}` : '/api/creator-space/auth/login'
      const response = await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) })
      const data = await response.json().catch(() => null) as { error?: string; next?: string } | null
      if (!response.ok) { setError(data?.error ?? 'Login gagal'); return }
      loginSucceeded = true
      setAuthenticated(true)
      const target = realm === 'creator' ? '/creator-space' :
        data?.next && data.next.startsWith('/') && !data.next.startsWith('//') ? data.next : '/'
      if (realm === 'staff') clearCurrentUserCache()
      redirectTimer.current = setTimeout(() => {
        router.replace(target)
        if (realm === 'creator') router.refresh()
      }, 3000)
    } catch { setError('Login gagal — coba lagi') }
    finally {
      setPassword('')
      setAttempted(false)
      passwordField.reset()
      if (!loginSucceeded) { setSaving(false); inFlight.current = false }
    }
  }

  return (
    <LayoutGroup>
    <motion.div layout={reduceMotion ? false : 'position'} transition={{ layout: SPRING_LAYOUT }} className="flex w-full max-w-sm flex-col items-center gap-6">
      <motion.div layout={reduceMotion ? false : 'position'} transition={{ layout: SPRING_LAYOUT }} className="flex flex-col items-center gap-2">
        <Image src="/livougroup-logo.png" alt="LIVOUgroup" width={701} height={111} priority className="h-auto w-64 dark:invert" />
        <p className="text-sm text-muted-foreground">Affiliate</p>
      </motion.div>
      <Collapsible open={!authenticated}>
        <CollapsibleContent aria-labelledby="login-title">
      <section aria-labelledby="login-title" className="flex w-full flex-col gap-5 rounded-3xl border border-border p-6">
        <div className="flex flex-col gap-1">
          <h1 id="login-title" className="text-xl font-semibold tracking-tight text-foreground">Login</h1>
        </div>
        <Tabs value={realm ?? ''} onValueChange={(value) => {
          if (value === 'staff' || value === 'creator') selectRealm(value)
        }} variant="pill">
          <TabsList aria-label="Pilih jenis login" className="w-full [&>div]:min-w-0 [&>div]:flex-1 [&>div>button]:w-full">
            <TabsTrigger value="staff" disabled={saving} className="flex-1">Staff</TabsTrigger>
            <TabsTrigger value="creator" disabled={saving} className="flex-1">Creator</TabsTrigger>
          </TabsList>
        </Tabs>
        <Collapsible open={realm !== null}>
          <CollapsibleContent aria-label="Form login" aria-labelledby={undefined}>
        {realm === 'staff' && !authEnabled ? <p className="text-sm text-muted-foreground">SESSION_SECRET belum diset di server — mode terbuka (dev). Set env tersebut untuk mengaktifkan login.</p> : realm && (
          <form onSubmit={submit} noValidate>
            <FieldGroup>
              <Field data-invalid={missingUsername || undefined}>
                <FieldLabel htmlFor="username">Username / Email</FieldLabel>
                <Input id="username" autoComplete="username" autoCapitalize="none" spellCheck={false} value={username} onChange={usernameField.handlers.onChange} onBlur={usernameField.handlers.onBlur} leftIcon={<User />} error={missingUsername} aria-invalid={missingUsername} disabled={saving} />
                {missingUsername && <FieldError>Username / Email wajib diisi.</FieldError>}
              </Field>
              <Field data-invalid={missingPassword || undefined}>
                <FieldLabel htmlFor="password">Password</FieldLabel>
                <Input id="password" type={revealPassword ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={passwordField.handlers.onChange} onBlur={passwordField.handlers.onBlur} leftIcon={<Lock />} rightIcon={
                  <Button type="button" variant="ghost" size="icon-sm" className="rounded-full" aria-label={PASSWORD_VISIBILITY_LABELS[revealPassword ? 'visible' : 'hidden']} aria-pressed={revealPassword} disabled={saving} onClick={() => setRevealPassword((value) => !value)}>
                    {revealPassword ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                  </Button>
                } error={missingPassword} aria-invalid={missingPassword} disabled={saving} />
                {missingPassword && <FieldError>Password wajib diisi.</FieldError>}
              </Field>
              {error && <FieldError role="alert">{error}</FieldError>}
              <StatefulButton type="submit" state={saving ? 'loading' : 'idle'} loadingText="Memeriksa…" disabled={saving} className="w-full">Masuk</StatefulButton>
              <p className="text-center text-sm text-muted-foreground">Lupa password? Hubungi pengelola.</p>
            </FieldGroup>
          </form>
        )}
          </CollapsibleContent>
        </Collapsible>
      </section>
        </CollapsibleContent>
      </Collapsible>
      {authenticated && <Loader variant="metaballs" size={48} label="Login berhasil, membuka halaman…" />}
    </motion.div>
    </LayoutGroup>
  )
}
