'use client'

import { useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

interface MemberOption {
  id: string
  name: string
  type: string
  status?: string
}

/**
 * Two-step login: shared password first, then "who are you?" — a lightweight
 * identity pick from active team members (attribution only). When auth is
 * disabled (local dev) or no team exists yet, the pick is skipped entirely.
 */
export function LoginForm({ authEnabled }: { authEnabled: boolean }) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [step, setStep] = useState<'password' | 'identity'>('password')
  const [members, setMembers] = useState<MemberOption[]>([])
  const [nextUrl, setNextUrl] = useState('/')
  const [password, setPassword] = useState('')
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)

  const missing = attempted && password.trim() === ''

  const finish = (target: string) => {
    router.replace(target.startsWith('/') ? target : '/')
  }

  /** After a valid password: ask who's working unless there is nobody to pick. */
  const loadIdentityStep = async (target: string): Promise<boolean> => {
    try {
      const res = await fetch('/api/team')
      const data = (await res.json().catch(() => null)) as { members?: MemberOption[] } | null
      const active = (data?.members ?? []).filter((m) => m.status === 'active')
      if (active.length === 0) return false
      setMembers(active)
      setNextUrl(target)
      return true
    } catch {
      return false
    }
  }

  const pickMember = async (memberId: string) => {
    setSaving(true)
    try {
      const res = await fetch('/api/auth/identity', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ memberId }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null
        toast.error(data?.error ?? 'Gagal menyimpan identitas')
        return
      }
      finish(nextUrl)
    } catch {
      toast.error('Gagal menyimpan identitas')
    } finally {
      setSaving(false)
    }
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setAttempted(true)
    if (!password.trim() || saving) return
    setSaving(true)
    try {
      const next = searchParams.get('next') ?? '/'
      const res = await fetch(`/api/auth/login?next=${encodeURIComponent(next)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password }),
      })
      const data = (await res.json().catch(() => null)) as { error?: string; next?: string } | null
      if (!res.ok) {
        toast.error(data?.error ?? 'Login gagal')
        return
      }
      const target = data?.next && data.next.startsWith('/') ? data.next : '/'
      const picked = await loadIdentityStep(target)
      if (picked) setStep('identity')
      else finish(target)
    } catch {
      toast.error('Login gagal — coba lagi')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle className="text-xl">{step === 'password' ? 'Masuk Dashboard' : 'Kamu siapa?'}</CardTitle>
        <CardDescription>
          {step === 'password' ? 'Affiliate LivouGroup' : 'Pilih identitasmu untuk atribusi PIC.'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {!authEnabled && step === 'password' ? (
          <p className="rounded-md bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-400">
            DASHBOARD_PASSWORD belum diset di server — mode terbuka (dev). Set env tersebut untuk mengaktifkan login.
          </p>
        ) : step === 'password' ? (
          <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
            <div className="grid gap-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={missing}
                autoFocus
              />
              {missing && <p className="text-sm text-destructive">Password wajib diisi.</p>}
            </div>
            <Button type="submit" disabled={saving}>
              {saving ? 'Memeriksa…' : 'Masuk'}
            </Button>
          </form>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {members.map((m) => (
              <Button key={m.id} variant="outline" onClick={() => pickMember(m.id)} disabled={saving} className="justify-start">
                <span className="truncate">{m.name}</span>
                {m.type === 'agent' && (
                  <Badge variant="secondary" className="ml-auto shrink-0">
                    Agent
                  </Badge>
                )}
              </Button>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
