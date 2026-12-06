'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  Info,
  Monitor,
  MoreVertical,
  RefreshCw,
  Smartphone,
  Trash2,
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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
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
import {
  MAX_ACCOUNTS_PER_DEVICE,
  isDeviceSlotLive,
  resolveAccountDeviceHealth,
  type AssignablePlatformAccountView,
  type DeviceAccountSlotView,
  type DeviceCheckMetaView,
  type DeviceHealthTelemetryView,
  type DevicePlatformAccountSlotView,
  type DevicePlatformStateView,
  type MobileMcpPlatform,
  type WorkspaceDeviceAccountSlotsResponse,
} from '@/lib/device-slot-types'
import { logoInvertsOnDark, platformLogo } from '@/lib/platform-logo'
import { cn } from '@/lib/utils'
import {
  DEVICE_CARD_PLATFORMS,
  DEVICE_PLATFORM_LABELS,
  DeviceDetailSheet,
  formatPlatformAccountName,
  formatWibTimestamp,
  type DeviceDetailTarget,
} from './device-detail-sheet'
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

type OverallDeviceHealth = {
  bucket: 'safe' | 'attention'
  label: string
  variant: 'success-light' | 'warning-light' | 'destructive-light' | 'info-light' | 'outline'
}

const endpoint = '/api/internal-inventory/connections'
const slotsEndpoint = '/api/internal-inventory/device-slots'

const recent = (value: string | null, now: number) =>
  !!value && now - Date.parse(value) >= 0 && now - Date.parse(value) < 30_000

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

/**
 * Computes the outside-card overall health status for one physical HP.
 * Keeps the card immediately scannable (`Aman · Terhubung`, `Perlu Cek`, `Terputus`).
 */
function resolveDeviceCardStatus(input: {
  device: Device
  bridgeRevoked: boolean
  platformSlots: DevicePlatformAccountSlotView[]
  legacySlots: DeviceAccountSlotView[]
  now: number
}): OverallDeviceHealth {
  const { device, bridgeRevoked, platformSlots, legacySlots, now } = input
  if (bridgeRevoked) {
    return { bucket: 'attention', label: 'Dicabut', variant: 'destructive-light' }
  }
  if (device.state === 'unauthorized') {
    return { bucket: 'attention', label: 'Izin USB', variant: 'destructive-light' }
  }
  const live = isDeviceSlotLive(
    { deviceState: device.state, deviceLastSeenAt: device.lastSeenAt },
    now,
  )
  if (!live) {
    return { bucket: 'attention', label: 'Terputus', variant: 'warning-light' }
  }

  if (platformSlots.length > 0) {
    const hasSevere = platformSlots.some(
      (s) => s.sessionStatus === 'logged_out' || s.sessionStatus === 'app_missing',
    )
    if (hasSevere) {
      return { bucket: 'attention', label: 'Perlu Cek', variant: 'destructive-light' }
    }
    const hasWarning = platformSlots.some(
      (s) => s.sessionStatus === 'mismatch' || s.sessionStatus === 'error',
    )
    if (hasWarning) {
      return { bucket: 'attention', label: 'Perlu Cek', variant: 'warning-light' }
    }
    const hasVerified = platformSlots.some((s) => s.sessionStatus === 'verified')
    if (hasVerified) {
      return { bucket: 'safe', label: 'Aman · Terhubung', variant: 'success-light' }
    }
    return { bucket: 'attention', label: 'Belum Dicek', variant: 'info-light' }
  }

  if (legacySlots.length > 0) {
    return { bucket: 'attention', label: 'Belum Dicek', variant: 'info-light' }
  }

  return { bucket: 'attention', label: 'Belum Diatur', variant: 'outline' }
}

