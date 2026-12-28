'use client'

import { useCallback, useEffect, useState } from 'react'
import { ChartNoAxesColumn, Check, Copy, ExternalLink, PartyPopper, Smartphone, WandSparkles } from 'lucide-react'
import type { AgentGrantRow } from '@/components/agent-grant-list'
import { AgentBrandTile } from '@/components/accounts-shared-ui'
import { GuideSteps, Hint, Waiting } from '@/components/guide-steps'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { FieldError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'

export const PHONE_AGENT_ENDPOINT = '/api/agent-mcp/native/auth/current'
/** Where Claude lists its connectors; the "+ Add" button is on that page. */
const CLAUDE_CONNECTORS_URL = 'https://claude.ai/customize/connectors'
const POLL_MS = 3000

export interface PhoneAgentAccess {
  mcpUrl: string
  /** Agents that may move a phone. Reading its status alone is not enough to calibrate. */
  grants: AgentGrantRow[]
}

/** Null when this website has no phone control; throws when the answer could not be read. */
export async function readPhoneAgentAccess(endpoint = PHONE_AGENT_ENDPOINT): Promise<PhoneAgentAccess | null> {
  const response = await fetch(endpoint, { cache: 'no-store' })
  if (!response.ok) {
    if (response.status >= 500 && response.status !== 503) throw new Error()
    return null
  }
  const data = (await response.json()) as { mcpUrl?: unknown; grants?: AgentGrantRow[] }
  if (typeof data.mcpUrl !== 'string' || !data.mcpUrl) return null
  return { mcpUrl: data.mcpUrl, grants: (data.grants ?? []).filter((grant) => grant.scope === 'devices:control') }
}

type AppId = 'claude' | 'claude-code' | 'other'

interface AgentApp {
  label: string
  copyTitle: string
  copyText: (url: string) => string
  addTitle: string
  addSteps: readonly string[]
}

const APPS: Record<AppId, AgentApp> = {
  claude: {
    label: 'Claude',
    copyTitle: 'Salin alamat ini',
    copyText: (url) => url,
    addTitle: 'Tempel di Claude',
    addSteps: [
      'Tekan + Add, lalu Add custom connector.',
      'Tempel alamatnya, tekan Continue, lalu Add.',
      'Tekan Connect.',
    ],
  },
  'claude-code': {
    label: 'Claude Code',
    copyTitle: 'Jalankan di terminal',
    copyText: (url) => `claude mcp add --transport http livou-mobile ${url}`,
    addTitle: 'Masuk dari Claude Code',
    addSteps: ['Buka Claude Code, lalu ketik /mcp.', 'Pilih livou-mobile, lalu ikuti login di browser.'],
  },
  other: {
    label: 'Lainnya',
    copyTitle: 'Salin alamat ini',
    copyText: (url) => url,
    addTitle: 'Tempel di aplikasi Anda',
    addSteps: ['Tambahkan sebagai server MCP baru, jenis HTTP.', 'Ikuti login yang terbuka di browser.'],
  },
}
const APP_IDS = Object.keys(APPS) as AppId[]

/**
 * Connects Claude to the phones of this website. It keeps looking for the new permission, so the
 * last step finishes by itself once the person has pressed "Izinkan" in the other tab.
 */
export function ConnectClaudeGuide({
  endpoint = PHONE_AGENT_ENDPOINT,
  onFinish,
}: {
  endpoint?: string
  onFinish: () => void
}) {
  const [app, setApp] = useState<AppId>('claude')
  /** Undefined while loading, null when phone control is switched off on this website. */
  const [access, setAccess] = useState<PhoneAgentAccess | null | undefined>(undefined)
  const [knownIds, setKnownIds] = useState<ReadonlySet<string> | null>(null)
  const [failed, setFailed] = useState(false)
  const [copied, setCopied] = useState(false)
  const [copyFailed, setCopyFailed] = useState(false)

  const connected = knownIds ? access?.grants.find((grant) => !knownIds.has(grant.id)) : undefined
  const done = connected !== undefined

  const refresh = useCallback(async () => {
    try {
      const next = await readPhoneAgentAccess(endpoint)
      setAccess(next)
      setKnownIds((ids) => ids ?? new Set(next?.grants.map((grant) => grant.id)))
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [endpoint])
  useEffect(() => {
    if (done) return
    const initial = setTimeout(() => void refresh(), 0)
    const timer = setInterval(() => void refresh(), POLL_MS)
    return () => {
      clearTimeout(initial)
      clearInterval(timer)
    }
  }, [refresh, done])

  if (access === undefined) {
    return (
      <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
        {failed ? 'Alamat belum bisa dimuat. Dicoba lagi otomatis.' : <><Spinner /> Menyiapkan alamat…</>}
      </div>
    )
  }
  if (access === null) {
    return <Hint>Kendali HP belum aktif di website ini, atau akun Anda belum boleh mengaturnya.</Hint>
  }
  if (connected) {
    return (
      <div className="flex flex-col items-center gap-5 py-4 text-center">
        <span className="flex size-14 items-center justify-center rounded-full bg-success/10 text-success">
          <PartyPopper className="size-7" aria-hidden="true" />
        </span>
        <div className="flex flex-col gap-1">
          <h3 className="text-lg font-semibold tracking-tight">{connected.clientName} terhubung</h3>
          <Hint>
            Sekarang bisa menggerakkan {connected.allPhones ? 'semua HP Anda' : connected.deviceNames.join(', ')}
            {connected.websiteData && ' dan membaca data website'}. Coba kabari di obrolan Claude: &ldquo;cek HP
            saya&rdquo;.
          </Hint>
        </div>
        <Button size="lg" onClick={onFinish}>
          Selesai
        </Button>
      </div>
    )
  }

  const { copyTitle, copyText, addTitle, addSteps } = APPS[app]
  const text = copyText(access.mcpUrl)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopyFailed(false)
      setCopied(true)
    } catch {
      setCopyFailed(true)
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Tabs
        value={app}
        onValueChange={(next) => {
          setApp(next as AppId)
          setCopied(false)
          setCopyFailed(false)
        }}
      >
        <TabsList aria-label="Aplikasi yang dipakai" className="w-full group-data-horizontal/tabs:h-10">
          {APP_IDS.map((id) => (
            <TabsTrigger key={id} value={id}>
              {APPS[id].label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <GuideSteps
        steps={[
          {
            id: 'copy',
            title: copyTitle,
            status: copied ? 'done' : 'current',
            body: (
              <div className="flex min-w-0 flex-col gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Input
                    readOnly
                    aria-label={copyTitle}
                    value={text}
                    className="min-w-0 flex-1 font-mono text-xs"
                    onFocus={(event) => event.target.select()}
                  />
                  <Button
                    type="button"
                    variant={copied ? 'outline' : 'default'}
                    className="shrink-0"
                    onClick={() => void copy()}
                  >
                    {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                    {copied ? 'Tersalin' : 'Salin'}
                  </Button>
                </div>
                {copyFailed && <FieldError>Belum tersalin. Tekan kotaknya, lalu salin sendiri.</FieldError>}
              </div>
            ),
          },
          {
            id: 'add',
            title: addTitle,
            status: copied ? 'current' : 'waiting',
            body: copied && (
              <>
                {app === 'claude' && (
                  <Button asChild className="w-fit">
                    <a href={CLAUDE_CONNECTORS_URL} target="_blank" rel="noopener noreferrer">
                      Buka Claude
                      <ExternalLink data-icon="inline-end" aria-hidden="true" />
                    </a>
                  </Button>
                )}
                <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm leading-5 marker:text-muted-foreground">
                  {addSteps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
                {app === 'claude' && (
                  <Hint>
                    Sekali ditambahkan, berlaku juga di aplikasi Claude di HP dan komputer. Paket gratis hanya bisa
                    memakai satu konektor. Di paket Team, pemilik organisasi yang menambahkannya.
                  </Hint>
                )}
              </>
            ),
          },
          {
            id: 'allow',
            title: 'Pilih HP, lalu tekan Izinkan',
            status: 'waiting',
            body: copied && <Waiting>Halaman izin terbuka sendiri. Menunggu Anda menekan Izinkan…</Waiting>,
          },
        ]}
      />
      {failed && <Hint problem>Status belum bisa diperbarui. Dicoba lagi otomatis.</Hint>}
    </div>
  )
}

const FEATURES = [
  {
    icon: Smartphone,
    title: 'Menggerakkan HP',
    hint: 'Membuka aplikasi, mengunggah, dan mengecek layar HP Anda.',
  },
  {
    icon: ChartNoAxesColumn,
    title: 'Membaca data website',
    hint: 'Konten, produk, akun, dan hasil unggahan.',
  },
  {
    icon: WandSparkles,
    title: 'Belajar cara posting',
    hint: 'Mencari langkahnya sendiri, juga saat tampilan aplikasi berubah.',
  },
]

/** First thing a new customer sees: what the connection is for, and one button. */
export function ConnectClaudeIntro({ onConnect }: { onConnect: () => void }) {
  return (
    <section className="flex w-full max-w-xl flex-col items-start gap-10 py-4 sm:py-8">
      <div className="flex flex-col items-start gap-6">
        <AgentBrandTile clientKind="claude" className="size-10 [&_svg]:size-10" />
        <div className="flex flex-col gap-2">
          <h3 className="text-2xl leading-8 font-semibold tracking-tight">Hubungkan Claude</h3>
          <p className="text-base leading-6 text-muted-foreground">Satu sambungan untuk HP dan data website Anda.</p>
        </div>
        <Button size="lg" className="h-12 rounded-full px-6 text-base" onClick={onConnect}>
          Hubungkan
        </Button>
      </div>
      <ul className="w-full divide-y rounded-2xl border bg-card">
        {FEATURES.map(({ icon: Icon, title, hint }) => (
          <li key={title} className="flex items-center gap-5 px-5 py-5 sm:px-7">
            <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <div className="flex min-w-0 flex-col gap-1">
              <span className="text-sm leading-5 font-medium">{title}</span>
              <span className="text-sm leading-5 text-muted-foreground">{hint}</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function ConnectClaudeDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Hubungkan Claude</DialogTitle>
          <DialogDescription>
            Satu sambungan untuk HP dan data website Anda.
          </DialogDescription>
        </DialogHeader>
        <ConnectClaudeGuide onFinish={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}
