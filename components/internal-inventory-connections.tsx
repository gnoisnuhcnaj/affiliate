'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  AlertCircle,
  ChevronRight,
  Copy,
  Download,
  Info,
  RefreshCw,
  Smartphone,
} from 'lucide-react'
import { toast } from 'sonner'
import { NewActionButton } from '@/components/new-action-button'
import { Alert, AlertAction, AlertDescription } from '@/components/reui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import type { PlatformCalibrationOverrides } from '@/connector/protocol/mobile-calibration'
import type { MobileFlowKind } from '@/connector/protocol/mobile-flow'
import { useCurrentUser } from '@/hooks/use-current-user'
import {
  getBrokenDeviceSlotIssue,
  isDeviceSlotLive,
  type AssignablePlatformAccountView,
  type DeviceAccountSlotView,
  type DeviceCheckMetaView,
  type DeviceHealthTelemetryView,
  type DevicePlatformAccountSlotView,
  type DevicePlatformStateView,
  type MobileMcpPlatform,
  type WorkspaceDeviceAccountSlotsResponse,
} from '@/lib/device-slot-types'
import { needsCalibration, type LastPhoneJob } from '@/lib/phone-job-status'
import { isPhonePluggedIn, phoneNeedsSetup } from '@/lib/phone-setup'
import { cn } from '@/lib/utils'
import {
  ComputerOsTile,
  ConnectedSyncText,
  PhoneBrandTile,
  PlatformLogoMark,
  copyWithToast,
  formatRelativeSyncedLabel,
  getPhoneBrand,
  showSyncedPhaseNow,
} from './accounts-shared-ui'
import {
  ComputerDetailSheet,
  DEVICE_CARD_PLATFORMS,
  DEVICE_PLATFORM_LABELS,
  DeviceDetailSheet,
  doesPlatformNeedCalibration,
  formatPlatformAccountName,
  formatWibTimestamp,
  type DeviceDetailTarget,
} from './device-detail-sheet'
import { DEVICE_FLOWS_ENDPOINT } from './device-flow-panel'
import { InternalInventorySetup } from './internal-inventory-setup'
import { INSTALLER_URL, PhoneSetupGuide } from './phone-setup-guide'

type BrokenFlow = { deviceId: string; platform: MobileMcpPlatform; kind: MobileFlowKind }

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
  connectorBundleSha256?: string | null
  connectorReportedAt?: string | null
  connectorUpToDate?: boolean | null
  devices: Device[]
}

type Pairing = {
  pairing: { origin: string; bridgeId: string; code: string }
  expiresAt: string
}

type ErrorKind = 'none' | 'unavailable' | 'forbidden' | 'other'

export interface ClientInventoryPrefs {
  computerAliases: Record<string, string>
  deviceAliases: Record<string, string>
  hiddenDeviceIds: string[]
  connectorOptions: Record<string, { agentControlEnabled: boolean; autoAdbHeal: boolean }>
}

const EMPTY_PREFS: ClientInventoryPrefs = {
  computerAliases: {},
  deviceAliases: {},
  hiddenDeviceIds: [],
  connectorOptions: {},
}

const endpoint = '/api/internal-inventory/connections'
const slotsEndpoint = '/api/internal-inventory/device-slots'
const prefsEndpoint = '/api/internal-inventory/preferences'
const calibrationEndpoint = '/api/internal-inventory/mobile-calibration'

const recent = (value: string | null, now: number) =>
  !!value && now - Date.parse(value) >= -5_000 && now - Date.parse(value) < 45_000

export interface InternalInventoryConnectionsProps {
  initialSelectedDeviceId?: string | null
  onClearInitialDevice?: () => void
  onDeviceAliasesChange?: (aliases: Record<string, string>) => void
}

/**
 * Tab `Devices` — Wadah Grup workstation containers per Windows Computer with nested Mobile Phone cards,
 * right-side Sheet panels for both Computer and Mobile Phone, and 1-step Computer pairing dialog.
 */
