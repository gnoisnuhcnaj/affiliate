'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  AlertCircle,
  Check,
  Download,
  Info,
  Monitor,
  MoreVertical,
  Plus,
  RefreshCw,
  Smartphone,
  Trash2,
  Unlink,
} from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/reui/alert'
import { Badge } from '@/components/reui/badge'
import { IconTile } from '@/components/reui/icon-tile'
import {
  Stepper,
  StepperContent,
  StepperIndicator,
  StepperItem,
  StepperNav,
  StepperPanel,
  StepperSeparator,
  StepperTitle,
  StepperTrigger,
} from '@/components/reui/stepper'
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
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentUser } from '@/hooks/use-current-user'
import { InternalInventorySetup } from './internal-inventory-setup'
import { NativeAgentAccess } from './native-agent-access'
import {
  MAX_ACCOUNTS_PER_DEVICE,
  type AccountIdentityDeviceView,
  type DeviceAccountSlotView,
  type DeviceHealthTelemetryView,
  type WorkspaceDeviceAccountSlotsResponse,
} from '@/lib/device-slot-types'

type Device = {
  id: string
  name: string
  state: string
  lastSeenAt: string | null
}

type Connection = {
  id: string
  name: string
  paired: boolean
  pairingExpiresAt: string | null
  lastSeenAt: string | null
  revokedAt: string | null
  devices: Device[]
}

type Pairing = {
  pairing: { origin: string; bridgeId: string; code: string }
  expiresAt: string
}

type ErrorKind = 'none' | 'unavailable' | 'forbidden' | 'other'

type ConnectionStatus = {
  label: 'Terhubung' | 'Menunggu pairing' | 'Offline' | 'Dicabut'
  variant: 'success-light' | 'warning-light' | 'outline' | 'destructive-light'
}

const endpoint = '/api/internal-inventory/connections'
const slotsEndpoint = '/api/internal-inventory/device-slots'

const recent = (value: string | null, now: number) =>
  !!value && now - Date.parse(value) >= 0 && now - Date.parse(value) < 30_000

const timestamp = (value: string | null) =>
  value
    ? `${new Date(value).toLocaleString('id-ID', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Jakarta',
      })} WIB`
    : 'Belum ada'

function getConnectionStatus(connection: Connection, now: number): ConnectionStatus {
  if (connection.revokedAt) {
    return { label: 'Dicabut', variant: 'destructive-light' }
  }
  if (connection.paired) {
    return recent(connection.lastSeenAt, now)
      ? { label: 'Terhubung', variant: 'success-light' }
      : { label: 'Offline', variant: 'outline' }
  }
  if (connection.pairingExpiresAt && Date.parse(connection.pairingExpiresAt) > now) {
    return { label: 'Menunggu pairing', variant: 'warning-light' }
  }
  return { label: 'Offline', variant: 'outline' }
}

