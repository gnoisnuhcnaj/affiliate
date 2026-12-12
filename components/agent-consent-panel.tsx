'use client'

import { useId, useState, type FormEvent } from 'react'
import { Smartphone } from 'lucide-react'
import { Badge } from '@/components/reui/badge'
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
  expiresAt: string
}

export type AgentConsentDecision =
  | { decision: 'denied' }
  | { decision: 'approved'; deviceIds: string[]; expiresAt?: string }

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
  const [selectedDeviceIds, setSelectedDeviceIds] = useState<string[]>([])
  const [duration, setDuration] = useState<AgentSessionDurationValue>(DEFAULT_AGENT_SESSION_DURATION)
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [completed, setCompleted] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const control = view.scope === 'devices:control'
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
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <CardTitle className="min-w-0">Persetujuan akses perangkat</CardTitle>
          <Badge variant={control ? 'primary-light' : 'info-light'}>{view.scope}</Badge>
        </div>
        <CardDescription className="min-w-0 break-words">
          <span className="font-medium text-foreground">{view.clientName}</span> meminta akses di workspace{' '}
          <span className="font-medium text-foreground">{view.workspaceName}</span>.
        </CardDescription>
      </CardHeader>
      <CardContent className="min-w-0">
        {completed ? (
          <p role="status" className="text-sm text-muted-foreground">Keputusan berhasil dikirim.</p>
        ) : (
          <form onSubmit={approve} noValidate aria-busy={saving}>
            <FieldGroup className="gap-4">
              <FieldDescription>
                {control
                  ? 'Izinkan agent mengontrol HP pilihan (bisa pilih satu atau beberapa HP). Akses dapat dicabut kapan saja.'
                  : 'Hanya membaca status perangkat. Tidak dapat mengontrol HP.'}
              </FieldDescription>

              <FieldSet data-invalid={(attempted && needsDevice) || undefined} className="gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <FieldLegend variant="label" className="mb-0">
                    {control ? 'Pilih HP yang diizinkan' : 'Perangkat yang boleh dibaca'}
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
                  <FieldDescription>Belum ada perangkat terdaftar di workspace ini.</FieldDescription>
                )}
                {attempted && needsDevice && (
                  <FieldError id={`${id}-devices-error`}>
                    {control
                      ? 'Pilih minimal satu perangkat untuk memberikan akses kontrol.'
                      : 'Pilih minimal satu perangkat untuk memberikan akses.'}
                  </FieldError>
                )}
              </FieldSet>

              <Field>
                <FieldLabel htmlFor={`${id}-duration`}>Durasi sesi</FieldLabel>
                <Select
                  value={duration}
                  onValueChange={next => {
                    if (isAgentSessionDurationValue(next)) {
                      setDuration(next)
                    }
                  }}
                  disabled={saving}
                >
                  <SelectTrigger id={`${id}-duration`} aria-label="Durasi sesi" className="w-full">
                    <SelectValue placeholder="Pilih durasi sesi" />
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
                  {duration === 'never'
                    ? 'Sesi tetap aktif tanpa batas waktu sampai Anda mencabutnya di menu Akses Agent.'
                    : 'Token akses berputar otomatis tiap 15 menit; izin tetap dapat dicabut kapan saja.'}
                </FieldDescription>
              </Field>

              <p className="text-xs text-muted-foreground">Permintaan berlaku sampai {expiryLabel}</p>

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
                  {saving ? 'Menyimpan…' : 'Izinkan perangkat terpilih'}
                </Button>
              </div>
            </FieldGroup>
          </form>
        )}
      </CardContent>
    </Card>
  )
}
