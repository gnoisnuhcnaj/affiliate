'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronDown } from 'lucide-react'
import { AgentConsentFlow } from '@/components/agent-consent-flow'
import { AgentGrantFlow } from '@/components/agent-grant-flow'
import { ConnectClaudeGuide } from '@/components/connect-claude-guide'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

const CLIENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/

function isValidCallbackUrl(value: string): boolean {
  try {
    const url = new URL(value.trim())
    const loopback =
      ['127.0.0.1', '[::1]'].includes(url.hostname) ||
      (url.hostname === 'localhost' && Boolean(url.port))
    return (
      !url.username &&
      !url.password &&
      !url.hash &&
      (url.protocol === 'https:' || (url.protocol === 'http:' && loopback))
    )
  } catch {
    return false
  }
}

/** Connect an agent to the phones, see who is connected, and register an OAuth client by hand. */
export function NativeAgentAccess({
  workspaceId,
  pendingConsent = false,
}: {
  workspaceId: string
  pendingConsent?: boolean
}) {
  const router = useRouter()
  const endpoint = `/api/agent-mcp/native/auth/${encodeURIComponent(workspaceId)}`
  const [manualOpen, setManualOpen] = useState(false)
  const [name, setName] = useState('')
  const [clientId, setClientId] = useState('')
  const [callback, setCallback] = useState('')
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [registered, setRegistered] = useState(false)
  const [registerError, setRegisterError] = useState('')

  const callbackValid = isValidCallbackUrl(callback)
  const nameInvalid = attempted && !name.trim()
  const clientIdInvalid = attempted && !CLIENT_ID_PATTERN.test(clientId)
  const callbackInvalid = attempted && !callbackValid

  const register = async () => {
    setAttempted(true)
    setRegistered(false)
    setRegisterError('')
    if (saving || !name.trim() || !CLIENT_ID_PATTERN.test(clientId) || !callbackValid) return
    setSaving(true)
    try {
      const target = new URL(endpoint, window.location.origin)
      if (target.origin !== window.location.origin) throw new Error('Endpoint berbeda origin')
      const response = await fetch(target, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'register',
          client: { id: clientId, name: name.trim(), redirectUris: [callback.trim()] },
        }),
      })
      if (!response.ok) throw new Error('Registration unavailable')
      setRegistered(true)
    } catch {
      setRegisterError('Client belum terdaftar. Periksa Client ID yang unik dan callback resmi, lalu coba lagi.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {pendingConsent && <AgentConsentFlow endpoint={endpoint} controlKind="native" />}

      <Card className="min-w-0">
        <CardHeader>
          <CardTitle>Hubungkan Claude</CardTitle>
          <CardDescription>Setelah terhubung, Claude bisa mempelajari cara posting di HP Anda.</CardDescription>
        </CardHeader>
        <CardContent className="min-w-0">
          <ConnectClaudeGuide endpoint={endpoint} onFinish={() => router.push('/accounts?tab=devices')} />
        </CardContent>
      </Card>

      <Card className="min-w-0">
        <CardContent className="flex min-w-0 flex-col gap-4">
          <AgentGrantFlow endpoint={endpoint} />
          <Collapsible open={manualOpen} onOpenChange={setManualOpen} className="min-w-0">
            <CollapsibleTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-auto w-full justify-between px-0 py-1 text-xs font-normal text-muted-foreground hover:bg-transparent hover:text-foreground aria-expanded:bg-transparent dark:hover:bg-transparent"
              >
                <span className="truncate">Opsi lanjutan: Daftarkan Client OAuth manual</span>
                <ChevronDown
                  aria-hidden="true"
                  className={cn('size-4 shrink-0 transition-transform', manualOpen && 'rotate-180')}
                />
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-3">
              <form
                noValidate
                onSubmit={event => {
                  event.preventDefault()
                  void register()
                }}
              >
                <FieldGroup className="gap-4">
                  <Field data-invalid={nameInvalid || undefined}>
                    <FieldLabel htmlFor="native-client-name">Nama client</FieldLabel>
                    <Input
                      id="native-client-name"
                      value={name}
                      maxLength={100}
                      disabled={saving}
                      onChange={event => setName(event.target.value)}
                      aria-invalid={nameInvalid || undefined}
                    />
                    {nameInvalid && <FieldError>Nama client wajib diisi.</FieldError>}
                  </Field>

                  <Field data-invalid={clientIdInvalid || undefined}>
                    <FieldLabel htmlFor="native-client-id">Client ID</FieldLabel>
                    <Input
                      id="native-client-id"
                      value={clientId}
                      maxLength={100}
                      disabled={saving}
                      onChange={event => setClientId(event.target.value)}
                      aria-invalid={clientIdInvalid || undefined}
                    />
                    {clientIdInvalid && (
                      <FieldError>Gunakan 1–100 huruf, angka, tanda hubung atau underscore.</FieldError>
                    )}
                  </Field>

                  <Field data-invalid={callbackInvalid || undefined}>
                    <FieldLabel htmlFor="native-client-callback">Callback URI</FieldLabel>
                    <Input
                      id="native-client-callback"
                      value={callback}
                      maxLength={2048}
                      disabled={saving}
                      onChange={event => setCallback(event.target.value)}
                      aria-invalid={callbackInvalid || undefined}
                    />
                    {callbackInvalid && (
                      <FieldError>
                        {callback.trim()
                          ? 'Gunakan callback HTTPS atau loopback lokal yang valid, tanpa credential atau fragment.'
                          : 'Callback URI wajib diisi.'}
                      </FieldError>
                    )}
                  </Field>

                  {registerError && <FieldError role="alert">{registerError}</FieldError>}
                  {registered && (
                    <p role="status" className="text-sm text-muted-foreground">
                      Client terdaftar. Kembali ke client MCP untuk memulai koneksi OAuth.
                    </p>
                  )}

                  <div>
                    <Button type="submit" disabled={saving}>
                      {saving ? 'Mendaftarkan…' : 'Daftarkan client'}
                    </Button>
                  </div>
                </FieldGroup>
              </form>
            </CollapsibleContent>
          </Collapsible>
        </CardContent>
      </Card>
    </div>
  )
}
