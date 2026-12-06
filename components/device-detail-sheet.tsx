'use client'

import { useState } from 'react'
import {
  BatteryCharging,
  Clock,
  HardDrive,
  Link2,
  Lock,
  Monitor,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Unlink,
  Unlock,
} from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/reui/badge'
import { IconTile } from '@/components/reui/icon-tile'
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
import { Field, FieldError } from '@/components/ui/field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import {
  doesDetectedHandleMatchAccount,
  isDeviceSlotLive,
  resolveAccountDeviceHealth,
  type AssignablePlatformAccountView,
  type DeviceCheckMetaView,
  type DeviceHealthTelemetryView,
  type DevicePlatformAccountSlotView,
  type DevicePlatformStateView,
  type MobileMcpPlatform,
} from '@/lib/device-slot-types'
import { logoInvertsOnDark, platformLogo } from '@/lib/platform-logo'
import { cn } from '@/lib/utils'

const SLOTS_ENDPOINT = '/api/internal-inventory/device-slots'

export const DEVICE_CARD_PLATFORMS: readonly MobileMcpPlatform[] = [
  'tiktok',
  'shopee',
  'instagram',
  'facebook',
]

export const DEVICE_PLATFORM_LABELS: Record<MobileMcpPlatform, string> = {
  tiktok: 'TikTok',
  shopee: 'Shopee',
  instagram: 'Instagram',
  facebook: 'Facebook',
}

export function formatPlatformAccountName(username: string, platform: MobileMcpPlatform): string {
  const trimmed = username.trim()
  if (!trimmed) return ''
  if (platform === 'facebook' && /\s/.test(trimmed) && !trimmed.startsWith('@')) {
    return trimmed
  }
  return `@${trimmed.replace(/^@+/, '')}`
}

export function formatWibTimestamp(value: string | null | undefined): string {
  if (!value) return 'Belum ada'
  const ms = Date.parse(value)
  if (!Number.isFinite(ms)) return 'Belum ada'
  return `${new Date(ms).toLocaleString('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Jakarta',
  })} WIB`
}

export function formatStorageMb(freeStorageMb: number | null | undefined): string {
  if (freeStorageMb === null || freeStorageMb === undefined) return '—'
  if (freeStorageMb >= 1024) return `${(freeStorageMb / 1024).toFixed(1)} GB`
  return `${freeStorageMb} MB`
}

export interface DeviceDetailTarget {
  device: {
    id: string
    name: string
    state: string
    lastSeenAt: string | null
  }
  bridgeId: string
  bridgeName: string
  bridgeRevoked: boolean
}

export interface DeviceDetailSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  target: DeviceDetailTarget | null
  now: number
  health?: DeviceHealthTelemetryView
  checkMeta?: DeviceCheckMetaView
  platformStates: DevicePlatformStateView[]
  platformSlots: DevicePlatformAccountSlotView[]
  platformAccounts: AssignablePlatformAccountView[]
  maxSlotsPerDevice: number
  checking: boolean
  onQueueCheck: (deviceId: string) => Promise<void>
  onRefresh: () => Promise<void>
}

function getPlatformLoginBadge(state: DevicePlatformStateView | undefined): {
  label: string
  variant: 'success-light' | 'destructive-light' | 'warning-light' | 'outline'
} {
  if (!state) return { label: 'Belum dicek', variant: 'outline' }
  switch (state.loginState) {
    case 'logged_in':
      return { label: 'Login aktif', variant: 'success-light' }
    case 'logged_out':
      return { label: 'Sesi logout', variant: 'destructive-light' }
    case 'app_missing':
      return { label: 'Aplikasi belum ada', variant: 'outline' }
    case 'check_failed':
      return { label: 'Gagal cek', variant: 'warning-light' }
    case 'unknown':
    default:
      return { label: 'Belum dicek', variant: 'outline' }
  }
}

