'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  AlertCircle,
  Check,
  Download,
  Info,
  Monitor,
  MoreVertical,
  RefreshCw,
  Smartphone,
  Trash2,
} from 'lucide-react'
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
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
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

  const load = useCallback(async () => {
    try {
      const response = await fetch(endpoint, { cache: 'no-store' })
      if (!response.ok) {
        setConnections([])
        setPairing(null)
        setRevoking(null)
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
      setInstallerVersion(data.installerVersion ?? null)
      setConnections(data.connections)
      setNow(Date.now())
      setErrorKind('none')
      setLoadError('')
    } catch {
      setConnections([])
      setPairing(null)
      setRevoking(null)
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
                      <div className="flex min-w-0 flex-col gap-1.5 border-t border-border/60 pt-2.5">
                        {connection.devices.map(device => {
                          const ready =
                            !connection.revokedAt &&
                            recent(device.lastSeenAt, now) &&
                            device.state === 'device'
                          return (
                            <div
                              key={device.id}
                              className="flex min-w-0 items-center justify-between gap-2 rounded-md bg-muted/40 px-2.5 py-1.5"
                            >
                              <div className="flex min-w-0 items-center gap-2">
                                <Smartphone
                                  className="size-3.5 shrink-0 text-muted-foreground"
                                  aria-hidden="true"
                                />
                                <span className="truncate text-sm text-foreground">{device.name}</span>
                              </div>
                              <Badge
                                variant={ready ? 'success-light' : 'outline'}
                                size="sm"
                                className="shrink-0"
                              >
                                {ready ? 'Siap' : 'Offline'}
                              </Badge>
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
