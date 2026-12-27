'use client'

import { useId, useState, type FormEvent } from 'react'
import { Check, Smartphone, X } from 'lucide-react'
import { IconTile } from '@/components/reui/icon-tile'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field'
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
  | { decision: 'approved'; deviceIds: string[]; expiresAt?: string }

const WEBSITE_FACT = {
  allowed: true,
  text: 'Membaca konten, produk, akun, dan hasil unggahan di website, serta mencatat angka performanya',
}
const CONTROL_FACTS = [
  { allowed: true, text: 'Melihat layar HP yang Anda pilih' },
  { allowed: true, text: 'Membuka aplikasi, mengetik, dan menekan tombol apa pun, termasuk tombol posting' },
  WEBSITE_FACT,
  { allowed: false, text: 'Memakai HP yang tidak Anda pilih' },
]
const READ_FACTS = [
  { allowed: true, text: 'Melihat apakah HP tersambung' },
  { allowed: false, text: 'Melihat layar atau menggerakkan HP' },
]

export function AgentConsentPanel({
  view,
  onDecision,
  controlKind = 'launch',
}: {
  controlKind?: 'launch' | 'native'
  view: AgentConsentView
  onDecision: (decision: AgentConsentDecision) => Promise<void>
}) {
  // Retained on the public prop contract so callers can distinguish launch vs native control flows.
  void controlKind

  const id = useId()
  // With one phone there is nothing to choose; access still starts only at "Izinkan".
  const [selectedDeviceIds, setSelectedDeviceIds] = useState<string[]>(() =>
    view.devices.length === 1 ? [view.devices[0].id] : [],
  )
  const [duration, setDuration] = useState<AgentSessionDurationValue>(DEFAULT_AGENT_SESSION_DURATION)
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [completed, setCompleted] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const control = view.scope === 'devices:control'
  const facts = control
    ? CONTROL_FACTS.filter((fact) => fact !== WEBSITE_FACT || view.websiteData)
    : READ_FACTS
  const needsDevice = selectedDeviceIds.length === 0
  const allSelected = view.devices.length > 0 && selectedDeviceIds.length === view.devices.length
  const expiresAt = new Date(view.expiresAt)
  const expiryLabel = Number.isNaN(expiresAt.getTime())
    ? view.expiresAt
    : `${new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' }).format(expiresAt)} WIB`

  const decide = async (decision: AgentConsentDecision) => {
    if (saving || completed) return
    setSaving(true)
    setError(null)
    try {
      await onDecision(decision)
      setCompleted(true)
    } catch {
      setError('Keputusan belum tersimpan. Coba lagi atau batalkan permintaan.')
    } finally {
      setSaving(false)
    }
  }

  const approve = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setAttempted(true)
    if (saving || completed || needsDevice) return
    const allowedDeviceIds = new Set(view.devices.map(device => device.id))
    const deviceIds = view.devices
      .filter(device => allowedDeviceIds.has(device.id) && selectedDeviceIds.includes(device.id))
      .map(device => device.id)
    await decide({
      decision: 'approved',
      deviceIds,
      expiresAt: resolveAgentDurationExpiresAt(duration),
    })
  }

  const setDeviceSelected = (deviceId: string, checked: boolean) => {
    setSelectedDeviceIds(current => checked
      ? current.includes(deviceId) ? current : [...current, deviceId]
      : current.filter(selectedId => selectedId !== deviceId))
  }

  const toggleAllDevices = () => {
    setSelectedDeviceIds(allSelected ? [] : view.devices.map(device => device.id))
  }

  return (
    <Card className="mx-auto w-full min-w-0 max-w-md">
      <CardHeader className="gap-2">
        <CardTitle className="min-w-0 break-words">
          {control ? `Izinkan ${view.clientName} memakai HP Anda?` : `Izinkan ${view.clientName} melihat status HP Anda?`}
        </CardTitle>
        <CardDescription className="min-w-0 break-words">
          Izinkan hanya kalau Anda sendiri yang baru saja menghubungkannya. Workspace: {view.workspaceName}.
        </CardDescription>
      </CardHeader>
      <CardContent className="min-w-0">
        {completed ? (
          <p role="status" className="text-sm text-muted-foreground">Tersimpan. Kembali ke {view.clientName}…</p>
        ) : (
          <form onSubmit={approve} noValidate aria-busy={saving}>
            <FieldGroup className="gap-4">
              <ul className="flex flex-col gap-2 text-sm leading-5">
                {facts.map((fact) => (
                  <li key={fact.text} className="flex items-start gap-2">
                    {fact.allowed ? (
                      <Check className="mt-0.5 size-4 shrink-0 text-success" aria-label="Bisa" />
                    ) : (
                      <X className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label="Tidak bisa" />
                    )}
                    {fact.text}
                  </li>
                ))}
              </ul>

              <FieldSet data-invalid={(attempted && needsDevice) || undefined} className="gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <FieldLegend variant="label" className="mb-0">
                    {control ? 'HP yang boleh dipakai' : 'HP yang boleh dilihat'}
                  </FieldLegend>
                  {view.devices.length > 1 && (
                    <button
                      type="button"
                      onClick={toggleAllDevices}
                      disabled={saving}
                      className="text-xs font-medium text-primary hover:underline disabled:opacity-50"
                    >
                      {allSelected ? 'Hapus semua' : 'Pilih semua'}
                    </button>
                  )}
                </div>
                <div className="flex min-w-0 flex-col gap-2">
                  {view.devices.map((device, index) => {
                    const checkboxId = `${id}-device-${index}`
                    const isSelected = selectedDeviceIds.includes(device.id)
                    return (
                      <Field
                        key={device.id}
                        orientation="horizontal"
                        data-invalid={(attempted && needsDevice) || undefined}
                        className={cn(
                          'min-w-0 items-center gap-3 rounded-lg border px-3 py-2.5 transition-colors',
                          isSelected ? 'border-primary/40 bg-primary/5' : 'border-border bg-card',
                          attempted && needsDevice && 'border-destructive/50',
                        )}
                      >
                        <Checkbox
                          id={checkboxId}
                          checked={isSelected}
                          onCheckedChange={checked => setDeviceSelected(device.id, checked === true)}
                          aria-invalid={(attempted && needsDevice) || undefined}
                          aria-describedby={attempted && needsDevice ? `${id}-devices-error` : undefined}
                          disabled={saving}
                        />
                        <IconTile
                          aria-hidden="true"
                          size="sm"
                          variant={isSelected ? 'soft' : 'outline'}
                          className={isSelected ? 'text-primary' : 'text-muted-foreground'}
                        >
                          <Smartphone />
                        </IconTile>
                        <FieldLabel
                          htmlFor={checkboxId}
                          className="min-w-0 flex-1 cursor-pointer truncate font-medium"
                        >
                          {device.name}
                        </FieldLabel>
                      </Field>
                    )
                  })}
                </div>
                {view.devices.length === 0 && (
                  <FieldDescription>Belum ada HP yang tersambung. Siapkan HP dulu di Account → Devices, lalu ulangi.</FieldDescription>
                )}
                {attempted && needsDevice && (
                  <FieldError id={`${id}-devices-error`}>
                    Pilih minimal satu HP.
                  </FieldError>
                )}
              </FieldSet>

              <Field>
                <FieldLabel htmlFor={`${id}-duration`}>Berlaku selama</FieldLabel>
                <Select
                  value={duration}
                  onValueChange={next => {
                    if (isAgentSessionDurationValue(next)) {
                      setDuration(next)
                    }
                  }}
                  disabled={saving}
                >
                  <SelectTrigger id={`${id}-duration`} aria-label="Berlaku selama" className="w-full">
                    <SelectValue placeholder="Pilih lama izin" />
                  </SelectTrigger>
                  <SelectContent>
                    {AGENT_SESSION_DURATIONS.map(option => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldDescription>
                  Bisa dicabut kapan saja oleh pemilik website di Account → Agent AI.
                </FieldDescription>
              </Field>

              <p className="text-xs text-muted-foreground">Halaman ini berlaku sampai {expiryLabel}</p>

              {error && <FieldError>{error}</FieldError>}

              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  disabled={saving}
                  onClick={() => void decide({ decision: 'denied' })}
                >
                  Tolak
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving ? 'Menyimpan…' : 'Izinkan'}
                </Button>
              </div>
            </FieldGroup>
          </form>
        )}
      </CardContent>
    </Card>
  )
}
