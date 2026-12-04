'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Copy, Info } from 'lucide-react'
import { AgentConsentFlow } from '@/components/agent-consent-flow'
import { AgentGrantFlow } from '@/components/agent-grant-flow'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/motion/tabs'
import { Alert, AlertDescription } from '@/components/reui/alert'
import {
  CodeBlock,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
} from '@/components/reui/code-block/code-block'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'

export type NativeAgentAccessProps = {
  workspaceId?: string
  mcpUrl?: string
  endpoint?: string
  pendingConsent?: boolean
  embedded?: boolean
}

type DiscoveryState = 'loading' | 'ready' | 'unavailable'
type ClientTab = 'claude-code' | 'antigravity' | 'codex'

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

/** Remote MCP setup, active control sessions, and optional manual OAuth client registration. */
export function NativeAgentAccess({
  workspaceId,
  mcpUrl,
  endpoint,
  pendingConsent = false,
  embedded = false,
}: NativeAgentAccessProps) {
  const resolvedEndpoint =
    endpoint ??
    (workspaceId
      ? `/api/agent-mcp/native/auth/${encodeURIComponent(workspaceId)}`
      : '/api/agent-mcp/native/auth/current')

  const [discovered, setDiscovered] = useState<{ endpoint: string; url: string | null } | null>(null)
  const [activeTab, setActiveTab] = useState<ClientTab>('claude-code')
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState('')
  const [manualOpen, setManualOpen] = useState(false)
  const [name, setName] = useState('')
  const [clientId, setClientId] = useState('')
  const [callback, setCallback] = useState('')
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [registered, setRegistered] = useState(false)
  const [registerError, setRegisterError] = useState('')
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (copyTimer.current) clearTimeout(copyTimer.current)
    }
  }, [])

  useEffect(() => {
    if (mcpUrl) return
    let cancelled = false
    const discover = async () => {
      try {
        const target = new URL(resolvedEndpoint, window.location.origin)
        if (target.origin !== window.location.origin) throw new Error('Endpoint berbeda origin')
        const response = await fetch(target, { cache: 'no-store' })
        if (!response.ok) {
          if (!cancelled) setDiscovered({ endpoint: resolvedEndpoint, url: null })
          return
        }
        const data = (await response.json()) as { mcpUrl?: unknown }
        const foundUrl =
          typeof data.mcpUrl === 'string' && data.mcpUrl.trim().length > 0
            ? data.mcpUrl.trim()
            : null
        if (!cancelled) setDiscovered({ endpoint: resolvedEndpoint, url: foundUrl })
      } catch {
        if (!cancelled) setDiscovered({ endpoint: resolvedEndpoint, url: null })
      }
    }
    void discover()
    return () => {
      cancelled = true
    }
  }, [mcpUrl, resolvedEndpoint])

  const discoveryState: DiscoveryState = mcpUrl
    ? 'ready'
    : !discovered || discovered.endpoint !== resolvedEndpoint
      ? 'loading'
      : discovered.url
        ? 'ready'
        : 'unavailable'
  const activeMcpUrl = mcpUrl ?? (discovered?.endpoint === resolvedEndpoint ? (discovered.url ?? '') : '')
  const callbackValid = isValidCallbackUrl(callback)
  const nameInvalid = attempted && !name.trim()
  const clientIdInvalid = attempted && !CLIENT_ID_PATTERN.test(clientId)
  const callbackInvalid = attempted && !callbackValid

  const copyUrl = () => {
    if (!activeMcpUrl) return
    setCopyError('')
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      setCopyError('URL belum tersalin. Salin langsung dari kotak alamat.')
      return
    }
    void navigator.clipboard.writeText(activeMcpUrl).then(
      () => {
        setCopied(true)
        if (copyTimer.current) clearTimeout(copyTimer.current)
        copyTimer.current = setTimeout(() => setCopied(false), 2000)
      },
      () => {
        setCopyError('URL belum tersalin. Salin langsung dari kotak alamat.')
      },
    )
  }

  const register = async () => {
    setAttempted(true)
    setRegistered(false)
    setRegisterError('')
    if (saving || !name.trim() || !CLIENT_ID_PATTERN.test(clientId) || !callbackValid) return
    setSaving(true)
    try {
      const target = new URL(resolvedEndpoint, window.location.origin)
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

  if (discoveryState === 'loading') {
    if (embedded) return null
    return (
      <div className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
        <Spinner className="size-4" aria-hidden="true" />
        <span>Memuat Remote MCP…</span>
      </div>
    )
  }

  if (discoveryState === 'unavailable') {
    if (embedded) return null
    return (
      <Alert variant="info">
        <Info aria-hidden="true" />
        <AlertDescription>Remote MCP belum tersedia untuk workspace ini.</AlertDescription>
      </Alert>
    )
  }

  const snippets: ReadonlyArray<{
    value: ClientTab
    label: string
    title: string
    language: string
    code: string
  }> = [
    {
      value: 'claude-code',
      label: 'Claude Code',
      title: 'Terminal',
      language: 'bash',
      code: `claude mcp add --transport http mobile ${activeMcpUrl}`,
    },
    {
      value: 'antigravity',
      label: 'Antigravity',
      title: 'mcp_config.json',
      language: 'json',
      code: `{"mcpServers":{"mobile":{"serverUrl":"${activeMcpUrl}"}}}`,
    },
    {
      value: 'codex',
      label: 'Codex',
      title: 'Terminal',
      language: 'bash',
      code: `codex mcp add mobile --url ${activeMcpUrl}`,
    },
  ]

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {pendingConsent && <AgentConsentFlow endpoint={resolvedEndpoint} controlKind="native" />}

      <Card className="min-w-0">
        <CardHeader>
          <CardTitle>Remote MCP</CardTitle>
          <CardDescription>
            Hubungkan Claude Code, Antigravity, atau Codex cukup dengan 1 URL ini.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex min-w-0 flex-col gap-5">
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Input
                aria-label="Alamat Remote MCP"
                readOnly
                value={activeMcpUrl}
                className="min-w-0 flex-1 font-mono text-xs"
              />
              <Button type="button" variant="outline" className="shrink-0" onClick={copyUrl}>
                {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                {copied ? 'Tersalin' : 'Salin URL'}
              </Button>
            </div>
            {copyError && <FieldError>{copyError}</FieldError>}
          </div>

          <Tabs
            value={activeTab}
            variant="pill"
            onValueChange={next => {
              if (next === 'claude-code' || next === 'antigravity' || next === 'codex') {
                setActiveTab(next)
              }
            }}
            className="min-w-0"
          >
            <TabsList aria-label="Pilih client MCP" className="border border-border bg-muted/50">
              {snippets.map(item => (
                <TabsTrigger key={item.value} value={item.value}>
                  {item.label}
                </TabsTrigger>
              ))}
            </TabsList>
            {snippets.map(item => (
              <TabsContent key={item.value} value={item.value} className="mt-3 min-w-0">
                <CodeBlock
                  code={item.code}
                  language={item.language}
                  highlight={false}
                  defaultWrap
                  className="min-w-0"
                >
                  <CodeBlockHeader className="justify-between">
                    <CodeBlockTitle>{item.title}</CodeBlockTitle>
                    <CodeBlockCopyButton labels={{ copy: 'Salin perintah', copied: 'Tersalin' }} />
                  </CodeBlockHeader>
                </CodeBlock>
              </TabsContent>
            ))}
          </Tabs>

          <Separator />

          <AgentGrantFlow endpoint={resolvedEndpoint} />

          <Separator />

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