function getPlatformRowSummary(input: {
  platform: MobileMcpPlatform
  device: Device
  bridgeId: string
  bridgeName: string
  platformSlots: DevicePlatformAccountSlotView[]
  legacySlots: DeviceAccountSlotView[]
  state?: DevicePlatformStateView
  now: number
}): {
  primaryText: string
  extraCount: number
  isMuted: boolean
  miniLabel: string
  miniVariant: 'success-light' | 'warning-light' | 'destructive-light' | 'info-light' | 'outline'
} {
  const { platform, device, bridgeId, bridgeName, platformSlots, legacySlots, state, now } = input
  const forPlatform = platformSlots.filter((slot) => slot.platform === platform)
  if (forPlatform.length > 0) {
    const primary = forPlatform.find((s) => s.slotNumber === 1) ?? forPlatform[0]
    const health = resolveAccountDeviceHealth(
      {
        deviceId: device.id,
        deviceName: device.name,
        deviceState: device.state,
        deviceLastSeenAt: device.lastSeenAt,
        bridgeId,
        bridgeName,
        slotNumber: primary.slotNumber,
        sessionStatus: primary.sessionStatus,
        detectedHandle: primary.detectedHandle,
        statusMessage: primary.statusMessage,
        verifiedAt: primary.verifiedAt,
      },
      now,
    )
    return {
      primaryText: formatPlatformAccountName(primary.accountUsername, platform),
      extraCount: Math.max(0, forPlatform.length - 1),
      isMuted: false,
      miniLabel: health.shortLabel,
      miniVariant: health.variant,
    }
  }

  // Fallback for legacy cross-platform slots when platform-specific slots are not yet present.
  const legacyForPlatform = legacySlots.filter((s) => s.platforms.includes(platform))
  if (legacyForPlatform.length > 0) {
    const primary = legacyForPlatform[0]
    const live = isDeviceSlotLive(
      { deviceState: device.state, deviceLastSeenAt: device.lastSeenAt },
      now,
    )
    return {
      primaryText: `@${primary.identityUsername}`,
      extraCount: Math.max(0, legacyForPlatform.length - 1),
      isMuted: false,
      miniLabel: live ? 'Belum Dicek' : 'Terputus',
      miniVariant: live ? 'info-light' : 'warning-light',
    }
  }

  if (state?.loginState === 'app_missing' || state?.appInstalled === false) {
    return {
      primaryText: 'Belum dipasang',
      extraCount: 0,
      isMuted: true,
      miniLabel: 'App Kosong',
      miniVariant: 'outline',
    }
  }

  if (state?.loginState === 'logged_out') {
    return {
      primaryText: 'Belum login',
      extraCount: 0,
      isMuted: true,
      miniLabel: 'Logout',
      miniVariant: 'destructive-light',
    }
  }

  if (state?.loginState === 'logged_in' && state.activeHandle) {
    return {
      primaryText: state.activeHandle,
      extraCount: 0,
      isMuted: true,
      miniLabel: 'Terdeteksi',
      miniVariant: 'info-light',
    }
  }

  return {
    primaryText: 'Belum diatur',
    extraCount: 0,
    isMuted: true,
    miniLabel: 'Kosong',
    miniVariant: 'outline',
  }
}