export function DeviceDetailSheet({
  open,
  onOpenChange,
  target,
  now,
  health,
  checkMeta,
  platformStates,
  platformSlots,
  platformAccounts,
  maxSlotsPerDevice,
  checking,
  onQueueCheck,
  onRefresh,
}: DeviceDetailSheetProps) {
  const [selectedBySlotKey, setSelectedBySlotKey] = useState<Record<string, string>>({})
  const [attemptedBySlotKey, setAttemptedBySlotKey] = useState<Record<string, boolean>>({})
  const [errorBySlotKey, setErrorBySlotKey] = useState<Record<string, string>>({})
  const [mutatingKey, setMutatingKey] = useState<string | null>(null)
  const [unassignTarget, setUnassignTarget] = useState<DevicePlatformAccountSlotView | null>(null)
  const [unassignError, setUnassignError] = useState('')

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && !mutatingKey) {
      setSelectedBySlotKey({})
      setAttemptedBySlotKey({})
      setErrorBySlotKey({})
      setUnassignTarget(null)
      setUnassignError('')
    }
    onOpenChange(nextOpen)
  }

  if (!target) {
    return <Sheet open={open} onOpenChange={handleOpenChange} />
  }

  const { device, bridgeName, bridgeRevoked } = target
  const isLive =
    !bridgeRevoked &&
    isDeviceSlotLive({ deviceState: device.state, deviceLastSeenAt: device.lastSeenAt }, now)

  const queuedMs = checkMeta?.accountsCheckQueuedAt
    ? Date.parse(checkMeta.accountsCheckQueuedAt)
    : Number.NaN
  const checkedMs = checkMeta?.accountsCheckedAt
    ? Date.parse(checkMeta.accountsCheckedAt)
    : Number.NaN
  const isCheckQueued =
    Number.isFinite(queuedMs) && (!Number.isFinite(checkedMs) || queuedMs > checkedMs)

  const stateByPlatform = new Map<MobileMcpPlatform, DevicePlatformStateView>(
    platformStates.map((state) => [state.platform, state]),
  )

  const slotsByPlatform = new Map<MobileMcpPlatform, DevicePlatformAccountSlotView[]>()
  for (const slot of platformSlots) {
    const list = slotsByPlatform.get(slot.platform) ?? []
    list.push(slot)
    slotsByPlatform.set(slot.platform, list)
  }

  const assignAccount = async (
    platform: MobileMcpPlatform,
    slotNumber: 1 | 2,
    accountId: string,
    slotKey: string,
  ) => {
    setAttemptedBySlotKey((prev) => ({ ...prev, [slotKey]: true }))
    setErrorBySlotKey((prev) => ({ ...prev, [slotKey]: '' }))
    if (!accountId) return

    setMutatingKey(slotKey)
    try {
      const response = await fetch(SLOTS_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'assign_platform_account',
          deviceId: device.id,
          accountId,
          slotNumber,
        }),
      })
      const payload = (await response.json().catch(() => null)) as { error?: string } | null
      if (!response.ok) {
        setErrorBySlotKey((prev) => ({
          ...prev,
          [slotKey]: payload?.error ?? 'Gagal menautkan akun ke HP.',
        }))
        return
      }
      const account = platformAccounts.find((item) => item.accountId === accountId)
      const label = account
        ? formatPlatformAccountName(account.username, platform)
        : DEVICE_PLATFORM_LABELS[platform]
      toast.success(
        `${label} (${DEVICE_PLATFORM_LABELS[platform]}) ditautkan ke ${device.name} (Slot ${slotNumber}/${maxSlotsPerDevice}).`,
      )
      setSelectedBySlotKey((prev) => {
        const next = { ...prev }
        delete next[slotKey]
        return next
      })
      setAttemptedBySlotKey((prev) => {
        const next = { ...prev }
        delete next[slotKey]
        return next
      })
      await onRefresh()
    } catch {
      setErrorBySlotKey((prev) => ({
        ...prev,
        [slotKey]: 'Gagal menautkan akun ke HP. Coba lagi.',
      }))
    } finally {
      setMutatingKey(null)
    }
  }

  const confirmUnassign = async () => {
    if (!unassignTarget) return
    setMutatingKey(`unassign:${unassignTarget.accountId}`)
    setUnassignError('')
    try {
      const response = await fetch(SLOTS_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'unassign_platform_account',
          accountId: unassignTarget.accountId,
        }),
      })
      const payload = (await response.json().catch(() => null)) as { error?: string } | null
      if (!response.ok) {
        setUnassignError(payload?.error ?? 'Gagal melepas akun dari HP.')
        return
      }
      const label = formatPlatformAccountName(
        unassignTarget.accountUsername,
        unassignTarget.platform,
      )
      toast.success(
        `${label} (${DEVICE_PLATFORM_LABELS[unassignTarget.platform]}) dilepas dari ${device.name}.`,
      )
      setUnassignTarget(null)
      await onRefresh()
    } catch {
      setUnassignError('Gagal melepas akun dari HP. Coba lagi.')
    } finally {
      setMutatingKey(null)
    }
  }

  const hasProblemSlot = platformSlots.some((slot) =>
    ['logged_out', 'mismatch', 'app_missing', 'error'].includes(slot.sessionStatus),
  )
  const hasVerifiedSlot = platformSlots.some((slot) => slot.sessionStatus === 'verified')

  const headerBadge: {
    label: string
    variant: 'success-light' | 'warning-light' | 'destructive-light' | 'info-light' | 'outline'
  } = bridgeRevoked
    ? { label: 'Koneksi dicabut', variant: 'destructive-light' }
    : device.state === 'unauthorized'
      ? { label: 'Izin USB diperlukan', variant: 'destructive-light' }
      : !isLive
        ? { label: 'Terputus (HP Offline)', variant: 'warning-light' }
        : hasProblemSlot
          ? { label: 'Perlu Cek Akun', variant: 'destructive-light' }
          : hasVerifiedSlot
            ? { label: 'Aman · Terhubung', variant: 'success-light' }
            : platformSlots.length > 0
              ? { label: 'Terhubung · Belum Dicek', variant: 'info-light' }
              : { label: 'Terhubung · Belum Diatur', variant: 'outline' }

  return (
    <>
      <Sheet open={open} onOpenChange={handleOpenChange}>
        <SheetContent
          side="right"
          className="flex w-full flex-col gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl"
        >
          <SheetHeader className="border-b px-5 py-4 pr-12">
            <div className="flex items-start gap-3">
              <IconTile
                aria-hidden="true"
                size="sm"
                variant={isLive ? 'soft' : 'outline'}
                className={isLive ? 'text-success' : 'text-muted-foreground'}
              >
                <Smartphone />
              </IconTile>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <SheetTitle className="truncate">{device.name}</SheetTitle>
                  <Badge variant={headerBadge.variant} size="sm">
                    {headerBadge.label}
                  </Badge>
                </div>
                <SheetDescription className="text-xs">
                  Terhubung via {bridgeName} · Sinkronisasi otomatis setiap 24 jam &amp; pasca-upload.
                </SheetDescription>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={checking || bridgeRevoked || mutatingKey !== null}
                onClick={() => void onQueueCheck(device.id)}
              >
                <RefreshCw
                  className={cn((checking || isCheckQueued) && 'animate-spin')}
                  aria-hidden="true"
                />
                {checking
                  ? 'Mengantrekan cek…'
                  : isCheckQueued
                    ? 'Menunggu HP mengecek…'
                    : 'Cek & Deteksi Akun di HP Ini'}
              </Button>
              {isCheckQueued && (
                <span className="text-xs text-muted-foreground">
                  Antrean aktif — HP akan mengecek otomatis saat idle (~30 detik).
                </span>
              )}
            </div>
          </SheetHeader>

          <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-5 py-4">
            <section aria-label="Diagnostik perangkat" className="flex flex-col gap-2.5">
              <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                Status Teknis Perangkat
              </h3>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                <div className="flex flex-col gap-1 rounded-lg border bg-muted/25 p-2.5">
                  <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <Monitor className="size-3.5" aria-hidden="true" />
                    PC Bridge
                  </span>
                  <span className="truncate text-xs font-medium text-foreground">{bridgeName}</span>
                </div>

                <div className="flex flex-col gap-1 rounded-lg border bg-muted/25 p-2.5">
                  <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <Clock className="size-3.5" aria-hidden="true" />
                    Heartbeat Terakhir
                  </span>
                  <span className="truncate text-xs font-medium text-foreground tabular-nums">
                    {formatWibTimestamp(device.lastSeenAt)}
                  </span>
                </div>

                <div className="flex flex-col gap-1 rounded-lg border bg-muted/25 p-2.5">
                  <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <BatteryCharging className="size-3.5" aria-hidden="true" />
                    Baterai
                  </span>
                  <span
                    className={cn(
                      'text-xs font-medium tabular-nums',
                      health?.batteryPercent !== null &&
                        health?.batteryPercent !== undefined &&
                        health.batteryPercent < 20
                        ? 'text-destructive'
                        : 'text-foreground',
                    )}
                  >
                    {health?.batteryPercent !== null && health?.batteryPercent !== undefined
                      ? `${health.batteryPercent}%`
                      : '—'}
                  </span>
                </div>

                <div className="flex flex-col gap-1 rounded-lg border bg-muted/25 p-2.5">
                  <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <HardDrive className="size-3.5" aria-hidden="true" />
                    Sisa Storage
                  </span>
                  <span className="text-xs font-medium text-foreground tabular-nums">
                    {formatStorageMb(health?.freeStorageMb)}
                  </span>
                </div>

                <div className="flex flex-col gap-1 rounded-lg border bg-muted/25 p-2.5">
                  <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    {health?.screenLocked ? (
                      <Lock className="size-3.5" aria-hidden="true" />
                    ) : (
                      <Unlock className="size-3.5" aria-hidden="true" />
                    )}
                    Layar HP
                  </span>
                  <span className="text-xs font-medium text-foreground">
                    {health?.screenLocked === null || health?.screenLocked === undefined
                      ? '—'
                      : health.screenLocked
                        ? 'Terkunci'
                        : 'Siap (Terbuka)'}
                  </span>
                </div>

                <div className="flex flex-col gap-1 rounded-lg border bg-muted/25 p-2.5">
                  <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    {hasProblemSlot ? (
                      <ShieldAlert className="size-3.5 text-destructive" aria-hidden="true" />
                    ) : (
                      <ShieldCheck className="size-3.5 text-success" aria-hidden="true" />
                    )}
                    Cek Akun Terakhir
                  </span>
                  <span className="truncate text-xs font-medium text-foreground tabular-nums">
                    {checkMeta?.accountsCheckedAt
                      ? formatWibTimestamp(checkMeta.accountsCheckedAt)
                      : 'Belum pernah dicek'}
                  </span>
                </div>
              </div>
            </section>

            <Separator />

            <section aria-label="Ikatan akun per platform" className="flex flex-col gap-3">
              <div className="flex flex-col gap-0.5">
                <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  Akun Terhubung per Platform
                </h3>
                <p className="text-xs text-muted-foreground">
                  Setiap platform bisa menautkan hingga {maxSlotsPerDevice} akun (username tiap
                  platform boleh berbeda).
                </p>
              </div>

              <div className="flex flex-col gap-3">
                {DEVICE_CARD_PLATFORMS.map((platform) => {
                  const logo = platformLogo(platform)
                  const label = DEVICE_PLATFORM_LABELS[platform]
                  const state = stateByPlatform.get(platform)
                  const loginBadge = getPlatformLoginBadge(state)
                  const slots = slotsByPlatform.get(platform) ?? []
                  const unboundForPlatform = platformAccounts.filter(
                    (acc) => acc.platform === platform && !acc.deviceId,
                  )

                  const freeSlotNumber: 1 | 2 | null = !slots.some((s) => s.slotNumber === 1)
                    ? 1
                    : !slots.some((s) => s.slotNumber === 2)
                      ? 2
                      : null

                  const suggestedMatch =
                    !bridgeRevoked &&
                    freeSlotNumber !== null &&
                    state?.loginState === 'logged_in' &&
                    state.activeHandle
                      ? unboundForPlatform.find((acc) =>
                          doesDetectedHandleMatchAccount(state.activeHandle, acc),
                        ) ?? null
                      : null

                  return (
                    <div
                      key={platform}
                      className="flex min-w-0 flex-col gap-2.5 rounded-lg border bg-card p-3.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          {logo && (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={logo}
                              alt=""
                              width={18}
                              height={18}
                              className={cn(
                                'size-4.5 shrink-0 object-contain',
                                logoInvertsOnDark(platform) && 'dark:invert',
                              )}
                            />
                          )}
                          <span className="text-sm font-medium text-foreground">{label}</span>
                        </div>
                        <Badge variant={loginBadge.variant} size="xs">
                          {loginBadge.label}
                        </Badge>
                      </div>

                      {state && (state.activeHandle || state.statusMessage) && (
                        <p className="text-xs text-muted-foreground">
                          {state.activeHandle
                            ? `Terdeteksi di HP: ${state.activeHandle}`
                            : state.statusMessage}
                        </p>
                      )}

                      {suggestedMatch && freeSlotNumber !== null && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/25 bg-primary/5 px-2.5 py-2">
                          <span className="text-xs text-foreground">
                            Akun{' '}
                            <strong className="font-medium">
                              {formatPlatformAccountName(suggestedMatch.username, platform)}
                            </strong>{' '}
                            cocok dengan sesi aktif di HP.
                          </span>
                          <Button
                            type="button"
                            size="xs"
                            variant="secondary"
                            disabled={mutatingKey !== null}
                            onClick={() =>
                              void assignAccount(
                                platform,
                                freeSlotNumber,
                                suggestedMatch.accountId,
                                `suggest:${platform}`,
                              )
                            }
                          >
                            <Link2 aria-hidden="true" />
                            Tautkan {formatPlatformAccountName(suggestedMatch.username, platform)}
                          </Button>
                        </div>
                      )}

                      <div className="flex flex-col gap-2">
                        {([1, 2] as const).map((slotNum) => {
                          const occupant = slots.find((s) => s.slotNumber === slotNum)
                          const slotKey = `${platform}:${slotNum}`

                          if (occupant) {
                            const slotHealth = resolveAccountDeviceHealth(
                              {
                                deviceId: occupant.deviceId,
                                deviceName: occupant.deviceName,
                                deviceState: occupant.deviceState,
                                deviceLastSeenAt: occupant.deviceLastSeenAt,
                                bridgeId: occupant.bridgeId,
                                bridgeName: occupant.bridgeName,
                                slotNumber: occupant.slotNumber,
                                sessionStatus: occupant.sessionStatus,
                                detectedHandle: occupant.detectedHandle,
                                statusMessage: occupant.statusMessage,
                                verifiedAt: occupant.verifiedAt,
                              },
                              now,
                            )
                            const displayName = formatPlatformAccountName(
                              occupant.accountUsername,
                              platform,
                            )

                            return (
                              <div
                                key={slotNum}
                                className="flex min-w-0 flex-col gap-1.5 rounded-md border border-border/70 bg-muted/20 px-3 py-2"
                              >
                                <div className="flex min-w-0 items-center justify-between gap-2">
                                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                    <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
                                      Slot {slotNum}
                                    </span>
                                    <span className="truncate text-xs font-semibold text-foreground">
                                      {displayName}
                                    </span>
                                    <Badge variant={slotHealth.variant} size="xs">
                                      {slotHealth.shortLabel}
                                    </Badge>
                                  </div>
                                  {!bridgeRevoked && (
                                    <Button
                                      type="button"
                                      size="xs"
                                      variant="ghost"
                                      disabled={mutatingKey !== null}
                                      aria-label={`Lepas ${displayName} (${label}) dari ${device.name}`}
                                      onClick={() => {
                                        setUnassignError('')
                                        setUnassignTarget(occupant)
                                      }}
                                    >
                                      <Unlink aria-hidden="true" />
                                      Lepas
                                    </Button>
                                  )}
                                </div>
                                {occupant.accountPersona && (
                                  <span className="truncate text-[11px] text-muted-foreground">
                                    Persona: {occupant.accountPersona}
                                  </span>
                                )}
                                {slotHealth.detail && slotHealth.level !== 'safe' && (
                                  <p className="text-[11px] text-muted-foreground">
                                    {slotHealth.detail}
                                  </p>
                                )}
                              </div>
                            )
                          }

                          if (bridgeRevoked) {
                            return (
                              <div
                                key={slotNum}
                                className="flex items-center justify-between rounded-md border border-dashed border-border/60 px-3 py-2 text-xs text-muted-foreground"
                              >
                                <span className="tabular-nums">Slot {slotNum} · Kosong</span>
                              </div>
                            )
                          }

                          const selectedValue = selectedBySlotKey[slotKey] ?? ''
                          const attempted = Boolean(attemptedBySlotKey[slotKey])
                          const invalid = attempted && !selectedValue
                          const submitError = errorBySlotKey[slotKey] ?? ''
                          const isSaving = mutatingKey === slotKey

                          return (
                            <form
                              key={slotNum}
                              noValidate
                              onSubmit={(event) => {
                                event.preventDefault()
                                void assignAccount(platform, slotNum, selectedValue, slotKey)
                              }}
                              className="flex flex-col gap-1.5 rounded-md border border-dashed border-border/70 bg-background/60 px-3 py-2"
                            >
                              <Field data-invalid={invalid || undefined} className="gap-1.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="shrink-0 text-[11px] font-medium text-muted-foreground tabular-nums">
                                    Slot {slotNum}
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <Select
                                      value={selectedValue}
                                      onValueChange={(value) => {
                                        setSelectedBySlotKey((prev) => ({
                                          ...prev,
                                          [slotKey]: value,
                                        }))
                                        setErrorBySlotKey((prev) => ({ ...prev, [slotKey]: '' }))
                                      }}
                                      disabled={mutatingKey !== null}
                                    >
                                      <SelectTrigger
                                        aria-label={`Pilih akun ${label} Slot ${slotNum}`}
                                        aria-invalid={invalid || undefined}
                                        className="h-8 w-full text-xs"
                                      >
                                        <SelectValue
                                          placeholder={
                                            unboundForPlatform.length > 0
                                              ? `Pilih akun ${label}…`
                                              : `Belum ada akun ${label} kosong`
                                          }
                                        />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {unboundForPlatform.map((acc) => (
                                          <SelectItem key={acc.accountId} value={acc.accountId}>
                                            {formatPlatformAccountName(acc.username, platform)}
                                            {acc.persona ? ` · ${acc.persona}` : ''}
                                          </SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </div>
                                  <Button
                                    type="submit"
                                    size="xs"
                                    variant="outline"
                                    disabled={mutatingKey !== null}
                                    aria-label={`Simpan ${label} Slot ${slotNum}`}
                                  >
                                    {isSaving ? 'Menyimpan…' : 'Simpan Slot'}
                                  </Button>
                                </div>
                                {invalid && (
                                  <FieldError>
                                    Pilih akun {label} untuk Slot {slotNum} terlebih dahulu.
                                  </FieldError>
                                )}
                                {submitError && <FieldError>{submitError}</FieldError>}
                              </Field>
                            </form>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          </div>
        </SheetContent>
      </Sheet>

      <AlertDialog
        open={unassignTarget !== null}
        onOpenChange={(nextOpen) => {
          if (!mutatingKey && !nextOpen) {
            setUnassignTarget(null)
            setUnassignError('')
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Lepas akun dari HP?</AlertDialogTitle>
            <AlertDialogDescription>
              {unassignTarget
                ? `Akun ${formatPlatformAccountName(
                    unassignTarget.accountUsername,
                    unassignTarget.platform,
                  )} (${DEVICE_PLATFORM_LABELS[unassignTarget.platform]}) akan dilepas dari Slot ${unassignTarget.slotNumber}/${maxSlotsPerDevice} di ${device.name}.`
                : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {unassignError && <FieldError>{unassignError}</FieldError>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={mutatingKey !== null}>Batal</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              disabled={mutatingKey !== null}
              onClick={() => void confirmUnassign()}
            >
              {mutatingKey?.startsWith('unassign:') ? 'Melepas…' : 'Lepas akun'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
