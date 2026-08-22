'use client'

import { useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export function LoginForm({ authEnabled }: { authEnabled: boolean }) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [password, setPassword] = useState('')
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)

  const missing = attempted && password.trim() === ''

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
      router.replace(data?.next && data.next.startsWith('/') ? data.next : '/')
    } catch {
      toast.error('Login gagal — coba lagi')
    } finally {
      setSaving(false)
    }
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
            DASHBOARD_PASSWORD belum diset di server — mode terbuka (dev). Set env tersebut untuk mengaktifkan login.
          </p>
        ) : (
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
        )}
      </CardContent>
    </Card>
  )
}