/** Browser management for paired Android phones (Card-per-HP grid), per-platform account slots, and Windows PC bridges. */
export function InternalInventoryConnections() {
  const { user } = useCurrentUser()
  const [connections, setConnections] = useState<Connection[]>([])
  const [slotsByDevice, setSlotsByDevice] = useState<Record<string, DeviceAccountSlotView[]>>({})
  const [deviceHealthByDevice, setDeviceHealthByDevice] = useState<
    Record<string, DeviceHealthTelemetryView>
  >({})
  const [platformStatesByDevice, setPlatformStatesByDevice] = useState<
    Record<string, DevicePlatformStateView[]>
  >({})
  const [platformSlotsByDevice, setPlatformSlotsByDevice] = useState<
    Record<string, DevicePlatformAccountSlotView[]>
  >({})
  const [platformAccounts, setPlatformAccounts] = useState<AssignablePlatformAccountView[]>([])
  const [deviceCheckMetaByDevice, setDeviceCheckMetaByDevice] = useState<
    Record<string, DeviceCheckMetaView>
  >({})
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
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null)
  const [checkingTarget, setCheckingTarget] = useState<string | null>(null)
  const [bridgeSectionOpen, setBridgeSectionOpen] = useState<boolean | null>(null)

  const clearSlotState = () => {
    setSlotsByDevice({})
    setDeviceHealthByDevice({})
    setPlatformStatesByDevice({})
    setPlatformSlotsByDevice({})
    setPlatformAccounts([])
    setDeviceCheckMetaByDevice({})
  }

  const load = useCallback(async () => {
    try {
      const [response, slotsResponse] = await Promise.all([
        fetch(endpoint, { cache: 'no-store' }),
        fetch(slotsEndpoint, { cache: 'no-store' }).catch(() => null),
      ])
      if (!response.ok) {
        setConnections([])
        clearSlotState()
        setPairing(null)
        setRevoking(null)
        setSelectedDeviceId(null)
        setDialogOpen(false)
        if (response.status === 503) {
          setErrorKind('unavailable')
          setLoadError('Koneksi perangkat belum tersedia untuk workspace ini.')
        } else if (response.status === 403) {
          setErrorKind('forbidden')
          setLoadError(
            'Status koneksi belum dapat dimuat. Anda tidak memiliki izin Kelola koneksi perangkat.',
          )
        } else {
          setErrorKind('other')
          setLoadError('Status koneksi belum dapat dimuat. Periksa sesi dan coba lagi.')
        }
        return
      }
      const data = (await response.json()) as {
        connections: Connection[]
        installerVersion?: string
      }
      if (!Array.isArray(data.connections)) throw new Error()
      if (slotsResponse?.ok) {
        const slotData = (await slotsResponse.json().catch(() => null)) as
          | Partial<WorkspaceDeviceAccountSlotsResponse>
          | null
        if (slotData && typeof slotData === 'object') {
          setSlotsByDevice(
            slotData.slotsByDevice && typeof slotData.slotsByDevice === 'object'
              ? slotData.slotsByDevice
              : {},
          )
          setDeviceHealthByDevice(
            slotData.deviceHealthByDevice && typeof slotData.deviceHealthByDevice === 'object'
              ? slotData.deviceHealthByDevice
              : {},
          )
          setPlatformStatesByDevice(
            slotData.platformStatesByDevice && typeof slotData.platformStatesByDevice === 'object'
              ? slotData.platformStatesByDevice
              : {},
          )
          setPlatformSlotsByDevice(
            slotData.platformSlotsByDevice && typeof slotData.platformSlotsByDevice === 'object'
              ? slotData.platformSlotsByDevice
              : {},
          )
          setPlatformAccounts(Array.isArray(slotData.platformAccounts) ? slotData.platformAccounts : [])
          setDeviceCheckMetaByDevice(
            slotData.deviceCheckMetaByDevice &&
              typeof slotData.deviceCheckMetaByDevice === 'object'
              ? slotData.deviceCheckMetaByDevice
              : {},
          )
          if (typeof slotData.maxSlotsPerDevice === 'number') {
            setMaxSlotsPerDevice(slotData.maxSlotsPerDevice)
          }
        } else {
          clearSlotState()
        }
      } else {
        clearSlotState()
      }
      setInstallerVersion(data.installerVersion ?? null)
      setConnections(data.connections)
      setNow(Date.now())
      setErrorKind('none')
      setLoadError('')
    } catch {
      setConnections([])
      clearSlotState()
      setPairing(null)
      setRevoking(null)
      setSelectedDeviceId(null)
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

  const queueAccountCheck = async (deviceId?: string) => {
    const key = deviceId ?? 'all'
    setCheckingTarget(key)
    try {
      const response = await fetch(slotsEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'queue_device_check',
          ...(deviceId ? { deviceId } : {}),
        }),
      })
      const payload = (await response.json().catch(() => null)) as {
        error?: string
        queuedDeviceIds?: string[]
      } | null
      if (!response.ok) {
        toast.error(payload?.error ?? 'Gagal mengantrekan pengecekan akun HP.')
        return
      }
      const count = payload?.queuedDeviceIds?.length ?? (deviceId ? 1 : 0)
      toast.success(
        deviceId
          ? 'Pengecekan akun HP masuk antrean (~30 detik saat HP idle).'
          : count > 0
            ? `Pengecekan akun masuk antrean untuk ${count} HP.`
            : 'Tidak ada HP aktif untuk dicek.',
      )
      await load()
    } catch {
      toast.error('Gagal mengantrekan pengecekan akun HP. Coba lagi.')
    } finally {
      setCheckingTarget(null)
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
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={busy}
              onClick={() => void load()}
            >
              Muat ulang
            </Button>
          </AlertAction>
        </Alert>
      </div>
    )
  }

  const allDevices: DeviceDetailTarget[] = []
  for (const connection of connections) {
    for (const device of connection.devices) {
      allDevices.push({
        device,
        bridgeId: connection.id,
        bridgeName: connection.name,
        bridgeRevoked: Boolean(connection.revokedAt),
      })
    }
  }

  const deviceCards = allDevices.map((entry) => {
    const platformSlots = platformSlotsByDevice[entry.device.id] ?? []
    const legacySlots = slotsByDevice[entry.device.id] ?? []
    const platformStates = platformStatesByDevice[entry.device.id] ?? []
    const checkMeta = deviceCheckMetaByDevice[entry.device.id]
    const overall = resolveDeviceCardStatus({
      device: entry.device,
      bridgeRevoked: entry.bridgeRevoked,
      platformSlots,
      legacySlots,
      now,
    })
    return {
      entry,
      platformSlots,
      legacySlots,
      platformStates,
      checkMeta,
      overall,
    }
  })

  const activeDeviceCards = deviceCards.filter((card) => !card.entry.bridgeRevoked)
  const safeCount = activeDeviceCards.filter((card) => card.overall.bucket === 'safe').length
  const attentionCount = activeDeviceCards.length - safeCount

  const selectedCard =
    selectedDeviceId !== null
      ? deviceCards.find((card) => card.entry.device.id === selectedDeviceId) ?? null
      : null

  const effectiveBridgeOpen =
    bridgeSectionOpen !== null ? bridgeSectionOpen : activeDeviceCards.length === 0

  const invalidName = attempted && (!name.trim() || name.trim().length > 100)

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Perangkat HP &amp; Akun Terhubung
            </h2>
            <p className="text-sm text-muted-foreground">
              Klik kartu HP untuk melihat status teknis, menautkan akun per platform, atau
              memverifikasi sesi login.
            </p>
          </div>
          {!loading && (
            <div className="flex flex-wrap items-center gap-2">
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
              {activeDeviceCards.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy || checkingTarget !== null}
                  onClick={() => void queueAccountCheck()}
                >
                  <RefreshCw
                    className={cn(checkingTarget === 'all' && 'animate-spin')}
                    aria-hidden="true"
                  />
                  {checkingTarget === 'all' ? 'Mengantrekan…' : 'Cek Semua HP'}
                </Button>
              )}
              <Button type="button" size="sm" disabled={busy} onClick={openPairDialog}>
                + Hubungkan PC
              </Button>
            </div>
          )}
        </div>

        {!loading && activeDeviceCards.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
            <Badge variant="secondary" size="sm" className="tabular-nums">
              Total {activeDeviceCards.length} HP
            </Badge>
            <Badge variant="success-light" size="sm" className="tabular-nums">
              {safeCount} Aman
            </Badge>
            <Badge
              variant={attentionCount > 0 ? 'warning-light' : 'outline'}
              size="sm"
              className="tabular-nums"
            >
              {attentionCount} Perlu Perhatian
            </Badge>
          </div>
        )}
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
          <Skeleton className="h-56 w-full rounded-xl" />
          <Skeleton className="h-56 w-full rounded-xl" />
          <Skeleton className="h-56 w-full rounded-xl" />
        </div>
      ) : activeDeviceCards.length === 0 ? (
        <Card className="min-w-0">
          <CardContent className="flex flex-col items-center justify-center gap-2 py-8 text-center">
            <IconTile aria-hidden="true" size="sm" variant="outline" className="text-muted-foreground">
              <Smartphone />
            </IconTile>
            <p className="text-sm font-medium text-foreground">
              {connections.length === 0
                ? 'Belum ada komputer yang dipasangkan.'
                : 'Belum ada HP Android yang terdeteksi.'}
            </p>
            <p className="max-w-md text-xs text-muted-foreground">
              {connections.length === 0
                ? 'Hubungkan PC Windows terlebih dahulu, lalu colokkan HP Android lewat kabel data USB.'
                : 'Colokkan HP Android dengan USB Debugging aktif ke PC yang sudah terhubung.'}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {activeDeviceCards.map(
            ({ entry, platformSlots, legacySlots, platformStates, checkMeta, overall }) => {
              const { device, bridgeId, bridgeName } = entry
              const stateByPlatform = new Map<MobileMcpPlatform, DevicePlatformStateView>(
                platformStates.map((s) => [s.platform, s]),
              )
              const queuedMs = checkMeta?.accountsCheckQueuedAt
                ? Date.parse(checkMeta.accountsCheckQueuedAt)
                : Number.NaN
              const checkedMs = checkMeta?.accountsCheckedAt
                ? Date.parse(checkMeta.accountsCheckedAt)
                : Number.NaN
              const isQueued =
                Number.isFinite(queuedMs) && (!Number.isFinite(checkedMs) || queuedMs > checkedMs)

              const openDetail = () => setSelectedDeviceId(device.id)

              return (
                <Card
                  key={device.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`Detail perangkat ${device.name}`}
                  onClick={openDetail}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      openDetail()
                    }
                  }}
                  className="group min-w-0 cursor-pointer gap-0 py-0 transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <CardHeader className="flex flex-row items-start justify-between gap-3 px-4 pt-4 pb-3">
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <IconTile
                        aria-hidden="true"
                        size="sm"
                        variant={overall.bucket === 'safe' ? 'soft' : 'outline'}
                        className={
                          overall.bucket === 'safe' ? 'text-success' : 'text-muted-foreground'
                        }
                      >
                        <Smartphone />
                      </IconTile>
                      <div className="flex min-w-0 flex-col">
                        <CardTitle className="truncate text-sm font-semibold text-foreground">
                          {device.name}
                        </CardTitle>
                        <CardDescription className="truncate text-xs">
                          via {bridgeName}
                        </CardDescription>
                      </div>
                    </div>
                    <Badge variant={overall.variant} size="sm" className="shrink-0">
                      {overall.label}
                    </Badge>
                  </CardHeader>

                  <CardContent className="flex flex-col gap-1.5 px-4 pb-3">
                    {DEVICE_CARD_PLATFORMS.map((platform) => {
                      const logo = platformLogo(platform)
                      const rowSummary = getPlatformRowSummary({
                        platform,
                        device,
                        bridgeId,
                        bridgeName,
                        platformSlots,
                        legacySlots,
                        state: stateByPlatform.get(platform),
                        now,
                      })
                      return (
                        <div
                          key={platform}
                          className="flex min-w-0 items-center justify-between gap-2 rounded-md bg-muted/35 px-2.5 py-1.5"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2">
                            {logo && (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img
                                src={logo}
                                alt=""
                                width={16}
                                height={16}
                                className={cn(
                                  'size-4 shrink-0 object-contain',
                                  logoInvertsOnDark(platform) && 'dark:invert',
                                )}
                              />
                            )}
                            <span className="w-16 shrink-0 text-xs text-muted-foreground">
                              {DEVICE_PLATFORM_LABELS[platform]}
                            </span>
                            <span
                              className={cn(
                                'truncate text-xs',
                                rowSummary.isMuted
                                  ? 'text-muted-foreground'
                                  : 'font-medium text-foreground',
                              )}
                            >
                              {rowSummary.primaryText}
                            </span>
                            {rowSummary.extraCount > 0 && (
                              <Badge variant="secondary" size="xs" className="shrink-0 tabular-nums">
                                +{rowSummary.extraCount}
                              </Badge>
                            )}
                          </div>
                          <Badge variant={rowSummary.miniVariant} size="xs" className="shrink-0">
                            {rowSummary.miniLabel}
                          </Badge>
                        </div>
                      )
                    })}
                  </CardContent>

                  <div className="flex items-center justify-between gap-2 border-t border-border/60 px-4 py-2.5 text-xs text-muted-foreground">
                    <span className="truncate tabular-nums">
                      {isQueued
                        ? 'Menunggu cek akun…'
                        : checkMeta?.accountsCheckedAt
                          ? `Dicek ${formatWibTimestamp(checkMeta.accountsCheckedAt)}`
                          : 'Belum pernah dicek'}
                    </span>
                    <span className="flex shrink-0 items-center gap-0.5 font-medium text-foreground/80 group-hover:text-primary">
                      Lihat detail
                      <ChevronRight
                        className="size-3.5 transition-transform group-hover:translate-x-0.5"
                        aria-hidden="true"
                      />
                    </span>
                  </div>
                </Card>
              )
            },
          )}
        </div>
      )}

      {!loading && !loadError && (
        <Collapsible open={effectiveBridgeOpen} onOpenChange={setBridgeSectionOpen}>
          <Card className="min-w-0 gap-0 py-0">
            <CollapsibleTrigger asChild>
              <button
                type="button"
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/30"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <Monitor className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="text-sm font-medium text-foreground">
                    Koneksi PC Bridge &amp; Akses Agent
                  </span>
                  <Badge variant="outline" size="xs" className="tabular-nums">
                    {connections.length} PC
                  </Badge>
                </div>
                <ChevronDown
                  className={cn(
                    'size-4 shrink-0 text-muted-foreground transition-transform',
                    effectiveBridgeOpen && 'rotate-180',
                  )}
                  aria-hidden="true"
                />
              </button>
            </CollapsibleTrigger>

            <CollapsibleContent>
              <div className="flex flex-col gap-4 border-t border-border/60 p-4">
                {connections.length === 0 ? (
                  <p className="py-2 text-center text-sm text-muted-foreground">
                    Belum ada PC Windows yang terpasang. Klik &ldquo;+ Hubungkan PC&rdquo; di atas.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {connections.map((connection) => {
                      const status = getConnectionStatus(connection, now)
                      const openRevoke = () => {
                        setRevokeError('')
                        setRevoking(connection)
                      }
                      return (
                        <div
                          key={connection.id}
                          className="flex min-w-0 items-center justify-between gap-3 rounded-lg border bg-muted/20 p-3"
                        >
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
                                <span className="truncate text-sm font-medium text-foreground">
                                  {connection.name}
                                </span>
                                <Badge variant={status.variant} size="sm">
                                  {status.label}
                                </Badge>
                                <Badge variant="outline" size="xs" className="tabular-nums">
                                  {connection.devices.length} HP
                                </Badge>
                              </div>
                              <p className="truncate text-xs text-muted-foreground">
                                {connection.lastSeenAt
                                  ? `Terakhir aktif ${formatWibTimestamp(connection.lastSeenAt)}`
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
                      )
                    })}
                  </div>
                )}

                <NativeAgentAccess embedded />
              </div>
            </CollapsibleContent>
          </Card>
        </Collapsible>
      )}

      <DeviceDetailSheet
        open={selectedCard !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setSelectedDeviceId(null)
        }}
        target={selectedCard?.entry ?? null}
        now={now}
        health={selectedCard ? deviceHealthByDevice[selectedCard.entry.device.id] : undefined}
        checkMeta={selectedCard?.checkMeta}
        platformStates={selectedCard?.platformStates ?? []}
        platformSlots={selectedCard?.platformSlots ?? []}
        platformAccounts={platformAccounts}
        maxSlotsPerDevice={maxSlotsPerDevice}
        checking={
          selectedCard !== null && checkingTarget === selectedCard.entry.device.id
        }
        onQueueCheck={(deviceId) => queueAccountCheck(deviceId)}
        onRefresh={load}
      />

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!busy) setDialogOpen(open)
        }}
      >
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
                  onSubmit={(event) => {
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
                        onChange={(event) => setName(event.target.value)}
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
                        Berlaku sampai {formatWibTimestamp(pairing.expiresAt)}. Buka Affiliate Phone
                        Connector di Windows lalu pilih berkas ini.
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
        onOpenChange={(open) => {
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