export function InternalInventoryConnections({
  initialSelectedDeviceId,
  onClearInitialDevice,
  onDeviceAliasesChange,
}: InternalInventoryConnectionsProps = {}) {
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
  const [calibrationPlatforms, setCalibrationPlatforms] = useState<
    Partial<Record<MobileMcpPlatform, PlatformCalibrationOverrides>>
  >({})
  const [prefs, setPrefs] = useState<ClientInventoryPrefs>(EMPTY_PREFS)
  const [installerVersion, setInstallerVersion] = useState<string | null>(null)
  const [latestBundleSha256, setLatestBundleSha256] = useState<string | null>(null)
  const [now, setNow] = useState(0)

  const [dialogOpen, setDialogOpen] = useState(false)
  const [pairing, setPairing] = useState<Pairing | null>(null)
  const [name, setName] = useState('')
  const [attempted, setAttempted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [errorKind, setErrorKind] = useState<ErrorKind>('none')
  const [loadError, setLoadError] = useState('')
  const [dialogError, setDialogError] = useState('')
  const [revokeError, setRevokeError] = useState('')

  const [brokenFlows, setBrokenFlows] = useState<BrokenFlow[]>([])
  const [provenUploads, setProvenUploads] = useState<Omit<BrokenFlow, 'kind'>[]>([])
  const [lastJobs, setLastJobs] = useState<LastPhoneJob[]>([])
  /** Open setup guide; a phone when it is about one that was just plugged in. */
  const [setupTarget, setSetupTarget] = useState<{ phoneId?: string } | null>(null)
  const [selectedComputerId, setSelectedComputerId] = useState<string | null>(null)
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null)
  const [checkingTarget, setCheckingTarget] = useState<string | null>(null)

  const clearSlotState = () => {
    setSlotsByDevice({})
    setDeviceHealthByDevice({})
    setPlatformStatesByDevice({})
    setPlatformSlotsByDevice({})
    setPlatformAccounts([])
    setDeviceCheckMetaByDevice({})
  }

  /** Platforms on this phone where a button is no longer where the steps expect it. */
  const mismatchedPlatformsOf = (deviceId: string) =>
    [...brokenFlows, ...lastJobs.filter(needsCalibration)]
      .filter((item) => item.deviceId === deviceId)
      .map((item) => item.platform)

  /** Platforms where this phone passed a try or really published, so "Calibrated" is a fact. */
  const provenPlatformsOf = (deviceId: string) =>
    [
      ...provenUploads,
      ...lastJobs.filter((job) => job.jobKind === 'content_upload' && job.outcome === 'published'),
    ]
      .filter((item) => item.deviceId === deviceId)
      .map((item) => item.platform)

  const load = useCallback(async () => {
    try {
      const [response, slotsResponse, prefsResponse, calResponse, flowsResponse] = await Promise.all([
        fetch(endpoint, { cache: 'no-store' }),
        fetch(slotsEndpoint, { cache: 'no-store' }).catch(() => null),
        fetch(prefsEndpoint, { cache: 'no-store' }).catch(() => null),
        fetch(calibrationEndpoint, { cache: 'no-store' }).catch(() => null),
        fetch(DEVICE_FLOWS_ENDPOINT, { cache: 'no-store' }).catch(() => null),
      ])

      if (!response.ok) {
        setConnections([])
        clearSlotState()
        setPairing(null)
        setSelectedComputerId(null)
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
        latestBundleSha256?: string | null
      }
      if (!Array.isArray(data.connections)) throw new Error()
      setLatestBundleSha256(typeof data.latestBundleSha256 === 'string' ? data.latestBundleSha256 : null)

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
          setPlatformAccounts(
            Array.isArray(slotData.platformAccounts) ? slotData.platformAccounts : [],
          )
          setDeviceCheckMetaByDevice(
            slotData.deviceCheckMetaByDevice &&
              typeof slotData.deviceCheckMetaByDevice === 'object'
              ? slotData.deviceCheckMetaByDevice
              : {},
          )
        } else {
          clearSlotState()
        }
      } else {
        clearSlotState()
      }

      if (prefsResponse?.ok) {
        const prefJson = (await prefsResponse.json().catch(() => null)) as {
          prefs?: Partial<ClientInventoryPrefs>
        } | null
        if (prefJson?.prefs && typeof prefJson.prefs === 'object') {
          const nextPrefs: ClientInventoryPrefs = {
            computerAliases: prefJson.prefs.computerAliases ?? {},
            deviceAliases: prefJson.prefs.deviceAliases ?? {},
            hiddenDeviceIds: Array.isArray(prefJson.prefs.hiddenDeviceIds)
              ? prefJson.prefs.hiddenDeviceIds
              : [],
            connectorOptions: prefJson.prefs.connectorOptions ?? {},
          }
          setPrefs(nextPrefs)
          onDeviceAliasesChange?.(nextPrefs.deviceAliases)
        }
      }

      if (calResponse?.ok) {
        const calJson = (await calResponse.json().catch(() => null)) as {
          platforms?: Partial<Record<MobileMcpPlatform, PlatformCalibrationOverrides>>
        } | null
        if (calJson?.platforms && typeof calJson.platforms === 'object') {
          setCalibrationPlatforms(calJson.platforms)
        }
      }

      if (flowsResponse?.ok) {
        const flowJson = (await flowsResponse.json().catch(() => null)) as {
          broken?: BrokenFlow[]
          proven?: Omit<BrokenFlow, 'kind'>[]
          lastJobs?: LastPhoneJob[]
        } | null
        if (Array.isArray(flowJson?.broken)) setBrokenFlows(flowJson.broken)
        if (Array.isArray(flowJson?.proven)) setProvenUploads(flowJson.proven)
        if (Array.isArray(flowJson?.lastJobs)) setLastJobs(flowJson.lastJobs)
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
      setSelectedComputerId(null)
      setSelectedDeviceId(null)
      setErrorKind('other')
      setLoadError('Status koneksi belum dapat dimuat. Periksa sesi dan coba lagi.')
    } finally {
      setLoading(false)
    }
  }, [onDeviceAliasesChange])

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

  useEffect(() => {
    if (!initialSelectedDeviceId || loading) return
    const timer = setTimeout(() => {
      setSelectedComputerId(null)
      setSelectedDeviceId(initialSelectedDeviceId)
      onClearInitialDevice?.()
    }, 0)
    return () => clearTimeout(timer)
  }, [initialSelectedDeviceId, loading, onClearInitialDevice])

  const persistPrefMutation = async (body: Record<string, unknown>) => {
    try {
      const res = await fetch(prefsEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!res.ok) return
      const json = (await res.json().catch(() => null)) as {
        prefs?: ClientInventoryPrefs
      } | null
      if (json?.prefs) {
        setPrefs(json.prefs)
        onDeviceAliasesChange?.(json.prefs.deviceAliases)
      }
    } catch {
      // Keep optimistic state if preferences endpoint is not mocked in unit tests.
    }
  }

  const renameComputer = (bridgeId: string, nextName: string) => {
    setPrefs((prev) => ({
      ...prev,
      computerAliases: { ...prev.computerAliases, [bridgeId]: nextName },
    }))
    toast.success(`Nama Computer diubah menjadi "${nextName}".`)
    void persistPrefMutation({ action: 'rename_computer', bridgeId, name: nextName })
  }

  const renameDevice = (deviceId: string, nextName: string) => {
    setPrefs((prev) => {
      const nextAliases = { ...prev.deviceAliases, [deviceId]: nextName }
      onDeviceAliasesChange?.(nextAliases)
      return { ...prev, deviceAliases: nextAliases }
    })
    toast.success(`Nama Mobile Phone diubah menjadi "${nextName}".`)
    void persistPrefMutation({ action: 'rename_device', deviceId, name: nextName })
  }

  const hideDevice = (deviceId: string) => {
    setPrefs((prev) => ({
      ...prev,
      hiddenDeviceIds: [...new Set([...prev.hiddenDeviceIds, deviceId])],
    }))
    toast.success('Mobile Phone diputuskan dari daftar aktif.')
    void persistPrefMutation({ action: 'hide_device', deviceId, hidden: true })
  }

  const showDevice = (deviceId: string) => {
    setPrefs((prev) => ({
      ...prev,
      hiddenDeviceIds: prev.hiddenDeviceIds.filter((id) => id !== deviceId),
    }))
    void persistPrefMutation({ action: 'hide_device', deviceId, hidden: false })
  }

  const toggleConnectorOption = (
    bridgeId: string,
    patch: { agentControlEnabled?: boolean; autoAdbHeal?: boolean },
  ) => {
    setPrefs((prev) => {
      const existing = prev.connectorOptions[bridgeId] ?? {
        agentControlEnabled: true,
        autoAdbHeal: true,
      }
      return {
        ...prev,
        connectorOptions: {
          ...prev.connectorOptions,
          [bridgeId]: {
            agentControlEnabled: patch.agentControlEnabled ?? existing.agentControlEnabled,
            autoAdbHeal: patch.autoAdbHeal ?? existing.autoAdbHeal,
          },
        },
      }
    })
    toast.success('Pengaturan Connector diperbarui.')
    void persistPrefMutation({
      action: 'set_connector_option',
      bridgeId,
      ...patch,
    })
  }

  const openPairDialog = () => {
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
      const created = (await response.json()) as Pairing
      setPairing(created)
      setName('')
      setAttempted(false)
      if (created.pairing?.code && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(created.pairing.code).catch(() => {})
      }
      await load()
    } catch {
      setDialogError('Pairing belum dapat dibuat. Muat ulang status sebelum mencoba lagi.')
    } finally {
      setBusy(false)
    }
  }

  const revokeComputer = async (bridgeId: string): Promise<boolean> => {
    setBusy(true)
    setRevokeError('')
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'revoke', bridgeId }),
      })
      if (!response.ok) throw new Error()
      if (pairing?.pairing.bridgeId === bridgeId) setPairing(null)
      toast.success('Koneksi Computer dicabut.')
      await load()
      return true
    } catch {
      setRevokeError('Pencabutan belum terkonfirmasi. Muat ulang status sebelum mencoba kembali.')
      return false
    } finally {
      setBusy(false)
    }
  }

  const queueAccountCheck = async (deviceId?: string) => {
    const key = deviceId ?? 'all'
    setCheckingTarget(key)
    try {
      const activeConnectionsList = connections.filter((c) => !c.revokedAt)
      const hasAnyDevice = activeConnectionsList.some((c) => c.devices.length > 0)
      if (!deviceId && !hasAnyDevice) {
        await load()
        showSyncedPhaseNow()
        return
      }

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
        toast.error(payload?.error ?? 'Gagal mengantrekan pengecekan perangkat.')
        await load()
        return
      }
      const count = payload?.queuedDeviceIds?.length ?? (deviceId ? 1 : 0)
      toast.success(
        deviceId
          ? 'Pengecekan sesi akun Mobile Phone masuk antrean.'
          : count > 0
            ? `Pengecekan koneksi masuk antrean untuk ${count} Mobile Phone.`
            : 'Status Computer & Mobile Phone diperbarui.',
      )
      await load()
      showSyncedPhaseNow()
    } catch {
      toast.error('Gagal memeriksa koneksi perangkat. Coba lagi.')
    } finally {
      setCheckingTarget(null)
    }
  }

  const downloadPairingFile = () => {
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

  const hiddenSet = new Set(prefs.hiddenDeviceIds)
  const activeConnections = connections.filter((c) => !c.revokedAt)

  /** Plugged in, but nobody saw it work yet. Without its check data there is nothing to conclude. */
  const unfinishedPhones = activeConnections
    .flatMap((c) => c.devices)
    .filter((device) => !hiddenSet.has(device.id))
    .filter((device) => {
      const phone = { ...device, platformStates: platformStatesByDevice[device.id] ?? [] }
      const known = device.state === 'unauthorized' || deviceCheckMetaByDevice[device.id] !== undefined
      // Accounts are only assigned to a phone that worked before; a failed check is not a new phone.
      const inUse = device.state !== 'unauthorized' && (platformSlotsByDevice[device.id]?.length ?? 0) > 0
      return known && !inUse && isPhonePluggedIn(phone, now) && phoneNeedsSetup(phone)
    })

  /** Disconnected here before, yet plugged in again: say so, or the phone seems to be missing. */
  const returnedPhones = activeConnections
    .flatMap((c) => c.devices)
    .filter((device) => hiddenSet.has(device.id) && isPhonePluggedIn({ ...device, platformStates: [] }, now))

  const allTargets: DeviceDetailTarget[] = []
  for (const conn of activeConnections) {
    const bridgeDisplayName = prefs.computerAliases[conn.id]?.trim() || conn.name
    for (const dev of conn.devices) {
      if (hiddenSet.has(dev.id)) continue
      allTargets.push({
        device: dev,
        displayName: prefs.deviceAliases[dev.id]?.trim() || dev.name,
        bridgeId: conn.id,
        bridgeName: bridgeDisplayName,
        bridgeRevoked: Boolean(conn.revokedAt),
      })
    }
  }

  const selectedDeviceTarget =
    selectedDeviceId !== null
      ? allTargets.find((t) => t.device.id === selectedDeviceId) ?? null
      : null

  const selectedConnection =
    selectedComputerId !== null
      ? activeConnections.find((c) => c.id === selectedComputerId) ?? null
      : null

  const selectedComputerDetail = selectedConnection
    ? {
        id: selectedConnection.id,
        rawName: selectedConnection.name,
        displayName: prefs.computerAliases[selectedConnection.id]?.trim() || selectedConnection.name,
        online: selectedConnection.paired && recent(selectedConnection.lastSeenAt, now),
        lastSeenAt: selectedConnection.lastSeenAt,
        agentControlEnabled:
          prefs.connectorOptions[selectedConnection.id]?.agentControlEnabled ?? true,
        autoAdbHeal: prefs.connectorOptions[selectedConnection.id]?.autoAdbHeal ?? true,
        connectorBundleSha256: selectedConnection.connectorBundleSha256 ?? null,
        connectorUpToDate: selectedConnection.connectorUpToDate ?? null,
        latestBundleSha256,
      }
    : null

  const selectedComputerDevices = selectedConnection
    ? selectedConnection.devices
        .filter((d) => !hiddenSet.has(d.id))
        .map((d) => ({
          id: d.id,
          rawName: d.name,
          displayName: prefs.deviceAliases[d.id]?.trim() || d.name,
          online: isDeviceSlotLive({ deviceState: d.state, deviceLastSeenAt: d.lastSeenAt }, now),
          lastSyncedIso: deviceCheckMetaByDevice[d.id]?.accountsCheckedAt ?? d.lastSeenAt,
        }))
    : []

  const invalidName = attempted && (!name.trim() || name.trim().length > 100)

  return (
    <div className="flex min-w-0 flex-col gap-6">
      {/* Top right action row (NO "Tampilkan HP offline" checkbox!) */}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy || checkingTarget !== null}
          onClick={() => void queueAccountCheck()}
        >
          <RefreshCw
            className={cn(checkingTarget === 'all' && 'animate-spin')}
            aria-hidden="true"
          />
          {checkingTarget === 'all' ? 'Memeriksa…' : 'Periksa Koneksi'}
        </Button>

        <NewActionButton size="sm" disabled={busy} onClick={() => setSetupTarget({})}>
          + Tambah PC / HP
        </NewActionButton>
      </div>

      {loading ? (
        <div className="flex flex-col gap-6" aria-busy="true">
          <Skeleton className="h-64 w-full rounded-2xl" />
          <Skeleton className="h-64 w-full rounded-2xl" />
        </div>
      ) : activeConnections.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed bg-card/50 py-10 text-center">
          <Smartphone className="size-5 text-muted-foreground" aria-hidden="true" />
          <p className="text-sm leading-5 font-medium text-foreground">
            Belum ada Computer yang terhubung.
          </p>
          <p className="max-w-md text-xs leading-4 text-muted-foreground">
            Pasang aplikasinya di PC Windows, lalu colok HP. Anda dipandu satu per satu sampai HP siap.
          </p>
          <Button size="sm" className="mt-2" onClick={() => setSetupTarget({})}>
            Mulai siapkan
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {unfinishedPhones.map(({ id, name, state }) => (
            <Alert key={id} variant="info">
              <Smartphone aria-hidden="true" />
              <AlertDescription className="flex flex-wrap items-center gap-3">
                <span className="min-w-0 flex-1">
                  {state === 'unauthorized'
                    ? 'HP baru tercolok, tinggal diizinkan.'
                    : `${prefs.deviceAliases[id]?.trim() || name} belum selesai disiapkan.`}
                </span>
                <Button size="sm" onClick={() => setSetupTarget({ phoneId: id })}>
                  Lanjutkan
                </Button>
              </AlertDescription>
            </Alert>
          ))}
          {returnedPhones.map(({ id, name }) => (
            <Alert key={id} variant="info">
              <Smartphone aria-hidden="true" />
              <AlertDescription className="flex flex-wrap items-center gap-3">
                <span className="min-w-0 flex-1">
                  {`${prefs.deviceAliases[id]?.trim() || name} tercolok lagi, tetapi pernah Anda putuskan.`}
                </span>
                <Button size="sm" onClick={() => showDevice(id)}>
                  Pakai lagi
                </Button>
              </AlertDescription>
            </Alert>
          ))}
          {activeConnections.map((connection) => {
            const computerDisplayName =
              prefs.computerAliases[connection.id]?.trim() || connection.name
            const computerOnline = connection.paired && recent(connection.lastSeenAt, now)

            const visibleDevices = connection.devices
              .filter((d) => !hiddenSet.has(d.id))
              .sort((a, b) => {
                const aLive = isDeviceSlotLive(
                  { deviceState: a.state, deviceLastSeenAt: a.lastSeenAt },
                  now,
                )
                const bLive = isDeviceSlotLive(
                  { deviceState: b.state, deviceLastSeenAt: b.lastSeenAt },
                  now,
                )
                return Number(bLive) - Number(aLive)
              })

            return (
              <section
                key={connection.id}
                className="overflow-hidden rounded-2xl border bg-muted/15"
              >
                {/* Parent Computer Header Strip */}
                <button
                  type="button"
                  aria-label={`Pengaturan Computer ${computerDisplayName}`}
                  onClick={() => {
                    setSelectedDeviceId(null)
                    setRevokeError('')
                    setSelectedComputerId(connection.id)
                  }}
                  className="group flex w-full flex-wrap items-center justify-between gap-3 border-b bg-card px-5 py-4 text-left transition-[background-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-muted/25 active:scale-[0.995]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <ComputerOsTile os="windows" online={computerOnline} size="sm" />
                    <div className="flex min-w-0 flex-col gap-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-base leading-5 font-semibold tracking-tight text-foreground">
                          {computerDisplayName}
                        </span>
                        <span
                          aria-hidden="true"
                          className="size-1 shrink-0 rounded-full bg-muted-foreground/40"
                        />
                        {computerOnline ? (
                          <ConnectedSyncText
                            syncLabel={formatRelativeSyncedLabel(connection.lastSeenAt, now)}
                            isSyncing={checkingTarget === 'all'}
                            align="start"
                          />
                        ) : (
                          <span className="text-xs leading-4 font-medium text-destructive">
                            Not connected
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs leading-4 text-muted-foreground">
                        <span className="truncate">Computer</span>
                        {connection.connectorBundleSha256 ? (
                          <span
                            className={cn(
                              'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] leading-4',
                              connection.connectorUpToDate === false
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
                            )}
                            title={
                              connection.connectorUpToDate === false && latestBundleSha256
                                ? `Versi PC: ${connection.connectorBundleSha256.slice(0, 10)} · Terbaru di server: ${latestBundleSha256.slice(0, 10)}`
                                : `Connector bundle: ${connection.connectorBundleSha256.slice(0, 10)}`
                            }
                          >
                            {connection.connectorUpToDate === false
                              ? 'Aplikasi diperbarui otomatis sebentar lagi'
                              : 'Aplikasi versi terbaru'}
                          </span>
                        ) : latestBundleSha256 && computerOnline ? (
                          <span className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-[11px] leading-4 text-muted-foreground">
                            Memeriksa versi aplikasi
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <span className="inline-flex shrink-0 items-center gap-1 text-xs leading-4 font-medium text-muted-foreground transition-colors duration-150 group-hover:text-foreground">
                    Pengaturan
                    <ChevronRight
                      className="size-4 transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] [@media(hover:hover)_and_(pointer:fine)]:group-hover:translate-x-1"
                      aria-hidden="true"
                    />
                  </span>
                </button>

                {/* Child Mobile Phones inside this Computer container */}
                <div className="p-4">
                  {visibleDevices.length === 0 ? (
                    <div className="flex items-center justify-center gap-2 rounded-xl border border-dashed bg-card/50 py-6 text-xs leading-4 text-muted-foreground">
                      <Smartphone className="size-4" aria-hidden="true" />
                      <span>Belum ada Mobile Phone terhubung di Computer ini.</span>
                    </div>
                  ) : (
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,496px),1fr))] gap-4">
                      {visibleDevices.map((device) => {
                        const deviceDisplayName =
                          prefs.deviceAliases[device.id]?.trim() || device.name
                        const isLive = isDeviceSlotLive(
                          { deviceState: device.state, deviceLastSeenAt: device.lastSeenAt },
                          now,
                        )
                        const platformSlots = platformSlotsByDevice[device.id] ?? []
                        const legacySlots = slotsByDevice[device.id] ?? []
                        const platformStates = platformStatesByDevice[device.id] ?? []
                        const checkMeta = deviceCheckMetaByDevice[device.id]
                        const syncLabel = formatRelativeSyncedLabel(
                          checkMeta?.accountsCheckedAt ?? device.lastSeenAt,
                          now,
                        )
                        const isSyncingDevice =
                          checkingTarget === 'all' || checkingTarget === device.id

                        return (
                          <MobilePhoneCard
                            key={device.id}
                            device={device}
                            displayName={deviceDisplayName}
                            online={isLive}
                            syncLabel={syncLabel}
                            isSyncing={isSyncingDevice}
                            platformSlots={platformSlots}
                            legacySlots={legacySlots}
                            platformStates={platformStates}
                            mismatchedPlatforms={mismatchedPlatformsOf(device.id)}
                            provenPlatforms={provenPlatformsOf(device.id)}
                            onSelect={() => {
                              setSelectedComputerId(null)
                              setSelectedDeviceId(device.id)
                            }}
                          />
                        )
                      })}
                    </div>
                  )}
                </div>
              </section>
            )
          })}
        </div>
      )}

      {/* Right-Side Computer Sheet */}
      <ComputerDetailSheet
        open={selectedComputerDetail !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setSelectedComputerId(null)
            setRevokeError('')
          }
        }}
        computer={selectedComputerDetail}
        devices={selectedComputerDevices}
        checkingAll={checkingTarget === 'all'}
        revokingBusy={busy}
        revokeError={revokeError}
        onQueueCheckAll={() => void queueAccountCheck()}
        onSelectDevice={(deviceId) => {
          setSelectedComputerId(null)
          setSelectedDeviceId(deviceId)
        }}
        onRenameComputer={renameComputer}
        onToggleConnectorOption={toggleConnectorOption}
        onRevokeComputer={revokeComputer}
      />

      {/* Right-Side Mobile Phone Sheet */}
      <DeviceDetailSheet
        open={selectedDeviceTarget !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setSelectedDeviceId(null)
        }}
        target={selectedDeviceTarget}
        now={now}
        health={selectedDeviceTarget ? deviceHealthByDevice[selectedDeviceTarget.device.id] : undefined}
        checkMeta={
          selectedDeviceTarget ? deviceCheckMetaByDevice[selectedDeviceTarget.device.id] : undefined
        }
        platformStates={
          selectedDeviceTarget ? (platformStatesByDevice[selectedDeviceTarget.device.id] ?? []) : []
        }
        platformSlots={
          selectedDeviceTarget ? (platformSlotsByDevice[selectedDeviceTarget.device.id] ?? []) : []
        }
        platformAccounts={platformAccounts}
        calibrationPlatforms={calibrationPlatforms}
        provenPlatforms={selectedDeviceTarget ? provenPlatformsOf(selectedDeviceTarget.device.id) : []}
        brokenFlows={brokenFlows.filter((flow) => flow.deviceId === selectedDeviceTarget?.device.id)}
        lastJobs={lastJobs.filter((job) => job.deviceId === selectedDeviceTarget?.device.id)}
        checking={
          selectedDeviceTarget !== null &&
          (checkingTarget === 'all' || checkingTarget === selectedDeviceTarget.device.id)
        }
        onQueueCheck={(deviceId) => queueAccountCheck(deviceId)}
        onRefresh={load}
        onRenameDevice={renameDevice}
        onHideDevice={hideDevice}
      />

      <Dialog
        open={setupTarget !== null}
        onOpenChange={(nextOpen) => {
          if (nextOpen) return
          setSetupTarget(null)
          void load()
        }}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Siapkan HP</DialogTitle>
            <DialogDescription>Ikuti satu per satu. Setiap langkah dicek sendiri dan lanjut otomatis.</DialogDescription>
          </DialogHeader>
          <PhoneSetupGuide
            phoneId={setupTarget?.phoneId}
            onFinish={() => {
              setSetupTarget(null)
              void load()
            }}
          />
          <div className="flex flex-wrap gap-x-5 border-t border-border/60 pt-3">
            {installerVersion && (
              <Button asChild variant="link" size="sm" className="w-fit px-0 text-muted-foreground">
                <a href={INSTALLER_URL}>Unduh aplikasi untuk PC lain</a>
              </Button>
            )}
            <Button
              type="button"
              variant="link"
              size="sm"
              className="w-fit px-0 text-muted-foreground"
              onClick={() => {
                setSetupTarget(null)
                openPairDialog()
              }}
            >
              Aplikasi versi lama? Pakai berkas pairing
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* For apps installed before they could open the browser themselves. */}
      <Dialog
        open={dialogOpen}
        onOpenChange={(nextOpen) => {
          if (!busy) {
            setDialogOpen(nextOpen)
            if (!nextOpen) {
              setAttempted(false)
              setDialogError('')
            }
          }
        }}
      >
        <DialogContent>
          <div className="flex flex-col gap-5">
            <DialogHeader>
              <DialogTitle>
                Hubungkan Computer
              </DialogTitle>
              <DialogDescription>
                Buat kode pairing untuk ditempel di aplikasi Windows Connector. Semua Mobile Phone
                yang dicolok lewat USB otomatis masuk ke kelompok Computer ini.
              </DialogDescription>
            </DialogHeader>

            <form
              noValidate
              onSubmit={(event) => {
                event.preventDefault()
                void create()
              }}
              className="flex flex-col gap-3"
            >
              <FieldGroup>
                <Field data-invalid={invalidName || undefined} className="gap-2">
                  <FieldLabel htmlFor="inventory-connection-name">Nama Computer</FieldLabel>
                  <Input
                    id="inventory-connection-name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    aria-invalid={invalidName || undefined}
                    disabled={busy}
                    placeholder="Contoh: Studio 1"
                  />
                  {invalidName && (
                    <FieldError>Isi nama Computer, maksimal 100 karakter.</FieldError>
                  )}
                </Field>
              </FieldGroup>

              {dialogError && <FieldError>{dialogError}</FieldError>}

              <Button type="submit" disabled={busy} className="h-12 w-full rounded-full text-base sm:text-[15px]">
                {busy ? 'Membuat…' : 'Buat & Salin Kode Pairing'}
              </Button>
            </form>

            {pairing && (
              <div className="flex flex-col gap-3 rounded-[1.625rem] border border-success/30 bg-success/5 p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-col gap-0">
                    <span className="text-xs leading-4 text-muted-foreground">
                      Berlaku sampai {formatWibTimestamp(pairing.expiresAt)}
                    </span>
                    <span className="truncate font-mono text-sm leading-5 font-semibold tracking-wider text-foreground">
                      {pairing.pairing.code}
                    </span>
                  </div>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => copyWithToast(pairing.pairing.code, 'Kode pairing')}
                  >
                    <Copy aria-hidden="true" />
                    Salin
                  </Button>
                </div>

                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={busy}
                  onClick={downloadPairingFile}
                  className="w-full"
                >
                  <Download aria-hidden="true" />
                  Unduh Berkas Pairing (.json)
                </Button>
              </div>
            )}

            <div className="flex flex-col gap-2 border-t border-border/60 pt-4">
              <span className="text-xs leading-4 text-muted-foreground">
                Belum memasang aplikasi penghubung di Windows?
              </span>
              {installerVersion ? (
                <Button variant="outline" asChild className="h-12 w-full justify-center gap-2 rounded-full">
                  <a href={`${endpoint}?download=windows`}>
                    <Download className="size-4" aria-hidden="true" />
                    Unduh Installer Windows (.exe)
                  </a>
                </Button>
              ) : (
                <p className="text-xs leading-4 text-muted-foreground">
                  Installer Windows sedang disiapkan di server rilis.
                </p>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function resolveComboPillDisplay(input: {
  platform: MobileMcpPlatform
  comboNum: 1 | 2
  deviceDisplayName: string
  online: boolean
  platformSlots: readonly DevicePlatformAccountSlotView[]
  legacySlots: readonly DeviceAccountSlotView[]
}): {
  handle: string | null
  connected: boolean
} {
  const { platform, comboNum, deviceDisplayName, online, platformSlots, legacySlots } = input
  const occupant = platformSlots.find(
    (slot) => slot.platform === platform && slot.slotNumber === comboNum,
  )
  if (occupant) {
    const broken = getBrokenDeviceSlotIssue(
      {
        deviceName: deviceDisplayName,
        slotNumber: comboNum,
        sessionStatus: occupant.sessionStatus,
        detectedHandle: occupant.detectedHandle,
      },
      platform,
    )
    return {
      handle: formatPlatformAccountName(occupant.accountUsername, platform),
      connected: online && broken === null,
    }
  }

  const legacyOccupant = legacySlots.find(
    (slot) => slot.slotNumber === comboNum && slot.platforms.includes(platform),
  )
  if (legacyOccupant) {
    return {
      handle: formatPlatformAccountName(legacyOccupant.identityUsername, platform),
      connected: online,
    }
  }

  return {
    handle: null,
    connected: false,
  }
}

function MobilePhoneCard({
  device,
  displayName,
  online,
  syncLabel,
  isSyncing,
  platformSlots,
  legacySlots,
  platformStates,
  mismatchedPlatforms,
  provenPlatforms,
  onSelect,
}: {
  device: Device
  displayName: string
  online: boolean
  syncLabel: string
  isSyncing: boolean
  platformSlots: readonly DevicePlatformAccountSlotView[]
  legacySlots: readonly DeviceAccountSlotView[]
  platformStates: readonly DevicePlatformStateView[]
  mismatchedPlatforms: readonly MobileMcpPlatform[]
  provenPlatforms: readonly MobileMcpPlatform[]
  onSelect: () => void
}) {
  return (
    <Card
      role="button"
      tabIndex={0}
      aria-label={`Detail perangkat ${displayName}`}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onSelect()
        }
      }}
      className={cn(
        'group min-w-0 cursor-pointer gap-0 bg-card py-0 transition-[border-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:border-primary/40 active:scale-[0.985] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
        !online && 'opacity-75',
      )}
    >
      <CardHeader className="flex flex-row items-start justify-between gap-3 px-4 pt-4 pb-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <PhoneBrandTile
            brand={getPhoneBrand(`${device.name} ${displayName}`)}
            online={online}
            size="sm"
          />
          <div className="flex min-w-0 flex-col gap-0">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="truncate text-sm leading-5 font-semibold text-foreground">
                {displayName}
              </CardTitle>
              <span
                aria-hidden="true"
                className="size-1 shrink-0 rounded-full bg-muted-foreground/40"
              />
              {online ? (
                <ConnectedSyncText
                  syncLabel={formatRelativeSyncedLabel(device.lastSeenAt)}
                  isSyncing={isSyncing && online}
                  align="start"
                />
              ) : (
                <span className="text-xs leading-4 font-medium text-destructive">
                  Not connected
                </span>
              )}
            </div>
            <CardDescription className="truncate text-xs leading-4">Mobile Phone</CardDescription>
          </div>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-2 px-4 pb-4">
        <div className="hidden px-1 sm:grid sm:grid-cols-[176px_minmax(0,1fr)_minmax(0,1fr)] sm:items-center sm:gap-2">
          <span />
          <span className="px-3 text-xs leading-4 font-medium text-muted-foreground">Combo 1</span>
          <span className="px-3 text-xs leading-4 font-medium text-muted-foreground">Combo 2</span>
        </div>

        {DEVICE_CARD_PLATFORMS.map((platform, idx) => {
          const combo1 = resolveComboPillDisplay({
            platform,
            comboNum: 1,
            deviceDisplayName: displayName,
            online,
            platformSlots,
            legacySlots,
          })
          const combo2 = resolveComboPillDisplay({
            platform,
            comboNum: 2,
            deviceDisplayName: displayName,
            online,
            platformSlots,
            legacySlots,
          })
          const platformHasError =
            doesPlatformNeedCalibration(platform, platformStates, platformSlots) ||
            mismatchedPlatforms.includes(platform)
          const platformProven = provenPlatforms.includes(platform)

          return (
            <div
              key={platform}
              data-platform-row={platform}
              className="grid grid-cols-1 gap-2 sm:grid-cols-[176px_minmax(0,1fr)_minmax(0,1fr)]"
            >
              {/* Pill 1: Platform logo + name + Calibrated / Error / Belum siap */}
              <div
                className={cn(
                  'flex min-h-9 min-w-0 items-center gap-2 rounded-full border bg-muted/35 px-3 py-2',
                  online && platformHasError ? 'border-destructive/60' : 'border-border/60',
                )}
              >
                <PlatformLogoMark platform={platform} size="sm" className="rounded-full" />
                <span className="truncate text-xs leading-4 font-medium text-foreground">
                  {DEVICE_PLATFORM_LABELS[platform]}
                </span>
                {online && (
                  <span
                    className={cn(
                      'ml-auto shrink-0 text-xs leading-4 font-medium',
                      platformHasError
                        ? 'text-destructive'
                        : platformProven
                          ? 'text-success'
                          : 'text-muted-foreground',
                    )}
                  >
                    {platformHasError ? 'Error' : platformProven ? 'Calibrated' : 'Belum siap'}
                  </span>
                )}
              </div>

              {/* Pill 2: Combo 1 */}
              <div className="flex min-h-9 min-w-0 items-center justify-between gap-2 rounded-full border border-border/60 bg-muted/35 px-3 py-2">
                <span className="shrink-0 text-xs leading-4 font-medium text-muted-foreground/70 sm:hidden">
                  Combo 1
                </span>
                {combo1.handle && (
                  <span className="min-w-0 truncate text-xs leading-4 text-muted-foreground">
                    {combo1.handle}
                  </span>
                )}
                {!online ? (
                  <span className="ml-auto shrink-0 text-xs leading-4 text-muted-foreground">
                    —
                  </span>
                ) : combo1.connected ? (
                  <ConnectedSyncText
                    syncLabel={syncLabel}
                    isSyncing={isSyncing && online}
                    stagger={idx}
                    className="ml-auto"
                  />
                ) : combo1.handle ? (
                  <span className="ml-auto shrink-0 text-xs leading-4 font-medium text-destructive">
                    Not connected
                  </span>
                ) : (
                  <span className="ml-auto shrink-0 text-xs leading-4 text-muted-foreground">Kosong</span>
                )}
              </div>

              {/* Pill 3: Combo 2 */}
              <div className="flex min-h-9 min-w-0 items-center justify-between gap-2 rounded-full border border-border/60 bg-muted/35 px-3 py-2">
                <span className="shrink-0 text-xs leading-4 font-medium text-muted-foreground/70 sm:hidden">
                  Combo 2
                </span>
                {combo2.handle && (
                  <span className="min-w-0 truncate text-xs leading-4 text-muted-foreground">
                    {combo2.handle}
                  </span>
                )}
                {!online ? (
                  <span className="ml-auto shrink-0 text-xs leading-4 text-muted-foreground">
                    —
                  </span>
                ) : combo2.connected ? (
                  <ConnectedSyncText
                    syncLabel={syncLabel}
                    isSyncing={isSyncing && online}
                    stagger={idx + 1}
                    className="ml-auto"
                  />
                ) : combo2.handle ? (
                  <span className="ml-auto shrink-0 text-xs leading-4 font-medium text-destructive">
                    Not connected
                  </span>
                ) : (
                  <span className="ml-auto shrink-0 text-xs leading-4 text-muted-foreground">Kosong</span>
                )}
              </div>
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}
