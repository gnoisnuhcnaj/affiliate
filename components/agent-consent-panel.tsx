'use client'

import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { AgentBrandTile, inferAgentClientKind } from '@/components/accounts-shared-ui'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { FieldError } from '@/components/ui/field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  AGENT_SESSION_DURATIONS,
  DEFAULT_AGENT_SESSION_DURATION,
  isAgentSessionDurationValue,
  resolveAgentDurationExpiresAt,
  type AgentSessionDurationValue,
} from '@/lib/agent-auth/durations'
import { cn } from '@/lib/utils'

export type AgentConsentView = {
  clientName: string
  workspaceName: string
  scope: 'devices:read' | 'devices:control'
  devices: Array<{ id: string; name: string }>
  /** Approving also opens the website data; only the owner can give that. */
  websiteData?: boolean
  expiresAt: string
}

export type AgentConsentDecision =
  | { decision: 'denied' }
  | { decision: 'approved'; deviceIds: string[]; allPhones?: true; expiresAt?: string }

function describeAccess(view: AgentConsentView): { warning: string; detail: string } {
  if (view.scope === 'devices:read') {
    return {
      warning: `${view.clientName} hanya bisa melihat apakah HP tersambung.`,
      detail: 'Layar HP tidak terlihat dan tidak bisa digerakkan.',
    }
  }
  return {
    warning: `${view.clientName} bisa melihat layar HP dan menekan tombol apa pun, termasuk tombol posting.`,
    detail: view.websiteData
      ? 'Juga membaca konten, produk, akun, dan hasil unggahan di website, serta mencatat angka performanya.'
      : 'Data website tidak ikut dibuka.',
  }
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-11 items-center gap-4 px-4 py-2">
      <dt className="w-20 shrink-0 text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 flex-1 text-sm font-medium break-words">{children}</dd>
    </div>
  )
}

/** Asks once for everything. There is nothing to choose per phone (ADR-0107). */
export function AgentConsentPanel({
  view,
  onDecision,
  controlKind = 'launch',
}: {
  /** Only native control keeps covering phones that are added later. */
  controlKind?: 'launch' | 'native'
  view: AgentConsentView
  onDecision: (decision: AgentConsentDecision) => Promise<void>
}) {
  const id = useId()
  const [duration, setDuration] = useState<AgentSessionDurationValue>(DEFAULT_AGENT_SESSION_DURATION)
  const [saving, setSaving] = useState(false)
  const [completed, setCompleted] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const control = view.scope === 'devices:control'
  const coversNewPhones = controlKind === 'native' && control
  const { warning, detail } = describeAccess(view)
  const clientKind = inferAgentClientKind(view.clientName)

  const decide = async (decision: AgentConsentDecision) => {
    if (saving || completed) return
    setSaving(true)
    setError(null)
    try {
      await onDecision(decision)
      setCompleted(true)
    } catch {
      setError('Keputusan belum tersimpan. Coba lagi, atau ulangi dari awal kalau halaman ini sudah lama terbuka.')
    } finally {
      setSaving(false)
    }
  }

  const approve = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (view.devices.length === 0) {
      setError('Belum ada HP yang tersambung. Siapkan HP dulu di Account → Devices, lalu ulangi.')
      return
    }
    await decide({
      decision: 'approved',
      deviceIds: view.devices.map((device) => device.id),
      ...(coversNewPhones ? { allPhones: true as const } : {}),
      expiresAt: resolveAgentDurationExpiresAt(duration),
    })
  }

  return (
    <Card className="mx-auto w-full max-w-md min-w-0 gap-6 rounded-3xl px-2 py-10 sm:px-6">
      <CardHeader className="flex flex-col items-center gap-6 text-center">
        <span
          className={cn(
            'flex size-16 items-center justify-center rounded-2xl',
            clientKind === 'claude'
              ? 'bg-[#D97757] [&_circle]:fill-[#faf9f5] [&_g]:stroke-[#faf9f5]'
              : 'border bg-background',
          )}
        >
          <AgentBrandTile clientKind={clientKind} className="size-10 [&_svg]:size-10" />
        </span>
        <CardTitle className="min-w-0 text-2xl leading-8 font-semibold tracking-tight break-words">
          {completed ? 'Tersimpan' : `Izinkan ${view.clientName}?`}
        </CardTitle>
      </CardHeader>
      <CardContent className="min-w-0">
        {completed ? (
          <p role="status" className="text-center text-sm text-muted-foreground">
            Kembali ke {view.clientName}…
          </p>
        ) : (
          <form onSubmit={approve} noValidate aria-busy={saving} className="flex flex-col gap-6">
            <dl className="divide-y rounded-xl border">
              <DetailRow label="Website">{view.workspaceName}</DetailRow>
              <DetailRow label="HP">{coversNewPhones ? 'Semua, juga yang baru nanti' : 'Semua yang ada sekarang'}</DetailRow>
              <DetailRow label="Berlaku">
                <Select
                  value={duration}
                  onValueChange={(next) => {
                    if (isAgentSessionDurationValue(next)) setDuration(next)
                  }}
                  disabled={saving}
                >
                  <SelectTrigger
                    id={`${id}-duration`}
                    aria-label="Berlaku selama"
                    className="h-7 w-full border-0 bg-transparent px-0 font-medium shadow-none dark:bg-transparent"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {AGENT_SESSION_DURATIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </DetailRow>
            </dl>

            <CardDescription className="flex flex-col gap-2 px-2 text-center text-sm leading-5 text-balance">
              <span className="font-medium text-foreground">{warning}</span>
              <span>{detail}</span>
              <span>
                Lanjutkan hanya kalau Anda sendiri yang memulainya. Bisa dicabut kapan saja di Account → Agent AI.
              </span>
            </CardDescription>

            <div className="flex flex-col gap-2">
              {error && <FieldError className="text-center">{error}</FieldError>}
              <Button type="submit" size="lg" className="h-11 w-full" disabled={saving}>
                {saving ? 'Menyimpan…' : `Izinkan dan kembali ke ${view.clientName}`}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="lg"
                className="h-11 w-full text-muted-foreground"
                disabled={saving}
                onClick={() => void decide({ decision: 'denied' })}
              >
                Tolak
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  )
}
