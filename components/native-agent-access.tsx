'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Copy, Info, RotateCcw, SlidersHorizontal } from 'lucide-react'
import { AgentConsentFlow } from '@/components/agent-consent-flow'
import { AgentGrantFlow } from '@/components/agent-grant-flow'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/motion/tabs'
import { Alert, AlertDescription } from '@/components/reui/alert'
import { Badge } from '@/components/reui/badge'
import {
  CodeBlock,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
} from '@/components/reui/code-block/code-block'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import { Spinner } from '@/components/ui/spinner'
import type { CalibrationPlatform } from '@/connector/protocol/mobile-calibration'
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

type CalibrationStatusState = {
  version: number
  updatedAt: string | null
  customizedPlatforms: CalibrationPlatform[]
  totalPatterns: number
}

const CALIBRATION_PLATFORM_LABELS: Record<CalibrationPlatform, string> = {
  tiktok: 'TikTok',
  instagram: 'Instagram',
  facebook: 'Facebook',
  shopee: 'Shopee',
}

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
  const [calibrationStatus, setCalibrationStatus] = useState<CalibrationStatusState | null>(null)
  const [resetDialogOpen, setResetDialogOpen] = useState(false)
  const [resettingCalibration, setResettingCalibration] = useState(false)
  const [resetError, setResetError] = useState('')
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!embedded) return
    let cancelled = false
    const loadCalibration = async () => {
      try {
        const res = await fetch('/api/internal-inventory/mobile-calibration', { cache: 'no-store' })
        if (!res.ok) return
        const data = (await res.json()) as {
          version?: unknown
          updatedAt?: unknown
          summary?: { customizedPlatforms?: unknown; totalPatterns?: unknown }
        }
        if (
          typeof data.version !== 'number' ||
          !data.summary ||
          !Array.isArray(data.summary.customizedPlatforms) ||
          typeof data.summary.totalPatterns !== 'number'
        ) {
          return
        }
        if (!cancelled) {
          setCalibrationStatus({
            version: data.version,
            updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : null,
            customizedPlatforms: data.summary.customizedPlatforms as CalibrationPlatform[],
            totalPatterns: data.summary.totalPatterns,
          })
        }
      } catch {
        // Ignore unavailable calibration summary on minimal fixtures.
      }
    }
    void loadCalibration()
    return () => {
      cancelled = true
    }
  }, [embedded])

  const resetCalibration = async () => {
    if (resettingCalibration) return
    setResettingCalibration(true)
    setResetError('')
    try {
      const res = await fetch('/api/internal-inventory/mobile-calibration', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reset', platform: 'all' }),
      })
      if (!res.ok) throw new Error('Reset gagal')
      const data = (await res.json()) as {
        version: number
        updatedAt: string | null
        summary: { customizedPlatforms: CalibrationPlatform[]; totalPatterns: number }
      }
      setCalibrationStatus({
        version: data.version,
        updatedAt: data.updatedAt,
        customizedPlatforms: data.summary.customizedPlatforms,
        totalPatterns: data.summary.totalPatterns,
      })
      setResetDialogOpen(false)
    } catch {
      setResetError('Reset kalibrasi belum berhasil. Coba lagi.')
    } finally {
      setResettingCalibration(false)
    }
  }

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

          <div className="flex min-w-0 flex-col gap-2.5 rounded-lg border bg-muted/20 p-3">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                <span className="text-sm font-medium text-foreground">
                  Kalibrasi layar otomatis (tanpa redeploy)
                </span>
              </div>
              {calibrationStatus && calibrationStatus.totalPatterns > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="primary-light" size="sm">
                    v{calibrationStatus.version} · {calibrationStatus.totalPatterns} aturan aktif
                  </Badge>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="text-muted-foreground hover:text-destructive"
                    onClick={() => {
                      setResetError('')
                      setResetDialogOpen(true)
                    }}
                  >
                    <RotateCcw aria-hidden="true" className="size-3.5" />
                    Reset ke bawaan
                  </Button>
                </div>
              ) : (
                <Badge variant="outline" size="sm">
                  Bawaan standar
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Agent yang terhubung ke URL Remote MCP di atas dapat langsung membaca layar HP, menguji tombol baru,
              dan menyimpan kalibrasi langsung ke server tanpa perlu deploy ulang.
            </p>
            {calibrationStatus && calibrationStatus.customizedPlatforms.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {calibrationStatus.customizedPlatforms.map(platform => (
                  <Badge key={platform} variant="secondary" size="sm">
                    {CALIBRATION_PLATFORM_LABELS[platform]} dikalibrasi
                  </Badge>
                ))}
              </div>
            )}
          </div>

          <AlertDialog
            open={resetDialogOpen}
            onOpenChange={open => {
              if (!open && !resettingCalibration) {
                setResetDialogOpen(false)
                setResetError('')
              }
            }}
          >
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Reset kalibrasi layar ke bawaan?</AlertDialogTitle>
                <AlertDialogDescription>
                  Semua aturan tombol kustom dari Agent akan dihapus dan seluruh HP kantor kembali memakai
                  kamus selector bawaan aplikasi.
                </AlertDialogDescription>
              </AlertDialogHeader>
              {resetError && <FieldError>{resetError}</FieldError>}
              <AlertDialogFooter>
                <AlertDialogCancel disabled={resettingCalibration}>Batal</AlertDialogCancel>
                <Button
                  variant="destructive"
                  disabled={resettingCalibration}
                  onClick={() => void resetCalibration()}
                >
                  {resettingCalibration ? 'Mereset…' : 'Reset ke bawaan'}
                </Button>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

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
