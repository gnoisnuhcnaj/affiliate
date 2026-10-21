'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Field, FieldGroup, FieldLabel, FieldError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
export function FreelancerLoginForm() {
  const router = useRouter()
  const [username, setUsername] = useState(''), [password, setPassword] = useState('')
  const [attempted, setAttempted] = useState(false), [saving, setSaving] = useState(false), [error, setError] = useState('')
  return <Card className="w-full max-w-sm"><CardHeader><CardTitle>Login Creator Space</CardTitle></CardHeader><CardContent><form onSubmit={async (event) => {
    event.preventDefault(); setAttempted(true); if (!username.trim() || !password) return
    setSaving(true); setError('')
    try { const response = await fetch('/api/freelance/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) }); const data: { error?: string } = await response.json(); if (!response.ok) throw new Error(data.error ?? 'Login gagal'); router.replace('/creator-space'); router.refresh() }
    catch (error) { setError(error instanceof Error ? error.message : 'Login gagal') } finally { setSaving(false) }
  }}><FieldGroup><Field data-invalid={attempted && !username.trim()}><FieldLabel htmlFor="freelance-username">Username atau Email</FieldLabel><Input id="freelance-username" autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} aria-invalid={attempted && !username.trim()} />{attempted && !username.trim() && <FieldError>ID wajib diisi.</FieldError>}</Field><Field data-invalid={attempted && !password}><FieldLabel htmlFor="freelance-password">Password</FieldLabel><Input id="freelance-password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} aria-invalid={attempted && !password} />{attempted && !password && <FieldError>Password wajib diisi.</FieldError>}</Field>{error && <FieldError>{error}</FieldError>}<Button disabled={saving} type="submit">{saving ? 'Memproses…' : 'Masuk'}</Button><Link href="/recover?realm=creator" className="text-center text-sm text-muted-foreground underline underline-offset-4">Lupa password?</Link></FieldGroup></form></CardContent></Card>
}
