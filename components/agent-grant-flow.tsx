'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertCircle } from 'lucide-react'
import { AgentGrantList, type AgentGrantRow } from '@/components/agent-grant-list'
import { Alert, AlertAction, AlertDescription } from '@/components/reui/alert'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'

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

  useEffect(() => {
    const timer = window.setTimeout(() => { void load() }, 0)
    return () => window.clearTimeout(timer)
  }, [load])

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

  if (loading && grants.length === 0) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner className="size-3.5" aria-hidden="true" />
        <span>Memuat agent yang terhubung…</span>
      </div>
    )
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {error && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertDescription>{error}</AlertDescription>
          <AlertAction>
            <Button type="button" variant="outline" size="xs" disabled={loading} onClick={() => void load()}>
              Muat ulang
            </Button>
          </AlertAction>
        </Alert>
      )}
      {!error && <AgentGrantList grants={grants} onRevoke={revoke} />}
    </div>
  )
}
