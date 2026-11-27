'use client'

import { useId, useState, type FormEvent } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldSet, FieldLegend } from '@/components/ui/field'

export type AgentConsentView = {
  clientName: string
  workspaceName: string
  scope: 'devices:read' | 'devices:control'
  devices: Array<{ id: string; name: string }>
  expiresAt: string
}

export type AgentConsentDecision =
  | { decision: 'approved'; deviceIds: string[] }
  | { decision: 'denied' }

export function AgentConsentPanel({
  view,
  onDecision,
}: {
  view: AgentConsentView
  onDecision: (decision: AgentConsentDecision) => Promise<void>
}) {
  const id = useId()
  const [selectedDeviceIds, setSelectedDeviceIds] = useState<string[]>([])
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [completed, setCompleted] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const control = view.scope === 'devices:control'
  const needsDevice = control ? selectedDeviceIds.length !== 1 : selectedDeviceIds.length === 0
  const expiresAt = new Date(view.expiresAt)
  const expiryLabel = Number.isNaN(expiresAt.getTime())
    ? view.expiresAt
    : `${new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Jakarta' }).format(expiresAt)} WIB`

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
    await decide({
      decision: 'approved',
      deviceIds: view.devices.filter(device => allowedDeviceIds.has(device.id) && selectedDeviceIds.includes(device.id)).map(device => device.id),
    })
  }

  const setDeviceSelected = (deviceId: string, checked: boolean) => {
    setSelectedDeviceIds(current => checked
      ? control ? [deviceId] : current.includes(deviceId) ? current : [...current, deviceId]
      : current.filter(selectedId => selectedId !== deviceId))
  }

  return <Card className="mx-auto w-full max-w-lg">
    <CardHeader>
      <CardTitle>Persetujuan akses perangkat</CardTitle>
      <CardDescription><span className="font-medium text-foreground">{view.clientName}</span> meminta akses di workspace <span className="font-medium text-foreground">{view.workspaceName}</span>.</CardDescription>
    </CardHeader>
    <CardContent>
      {completed ? <p role="status" className="text-sm text-muted-foreground">Keputusan berhasil dikirim.</p> : <form onSubmit={approve} noValidate aria-busy={saving}>
        <FieldGroup>
          <Field>
            <FieldLabel>Ruang lingkup</FieldLabel>
            <div><Badge variant="secondary">{view.scope}</Badge></div>
            <FieldDescription>{control ? 'Izinkan agent membuka TikTok satu kali pada satu perangkat pilihan dalam 5 menit. Tidak mengizinkan tindakan lain, screenshot, atau posting.' : 'Hanya dapat membaca informasi perangkat. Tidak mengizinkan kontrol HP, screenshot, atau posting.'}</FieldDescription>
          </Field>
          <FieldSet data-invalid={attempted && needsDevice}>
            <FieldLegend>{control ? 'Perangkat untuk membuka TikTok' : 'Perangkat yang boleh dibaca'}</FieldLegend>
            <FieldGroup>
              {view.devices.map((device, index) => {
                const checkboxId = `${id}-device-${index}`
                return <Field key={device.id} orientation="horizontal" data-invalid={attempted && needsDevice}>
                  <Checkbox
                    id={checkboxId}
                    checked={selectedDeviceIds.includes(device.id)}
                    onCheckedChange={checked => setDeviceSelected(device.id, checked === true)}
                    aria-invalid={attempted && needsDevice}
                    aria-describedby={attempted && needsDevice ? `${id}-devices-error` : undefined}
                    disabled={saving}
                  />
                  <FieldLabel htmlFor={checkboxId}>{device.name}</FieldLabel>
                </Field>
              })}
            </FieldGroup>
            {view.devices.length === 0 && <FieldDescription>Belum ada perangkat terdaftar di workspace ini.</FieldDescription>}
            {attempted && needsDevice && <FieldError id={`${id}-devices-error`}>Pilih minimal satu perangkat untuk memberikan akses.</FieldError>}
          </FieldSet>
          <Field>
            <FieldLabel>Permintaan berlaku sampai</FieldLabel>
            <p className="text-sm">{expiryLabel}</p>
          </Field>
          {error && <FieldError>{error}</FieldError>}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" disabled={saving} onClick={() => void decide({ decision: 'denied' })}>Tolak</Button>
            <Button type="submit" disabled={saving}>{saving ? 'Menyimpan…' : 'Izinkan perangkat terpilih'}</Button>
          </div>
        </FieldGroup>
      </form>}
    </CardContent>
  </Card>
}
