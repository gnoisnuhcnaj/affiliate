'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertCircle } from 'lucide-react'
import { AgentConsentPanel, type AgentConsentDecision, type AgentConsentView } from '@/components/agent-consent-panel'
import { Alert, AlertAction, AlertDescription } from '@/components/reui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

/** Internal consent-page binding; never put confirmation secrets in URLs or browser storage. */
export function AgentConsentFlow({
  endpoint,
  authorization,
  controlKind = 'launch',
}: {
  endpoint: string
  authorization?: Record<string, string>
  controlKind?: 'launch' | 'native'
}) {
  const [view, setView] = useState<AgentConsentView | null>(null)
  const [pending, setPending] = useState<{ id: string; confirmation: string } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const running = useRef(false)
  const authorizationJson = JSON.stringify(authorization)

  const start = useCallback(async () => {
    if (running.current) return
    running.current = true
    setLoading(true)
    setError('')
    try {
      const target = new URL(endpoint, window.location.origin)
      if (target.origin !== window.location.origin) throw new Error('Endpoint berbeda origin')
      const detailsResponse = await fetch(target, { cache: 'no-store' })
      if (!detailsResponse.ok) throw new Error('Akses workspace belum tersedia')
      const details = await detailsResponse.json() as {
        workspaceName: string
        devices: Array<{ id: string; name: string }>
        mayGiveWebsiteData?: boolean
      }
      const command = authorizationJson === undefined
        ? { action: 'resume' }
        : { action: 'begin', authorization: JSON.parse(authorizationJson) as Record<string, string> }
      const response = await fetch(target, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(command),
      })
      const request = await response.json() as {
        id: string
        confirmation: string
        expiresAt: string
        client: { name: string }
        scope?: unknown
        error?: string
      }
      if (
        !response.ok ||
        request.error ||
        (request.scope !== 'devices:read' && request.scope !== 'devices:control') ||
        (controlKind === 'native' && request.scope !== 'devices:control')
      ) {
        throw new Error('Permintaan akses belum tersedia')
      }
      setPending({ id: request.id, confirmation: request.confirmation })
      setView({
        clientName: request.client.name,
        workspaceName: details.workspaceName,
        devices: details.devices,
        websiteData: details.mayGiveWebsiteData === true,
        scope: request.scope,
        expiresAt: request.expiresAt,
      })
    } catch {
      setError('Halaman izin belum bisa dimuat. Belum ada akses yang diberikan. Kalau tetap gagal, ulangi dari Claude.')
    } finally {
      running.current = false
      setLoading(false)
    }
  }, [endpoint, authorizationJson, controlKind])

  useEffect(() => {
    const timer = window.setTimeout(() => { void start() }, 0)
    return () => window.clearTimeout(timer)
  }, [start])

  const decide = async (decision: AgentConsentDecision) => {
    if (!pending) throw new Error('No consent request')
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'decide',
        consentId: pending.id,
        confirmation: pending.confirmation,
        ...decision,
      }),
    })
    const result = await response.json() as { callbackUrl?: string }
    if (!response.ok || !result.callbackUrl) throw new Error('Consent unavailable')
    // Callback is constructed by the server from the registered, consumed consent request.
    const callback = new URL(result.callbackUrl)
    const loopback = ['127.0.0.1', '[::1]'].includes(callback.hostname) || (callback.hostname === 'localhost' && callback.port !== '')
    if (
      callback.username ||
      callback.password ||
      callback.hash ||
      (callback.protocol !== 'https:' && !(callback.protocol === 'http:' && loopback))
    ) {
      throw new Error('Invalid callback')
    }
    window.location.assign(callback.href)
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {error && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertDescription>{error}</AlertDescription>
          <AlertAction>
            <Button type="button" variant="outline" size="xs" onClick={() => void start()}>
              Coba lagi
            </Button>
          </AlertAction>
        </Alert>
      )}
      {loading && !view && !error && (
        <Card className="mx-auto w-full max-w-md">
          <CardHeader>
            <Skeleton className="h-5 w-44" />
            <Skeleton className="h-4 w-64" />
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <Skeleton className="h-12 w-full rounded-lg" />
            <Skeleton className="h-9 w-full rounded-lg" />
          </CardContent>
        </Card>
      )}
      {view && pending && (
        <AgentConsentPanel key={pending.id} view={view} controlKind={controlKind} onDecision={decide} />
      )}
    </div>
  )
}
