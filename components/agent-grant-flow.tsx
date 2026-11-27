'use client'

import { useCallback, useEffect, useState } from 'react'
import { AgentGrantList, type AgentGrantRow } from '@/components/agent-grant-list'
import { Button } from '@/components/ui/button'
import { FieldDescription, FieldError } from '@/components/ui/field'

/** Internal browser binding for a same-origin grant-list endpoint. */
export function AgentGrantFlow({ endpoint }: { endpoint: string }) {
  const [grants, setGrants] = useState<AgentGrantRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const target = new URL(endpoint, window.location.origin)
      if (target.origin !== window.location.origin) throw new Error('Endpoint berbeda origin')
      const response = await fetch(target, { cache: 'no-store' })
      if (!response.ok) throw new Error('Daftar akses belum tersedia')
      const data = await response.json() as { grants?: AgentGrantRow[] }
      if (!Array.isArray(data.grants)) throw new Error('Daftar akses belum tersedia')
      setGrants(data.grants)
    } catch {
      setError('Daftar akses agent belum dapat dimuat.')
    } finally {
      setLoading(false)
    }
  }, [endpoint])

  useEffect(() => { void load() }, [load])

  const revoke = async (grantId: string) => {
    const target = new URL(endpoint, window.location.origin)
    if (target.origin !== window.location.origin) throw new Error('Endpoint berbeda origin')
    const response = await fetch(target, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'revoke', delegationId: grantId }),
    })
    if (!response.ok) throw new Error('Akses belum dicabut')
    setGrants(current => current.filter(grant => grant.id !== grantId))
    await load()
  }

  if (loading && grants.length === 0) return <FieldDescription>Memuat akses agent…</FieldDescription>
  return <div className="flex min-w-0 flex-col gap-3">
    {error && <><FieldError>{error}</FieldError><Button type="button" variant="outline" disabled={loading} onClick={() => void load()}>Muat ulang akses</Button></>}
    {!error && <AgentGrantList grants={grants} onRevoke={revoke} />}
  </div>
}