/** Browser management for the server-configured internal workspace and its paired PC/Android devices. */
export function InternalInventoryConnections() {
  const { user } = useCurrentUser()
  const [connections, setConnections] = useState<Connection[]>([])
  const [slotsByDevice, setSlotsByDevice] = useState<Record<string, DeviceAccountSlotView[]>>({})
  const [deviceHealthByDevice, setDeviceHealthByDevice] = useState<
    Record<string, DeviceHealthTelemetryView>
  >({})
  const [identities, setIdentities] = useState<AccountIdentityDeviceView[]>([])
  const [maxSlotsPerDevice, setMaxSlotsPerDevice] = useState(MAX_ACCOUNTS_PER_DEVICE)
  const [installerVersion, setInstallerVersion] = useState<string | null>(null)
  const [now, setNow] = useState(0)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [step, setStep] = useState(1)
  const [pairing, setPairing] = useState<Pairing | null>(null)
  const [name, setName] = useState('')
  const [attempted, setAttempted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [errorKind, setErrorKind] = useState<ErrorKind>('none')
  const [loadError, setLoadError] = useState('')
  const [dialogError, setDialogError] = useState('')
  const [revokeError, setRevokeError] = useState('')
  const [revoking, setRevoking] = useState<Connection | null>(null)
  const [assignTarget, setAssignTarget] = useState<{ device: Device; slotNumber: 1 | 2 } | null>(null)
  const [selectedIdentity, setSelectedIdentity] = useState('')
  const [assignAttempted, setAssignAttempted] = useState(false)
  const [assignError, setAssignError] = useState('')
  const [unassignTarget, setUnassignTarget] = useState<{
    deviceName: string
    slot: DeviceAccountSlotView
  } | null>(null)
  const [unassignError, setUnassignError] = useState('')

  const load = useCallback(async () => {
    try {
      const [response, slotsResponse] = await Promise.all([
        fetch(endpoint, { cache: 'no-store' }),
        fetch(slotsEndpoint, { cache: 'no-store' }).catch(() => null),
      ])
      if (!response.ok) {
        setConnections([])
        setSlotsByDevice({})
        setDeviceHealthByDevice({})
        setIdentities([])
        setPairing(null)
        setRevoking(null)
        setAssignTarget(null)
        setUnassignTarget(null)
        setDialogOpen(false)
        if (response.status === 503) {
          setErrorKind('unavailable')
          setLoadError('Koneksi perangkat belum tersedia untuk workspace ini.')
        } else if (response.status === 403) {
          setErrorKind('forbidden')
          setLoadError('Status koneksi belum dapat dimuat. Anda tidak memiliki izin Kelola koneksi perangkat.')
        } else {
          setErrorKind('other')
          setLoadError('Status koneksi belum dapat dimuat. Periksa sesi dan coba lagi.')
        }
        return
      }
      const data = (await response.json()) as { connections: Connection[]; installerVersion?: string }
      if (!Array.isArray(data.connections)) throw new Error()
      if (slotsResponse?.ok) {
        const slotData = (await slotsResponse.json().catch(() => null)) as
          | Partial<WorkspaceDeviceAccountSlotsResponse>
          | null
        if (
          slotData &&
          Array.isArray(slotData.identities) &&
          slotData.slotsByDevice &&
          typeof slotData.slotsByDevice === 'object'
        ) {
          setSlotsByDevice(slotData.slotsByDevice)
          setDeviceHealthByDevice(
            slotData.deviceHealthByDevice && typeof slotData.deviceHealthByDevice === 'object'
              ? slotData.deviceHealthByDevice
              : {},
          )
          setIdentities(slotData.identities)
          if (typeof slotData.maxSlotsPerDevice === 'number') {
            setMaxSlotsPerDevice(slotData.maxSlotsPerDevice)
          }
        } else {
          setSlotsByDevice({})
          setDeviceHealthByDevice({})
          setIdentities([])
        }
      } else {
        setSlotsByDevice({})
        setDeviceHealthByDevice({})
        setIdentities([])
      }
      setInstallerVersion(data.installerVersion ?? null)
      setConnections(data.connections)
      setNow(Date.now())
      setErrorKind('none')
      setLoadError('')
    } catch {
      setConnections([])
      setSlotsByDevice({})
      setDeviceHealthByDevice({})
      setIdentities([])
      setPairing(null)
      setRevoking(null)
      setAssignTarget(null)
      setUnassignTarget(null)
      setErrorKind('other')
      setLoadError('Status koneksi belum dapat dimuat. Periksa sesi dan coba lagi.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const refresh = () => {
      setNow(Date.now())
      void load()
    }
    const initial = setTimeout(refresh, 0)
    const timer = setInterval(refresh, 15_000)
    return () => {
      clearTimeout(initial)
      clearInterval(timer)
    }
  }, [load])

  const openPairDialog = () => {
    setStep(1)
    setPairing(null)
    setName('')
    setAttempted(false)
    setDialogError('')
    setDialogOpen(true)
  }

  const create = async () => {
    setAttempted(true)
    if (!name.trim() || name.trim().length > 100) return
    setBusy(true)
    setDialogError('')
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'create', name: name.trim() }),
      })
      if (!response.ok) throw new Error()
      setPairing((await response.json()) as Pairing)
      setName('')
      setAttempted(false)
      await load()
    } catch {
      setDialogError('Pairing belum dapat dibuat. Muat ulang status sebelum mencoba lagi.')
    } finally {
      setBusy(false)
    }
  }

  const revoke = async () => {
    if (!revoking) return
    setBusy(true)
    setRevokeError('')
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'revoke', bridgeId: revoking.id }),
      })
      if (!response.ok) throw new Error()
      if (pairing?.pairing.bridgeId === revoking.id) setPairing(null)
      setRevoking(null)
      await load()
    } catch {
      setRevokeError('Pencabutan belum terkonfirmasi. Muat ulang status sebelum mencoba kembali.')
    } finally {
      setBusy(false)
    }
  }

  const openAssignDialog = (device: Device, slotNumber: 1 | 2) => {
    setAssignTarget({ device, slotNumber })
    setSelectedIdentity('')
    setAssignAttempted(false)
    setAssignError('')
  }

  const assignSlot = async () => {
    if (!assignTarget) return
    setAssignAttempted(true)
    setAssignError('')
    if (!selectedIdentity) return
    setBusy(true)
    try {
      const response = await fetch(slotsEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'assign',
          deviceId: assignTarget.device.id,
          identityUsername: selectedIdentity,
          slotNumber: assignTarget.slotNumber,
        }),
      })
      const result = (await response.json().catch(() => null)) as { error?: string } | null
      if (!response.ok) {
        setAssignError(result?.error ?? 'Gagal memasang akun ke HP.')
        return
      }
      toast.success(
        `Akun @${selectedIdentity} dipasang ke ${assignTarget.device.name} (Slot ${assignTarget.slotNumber}/${maxSlotsPerDevice}).`,
      )
      setAssignTarget(null)
      setSelectedIdentity('')
      setAssignAttempted(false)
      await load()
    } catch {
      setAssignError('Gagal memasang akun ke HP. Muat ulang status sebelum mencoba kembali.')
    } finally {
      setBusy(false)
    }
  }

  const unassignSlot = async () => {
    if (!unassignTarget) return
    setBusy(true)
    setUnassignError('')
    try {
      const response = await fetch(slotsEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'unassign',
          identityUsername: unassignTarget.slot.identityUsername,
        }),
      })
      const result = (await response.json().catch(() => null)) as { error?: string } | null
      if (!response.ok) {
        setUnassignError(result?.error ?? 'Gagal melepas akun dari HP.')
        return
      }
      toast.success(`Akun @${unassignTarget.slot.identityUsername} dilepas dari ${unassignTarget.deviceName}.`)
      setUnassignTarget(null)
      await load()
    } catch {
      setUnassignError('Gagal melepas akun dari HP. Coba lagi.')
    } finally {
      setBusy(false)
    }
  }

  const download = () => {
    if (!pairing || Date.parse(pairing.expiresAt) <= Date.now()) {
      setDialogError('Kode pairing kedaluwarsa. Buat koneksi baru.')
      return
    }
    const objectUrl = URL.createObjectURL(
      new Blob([JSON.stringify(pairing.pairing)], { type: 'application/json' }),
    )
    const link = document.createElement('a')
    link.href = objectUrl
    link.download = 'internal-inventory-pairing.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
  }

  if (!loading && errorKind === 'unavailable') {
    return (
      <div className="flex min-w-0 flex-col gap-4">
        <Alert variant="info">
          <Info aria-hidden="true" />
          <AlertDescription>{loadError}</AlertDescription>
        </Alert>
        {user?.accountLevel === 'founder' && <InternalInventorySetup onActivated={load} />}
      </div>
    )
  }

  if (!loading && loadError) {
    return (
      <div className="flex min-w-0 flex-col gap-4">
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertDescription>{loadError}</AlertDescription>
          <AlertAction>
            <Button type="button" variant="outline" size="xs" disabled={busy} onClick={() => void load()}>
              Muat ulang
            </Button>
          </AlertAction>
        </Alert>
      </div>
    )
  }

  const invalidName = attempted && (!name.trim() || name.trim().length > 100)
  const unassignedIdentities = identities.filter((item) => !item.deviceId)
  const assignInvalid = assignAttempted && !selectedIdentity

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Card className="min-w-0">
        <CardHeader>
          <CardTitle className="min-w-0">Perangkat Windows &amp; Android</CardTitle>
          <CardDescription className="min-w-0">
            Sambungkan PC Windows dan HP Android untuk dipakai agent.
          </CardDescription>
          {!loading && (
            <CardAction>
              <div className="flex shrink-0 items-center gap-1.5">
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  disabled={busy}
                  aria-label="Muat ulang koneksi"
                  onClick={() => void load()}
                >
                  <RefreshCw aria-hidden="true" />
                </Button>
                <Button type="button" size="sm" disabled={busy} onClick={openPairDialog}>
                  + Hubungkan PC
                </Button>
              </div>
            </CardAction>
          )}
        </CardHeader>

        <CardContent className="flex min-w-0 flex-col gap-3">
          {loading ? (
            <div className="flex flex-col gap-2" aria-busy="true">
              <Skeleton className="h-16 w-full rounded-lg" />
              <Skeleton className="h-16 w-full rounded-lg" />
            </div>
          ) : connections.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">
              Belum ada komputer yang dipasangkan.
            </p>
          ) : (
            <div className="flex min-w-0 flex-col gap-3">
              {connections.map(connection => {
                const status = getConnectionStatus(connection, now)
                const openRevoke = () => {
                  setRevokeError('')
                  setRevoking(connection)
                }
                return (
                  <div
                    key={connection.id}
                    className="flex min-w-0 flex-col gap-2.5 rounded-lg border bg-card p-3"
                  >
                    <div className="flex min-w-0 items-center justify-between gap-3">
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <IconTile
                          aria-hidden="true"
                          size="sm"
                          variant={status.variant === 'success-light' ? 'soft' : 'outline'}
                          className={
                            status.variant === 'success-light'
                              ? 'text-success'
                              : 'text-muted-foreground'
                          }
                        >
                          <Monitor />
                        </IconTile>
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <span className="truncate font-medium text-foreground">
                              {connection.name}
                            </span>
                            <Badge variant={status.variant} size="sm">
                              {status.label}
                            </Badge>
                          </div>
                          <p className="truncate text-xs text-muted-foreground">
                            {connection.lastSeenAt
                              ? `Terakhir aktif ${timestamp(connection.lastSeenAt)}`
                              : 'Belum terhubung'}
                          </p>
                        </div>
                      </div>

                      {!connection.revokedAt && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              disabled={busy}
                              className="shrink-0"
                              aria-label={`Aksi koneksi ${connection.name}`}
                            >
                              <MoreVertical aria-hidden="true" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem
                              variant="destructive"
                              onClick={openRevoke}
                              onSelect={openRevoke}
                            >
                              <Trash2 aria-hidden="true" />
                              Cabut koneksi
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </div>

                    {connection.devices.length > 0 && (
                      <div className="flex min-w-0 flex-col gap-2 border-t border-border/60 pt-2.5">
                        {connection.devices.map(device => {
                          const ready =
                            !connection.revokedAt &&
                            recent(device.lastSeenAt, now) &&
                            device.state === 'device'
                          const deviceSlots = slotsByDevice[device.id] ?? []
                          const health = deviceHealthByDevice[device.id]
                          const hasHealth =
                            health &&
                            (health.batteryPercent !== null ||
                              health.freeStorageMb !== null ||
                              health.screenLocked !== null)
                          const usedCount = deviceSlots.length
                          const isFull = usedCount >= maxSlotsPerDevice
                          return (
                            <div
                              key={device.id}
                              className="flex min-w-0 flex-col gap-2 rounded-md bg-muted/40 px-2.5 py-2"
                            >
                              <div className="flex min-w-0 items-center justify-between gap-2">
                                <div className="flex min-w-0 items-center gap-2">
                                  <Smartphone
                                    className="size-3.5 shrink-0 text-muted-foreground"
                                    aria-hidden="true"
                                  />
                                  <span className="truncate text-sm font-medium text-foreground">
                                    {device.name}
                                  </span>
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5">
                                  <Badge
                                    variant={isFull ? 'secondary' : 'outline'}
                                    size="sm"
                                    className="tabular-nums"
                                  >
                                    {isFull
                                      ? `Penuh (${usedCount}/${maxSlotsPerDevice})`
                                      : `${usedCount}/${maxSlotsPerDevice} akun`}
                                  </Badge>
                                  <Badge
                                    variant={ready ? 'success-light' : 'outline'}
                                    size="sm"
                                    className="shrink-0"
                                  >
                                    {ready ? 'Siap' : 'Offline'}
                                  </Badge>
                                </div>
                              </div>
                              {hasHealth && (
                                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                  {health.batteryPercent !== null && (
                                    <Badge
                                      variant={
                                        health.batteryPercent < 15
                                          ? 'destructive-light'
                                          : health.batteryPercent < 25
                                            ? 'warning-light'
                                            : 'outline'
                                      }
                                      size="xs"
                                      className="tabular-nums"
                                    >
                                      Baterai {health.batteryPercent}%
                                    </Badge>
                                  )}
                                  {health.freeStorageMb !== null && (
                                    <Badge
                                      variant={health.freeStorageMb < 500 ? 'warning-light' : 'outline'}
                                      size="xs"
                                      className="tabular-nums"
                                    >
                                      Storage{' '}
                                      {health.freeStorageMb >= 1024
                                        ? `${(health.freeStorageMb / 1024).toFixed(1)} GB`
                                        : `${health.freeStorageMb} MB`}
                                    </Badge>
                                  )}
                                  {health.screenLocked !== null && (
                                    <Badge
                                      variant={health.screenLocked ? 'warning-light' : 'success-light'}
                                      size="xs"
                                    >
                                      {health.screenLocked ? 'Layar Terkunci' : 'Layar Siap'}
                                    </Badge>
                                  )}
                                </div>
                              )}

                              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                                {([1, 2] as const).map((slotNum) => {
                                  const occupant = deviceSlots.find((s) => s.slotNumber === slotNum)
                                  if (occupant) {
                                    return (
                                      <div
                                        key={slotNum}
                                        className="flex min-w-0 items-center justify-between gap-2 rounded border border-border/70 bg-background px-2 py-1.5"
                                      >
                                        <div className="flex min-w-0 flex-col gap-0.5">
                                          <div className="flex min-w-0 items-center gap-1.5">
                                            <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
                                              Slot {slotNum}
                                            </span>
                                            <span className="truncate text-xs font-medium text-foreground">
                                              @{occupant.identityUsername}
                                            </span>
                                          </div>
                                          {occupant.platforms.length > 0 && (
                                            <div className="flex flex-wrap gap-1">
                                              {occupant.platforms.map((platform) => (
                                                <Badge key={platform} variant="outline" size="xs">
                                                  {platform}
                                                </Badge>
                                              ))}
                                            </div>
                                          )}
                                        </div>
                                        {!connection.revokedAt && (
                                          <Button
                                            type="button"
                                            size="xs"
                                            variant="ghost"
                                            disabled={busy}
                                            aria-label={`Lepas @${occupant.identityUsername} dari ${device.name}`}
                                            onClick={() => {
                                              setUnassignError('')
                                              setUnassignTarget({
                                                deviceName: device.name,
                                                slot: occupant,
                                              })
                                            }}
                                          >
                                            <Unlink aria-hidden="true" />
                                            Lepas
                                          </Button>
                                        )}
                                      </div>
                                    )
                                  }

                                  return (
                                    <div
                                      key={slotNum}
                                      className="flex min-w-0 items-center justify-between gap-2 rounded border border-dashed border-border/70 bg-background/60 px-2 py-1.5"
                                    >
                                      <span className="text-xs text-muted-foreground tabular-nums">
                                        Slot {slotNum} · Kosong
                                      </span>
                                      {!connection.revokedAt && !isFull && (
                                        <Button
                                          type="button"
                                          size="xs"
                                          variant="outline"
                                          disabled={busy}
                                          aria-label={`Pasang Akun ke ${device.name} Slot ${slotNum}`}
                                          onClick={() => openAssignDialog(device, slotNum)}
                                        >
                                          <Plus aria-hidden="true" />
                                          Pasang Akun
                                        </Button>
                                      )}
                                    </div>
                                  )
                                })}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {!loading && !loadError && <NativeAgentAccess embedded />}

      <Dialog open={dialogOpen} onOpenChange={open => { if (!busy) setDialogOpen(open) }}>
        <DialogContent className="min-w-0 sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Hubungkan PC Windows</DialogTitle>
            <DialogDescription>
              Pasang connector di komputer Windows, lalu buat berkas pairing sekali pakai.
            </DialogDescription>
          </DialogHeader>

          <Stepper
            value={step}
            onValueChange={setStep}
            orientation="horizontal"
            indicators={{ completed: <Check className="size-3.5" aria-hidden="true" /> }}
            className="flex min-w-0 flex-col gap-4"
          >
            <StepperNav className="gap-2">
              <StepperItem step={1} completed={step > 1} className="min-w-0 flex-1">
                <StepperTrigger type="button" className="gap-2">
                  <StepperIndicator>1</StepperIndicator>
                  <StepperTitle className="truncate">Pasang Connector</StepperTitle>
                </StepperTrigger>
                <StepperSeparator className="mx-2" />
              </StepperItem>
              <StepperItem step={2} completed={!!pairing} className="min-w-0">
                <StepperTrigger type="button" className="gap-2">
                  <StepperIndicator>2</StepperIndicator>
                  <StepperTitle className="truncate">Buat Pairing</StepperTitle>
                </StepperTrigger>
              </StepperItem>
            </StepperNav>

            <StepperPanel className="min-w-0">
              <StepperContent value={1} className="flex min-w-0 flex-col gap-4">
                <p className="text-sm text-muted-foreground">
                  {installerVersion
                    ? `Windows 64-bit · versi ${installerVersion}. Unduh dan instal sekali di komputer yang akan disambungkan.`
                    : 'Installer Windows belum tersedia. Jika connector sudah terpasang, lanjutkan ke langkah pairing.'}
                </p>
                {installerVersion && (
                  <Button
                    variant="outline"
                    asChild
                    className="h-auto min-h-9 w-full whitespace-normal text-center"
                  >
                    <a href={`${endpoint}?download=windows`}>
                      <Download aria-hidden="true" />
                      Unduh Affiliate Phone Connector untuk Windows (.exe)
                    </a>
                  </Button>
                )}
                <div className="flex justify-end">
                  <Button type="button" onClick={() => setStep(2)}>
                    Lanjut ke pairing
                  </Button>
                </div>
              </StepperContent>

              <StepperContent value={2} className="flex min-w-0 flex-col gap-4">
                <form
                  noValidate
                  onSubmit={event => {
                    event.preventDefault()
                    void create()
                  }}
                >
                  <FieldGroup className="gap-4">
                    <Field data-invalid={invalidName || undefined}>
                      <FieldLabel htmlFor="inventory-connection-name">Nama komputer</FieldLabel>
                      <Input
                        id="inventory-connection-name"
                        value={name}
                        onChange={event => setName(event.target.value)}
                        aria-invalid={invalidName || undefined}
                        disabled={busy}
                        placeholder="Contoh: PC Studio 1"
                      />
                      {invalidName && (
                        <FieldError>Isi nama komputer, maksimal 100 karakter.</FieldError>
                      )}
                    </Field>

                    {dialogError && <FieldError>{dialogError}</FieldError>}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => setStep(1)}
                      >
                        Kembali
                      </Button>
                      <Button type="submit" disabled={busy}>
                        {busy ? 'Membuat…' : 'Buat pairing Windows'}
                      </Button>
                    </div>
                  </FieldGroup>
                </form>

                {pairing && (
                  <Alert variant="success" className="min-w-0">
                    <Check aria-hidden="true" />
                    <AlertTitle>Berkas pairing siap diunduh</AlertTitle>
                    <AlertDescription className="flex min-w-0 flex-col gap-2">
                      <span>
                        Berlaku sampai {timestamp(pairing.expiresAt)}. Buka Affiliate Phone Connector
                        di Windows lalu pilih berkas ini.
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={download}
                      >
                        <Download aria-hidden="true" />
                        Unduh pairing internal
                      </Button>
                    </AlertDescription>
                  </Alert>
                )}
              </StepperContent>
            </StepperPanel>
          </Stepper>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!assignTarget}
        onOpenChange={(open) => {
          if (!busy && !open) {
            setAssignTarget(null)
            setAssignError('')
          }
        }}
      >
        <DialogContent className="min-w-0 sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Pasang Akun ke {assignTarget?.device.name}</DialogTitle>
            <DialogDescription>
              Slot {assignTarget?.slotNumber}/{maxSlotsPerDevice} · Maksimal {maxSlotsPerDevice} identitas
              akun lintas platform per HP.
            </DialogDescription>
          </DialogHeader>
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault()
              void assignSlot()
            }}
            className="flex flex-col gap-4"
          >
            <Field data-invalid={assignInvalid || undefined}>
              <FieldLabel htmlFor="device-slot-identity">Akun Konten</FieldLabel>
              <Select
                value={selectedIdentity}
                onValueChange={(value) => {
                  setSelectedIdentity(value)
                  setAssignError('')
                }}
                disabled={busy}
              >
                <SelectTrigger
                  id="device-slot-identity"
                  className="w-full"
                  aria-invalid={assignInvalid || undefined}
                >
                  <SelectValue placeholder="Pilih akun yang belum terpasang" />
                </SelectTrigger>
                <SelectContent>
                  {unassignedIdentities.map((identity) => (
                    <SelectItem key={identity.identityUsername} value={identity.identityUsername}>
                      @{identity.identityUsername} ({identity.platforms.join(', ')})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {unassignedIdentities.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  Semua akun aktif sudah terpasang ke HP atau belum ada akun terdaftar.
                </p>
              )}
              {assignInvalid && <FieldError>Pilih akun yang akan dipasang.</FieldError>}
              {assignError && <FieldError>{assignError}</FieldError>}
            </Field>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setAssignTarget(null)}
              >
                Batal
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? 'Menyimpan…' : 'Simpan'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={!!unassignTarget}
        onOpenChange={(open) => {
          if (!busy && !open) {
            setUnassignTarget(null)
            setUnassignError('')
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Lepas akun dari HP?</AlertDialogTitle>
            <AlertDialogDescription>
              Akun @{unassignTarget?.slot.identityUsername} akan dilepas dari Slot{' '}
              {unassignTarget?.slot.slotNumber}/{maxSlotsPerDevice} di {unassignTarget?.deviceName}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {unassignError && <FieldError>{unassignError}</FieldError>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Batal</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              disabled={busy}
              onClick={() => void unassignSlot()}
            >
              {busy ? 'Melepas…' : 'Lepas akun'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={!!revoking}
        onOpenChange={open => {
          if (!busy && !open) {
            setRevoking(null)
            setRevokeError('')
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cabut koneksi Windows?</AlertDialogTitle>
            <AlertDialogDescription>
              Credential dan kode pairing {revoking?.name} tidak berlaku lagi dan perangkatnya tidak
              dapat diakses agent.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {revokeError && <FieldError>{revokeError}</FieldError>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Batal</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              disabled={busy}
              onClick={() => void revoke()}
            >
              {busy ? 'Mencabut…' : 'Cabut koneksi'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
