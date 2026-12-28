'use client'

import { useState } from 'react'
import { Accordion as AccordionPrimitive } from 'radix-ui'
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Pencil,
  PlayIcon,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { FieldError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Switch } from '@/components/ui/switch'
import type { PlatformCalibrationOverrides } from '@/connector/protocol/mobile-calibration'
import { MOBILE_FLOW_TARGETS, type MobileFlowKind } from '@/connector/protocol/mobile-flow'
import {
  doesDetectedHandleMatchAccount,
  getBrokenDeviceSlotIssue,
  isDeviceSlotLive,
  type AssignablePlatformAccountView,
  type DeviceCheckMetaView,
  type DeviceHealthTelemetryView,
  type DevicePlatformAccountSlotView,
  type DevicePlatformStateView,
  type MobileMcpPlatform,
} from '@/lib/device-slot-types'
import { describePhoneJob, needsCalibration, type LastPhoneJob } from '@/lib/phone-job-status'
import { cn } from '@/lib/utils'
import {
  ComputerOsTile,
  ConnectedSyncText,
  PhoneBrandTile,
  PlatformLogoMark,
  SmoothAccordion,
  SmoothAccordionContent,
  SmoothAccordionItem,
  SmoothAccordionTrigger,
  copyWithToast,
  formatRelativeSyncedLabel,
  getPhoneBrand,
} from './accounts-shared-ui'
import { DEVICE_FLOWS_ENDPOINT, DeviceFlowPanel } from './device-flow-panel'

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
  displayName: string
  bridgeId: string
  bridgeName: string
  bridgeRevoked: boolean
}

export interface CalibrationModuleDef {
  key: 'account_switch' | 'upload' | 'product_cart' | 'comment_link'
  label: string
  stepsHint: string
  roles: readonly string[]
}

const PLATFORM_CALIBRATION_MODULES: Record<
  MobileMcpPlatform,
  readonly CalibrationModuleDef[]
> = {
  tiktok: [
    {
      key: 'account_switch',
      label: 'Beralih Akun',
      stepsHint: 'Tab Profil · Pengalih Akun · Deteksi Username',
      roles: ['profileTab', 'accountSwitcher', 'profileHandle'],
    },
    {
      key: 'upload',
      label: 'Upload Konten',
      stepsHint: 'Buat (+) · Galeri · Berikutnya · Caption · Posting',
      roles: ['create', 'gallery', 'next', 'caption', 'publish', 'popupDismiss', 'share', 'copyLink'],
    },
    {
      key: 'product_cart',
      label: 'Keranjang Produk',
      stepsHint: 'Menu (...) · Edit Postingan · Tambah Link · Simpan',
      roles: ['cartMoreMenu', 'cartEdit', 'cartAddLink', 'cartSave'],
    },
  ],
  shopee: [
    {
      key: 'account_switch',
      label: 'Beralih Akun',
      stepsHint: 'Tab Saya/Video · Pengalih Profil · Deteksi Username',
      roles: ['profileTab', 'accountSwitcher', 'profileHandle'],
    },
    {
      key: 'upload',
      // Shopee attaches its products while uploading, so there is no separate cart module.
      label: 'Upload Konten',
      stepsHint: 'Shopee Video (+) · Galeri · Lanjut · Produk · Caption · Posting',
      roles: ['create', 'gallery', 'next', 'caption', 'publish', 'popupDismiss', 'cartAddLink', 'cartSave'],
    },
  ],
  instagram: [
    {
      key: 'account_switch',
      label: 'Beralih Akun',
      stepsHint: 'Tab Profil · Pengalih Akun · Deteksi Handle',
      roles: ['profileTab', 'accountSwitcher', 'profileHandle'],
    },
    {
      key: 'upload',
      label: 'Upload Konten',
      stepsHint: 'Buat (+) · Galeri · Berikutnya · Caption · Bagikan',
      roles: ['create', 'gallery', 'next', 'caption', 'publish', 'popupDismiss', 'share', 'copyLink'],
    },
    {
      key: 'comment_link',
      label: 'Komentar Link Affiliate',
      stepsHint: 'Buka Komentar · Tulis Link · Kirim',
      roles: ['commentButton', 'commentInput', 'commentSend'],
    },
  ],
  facebook: [
    {
      key: 'account_switch',
      label: 'Beralih Akun',
      stepsHint: 'Menu Profil/Page · Pengalih Page · Deteksi Nama Page',
      roles: ['profileTab', 'accountSwitcher', 'profileHandle'],
    },
    {
      key: 'upload',
      label: 'Upload Konten',
      stepsHint: 'Buat Postingan · Galeri · Berikutnya · Caption · Posting',
      roles: ['create', 'gallery', 'next', 'caption', 'publish', 'popupDismiss', 'share', 'copyLink'],
    },
    {
      key: 'comment_link',
      label: 'Komentar Link Affiliate',
      stepsHint: 'Buka Komentar Sendiri · Tempel Link · Kirim',
      roles: ['commentButton', 'commentInput', 'commentSend'],
    },
  ],
}

const hasUploadFlow = (platform: MobileMcpPlatform) =>
  MOBILE_FLOW_TARGETS.some((flow) => flow.platform === platform && flow.kind === 'upload_post')

/** The real job that proves a module works; switching accounts is proven by the account check. */
const MODULE_JOB_KINDS: Partial<Record<string, LastPhoneJob['jobKind']>> = {
  upload: 'content_upload',
  product_cart: 'tiktok_cart',
  comment_link: 'mobile_comment',
}

/** Accordion value of a module; an upload that can be taught lives in its own flow panel. */
const moduleValue = (platform: MobileMcpPlatform, moduleKey: string) =>
  moduleKey === 'upload' && hasUploadFlow(platform) ? 'upload_post' : moduleKey

const JOB_TONE_TEXT = {
  success: 'text-success',
  destructive: 'text-destructive',
  warning: 'text-warning',
  muted: 'text-muted-foreground',
} as const

export function doesPlatformNeedCalibration(
  platform: MobileMcpPlatform,
  platformStates: readonly DevicePlatformStateView[],
  platformSlots: readonly DevicePlatformAccountSlotView[],
): boolean {
  const state = platformStates.find((s) => s.platform === platform)
  if (state?.loginState === 'check_failed') return true
  return platformSlots.some(
    (slot) => slot.platform === platform && slot.sessionStatus === 'error',
  )
}

export interface ComputerSheetDeviceItem {
  id: string
  rawName: string
  displayName: string
  online: boolean
  lastSyncedIso: string | null
}

export interface ComputerDetailSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  computer: {
    id: string
    rawName: string
    displayName: string
    online: boolean
    lastSeenAt: string | null
    agentControlEnabled: boolean
    autoAdbHeal: boolean
    connectorBundleSha256?: string | null
    connectorUpToDate?: boolean | null
    latestBundleSha256?: string | null
  } | null
  devices: readonly ComputerSheetDeviceItem[]
  checkingAll: boolean
  revokingBusy: boolean
  revokeError: string
  onQueueCheckAll: () => void
  onSelectDevice: (deviceId: string) => void
  onRenameComputer: (bridgeId: string, nextName: string) => void
  onToggleConnectorOption: (
    bridgeId: string,
    patch: { agentControlEnabled?: boolean; autoAdbHeal?: boolean },
  ) => void
  onRevokeComputer: (bridgeId: string) => Promise<boolean>
}

export function ComputerDetailSheet({
  open,
  onOpenChange,
  computer,
  devices,
  checkingAll,
  revokingBusy,
  revokeError,
  onQueueCheckAll,
  onSelectDevice,
  onRenameComputer,
  onToggleConnectorOption,
  onRevokeComputer,
}: ComputerDetailSheetProps) {
  const [editingName, setEditingName] = useState(false)
  const [draftName, setDraftName] = useState('')
  const [disconnectOpen, setDisconnectOpen] = useState(false)

  if (!computer) {
    return <Sheet open={open} onOpenChange={onOpenChange} />
  }

  const sortedDevices = [...devices].sort((a, b) => Number(b.online) - Number(a.online))

  const commitRename = () => {
    const trimmed = draftName.trim()
    if (trimmed && trimmed !== computer.displayName) {
      onRenameComputer(computer.id, trimmed)
    }
    setEditingName(false)
  }

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="right"
          className="flex w-full flex-col gap-0 overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-xl"
        >
          <div className="flex w-full min-w-0 grow shrink-0 flex-col gap-6 px-5 pb-5">
            <SheetHeader className="-mx-5 -mb-3 flex-row items-center justify-start gap-3">
              <div className="sr-only">
              <SheetTitle>{computer.displayName}</SheetTitle>
              <SheetDescription>
                Daftar Mobile Phone terhubung dan pengaturan Windows Connector.
              </SheetDescription>
                </div>
              <ComputerOsTile os="windows" online={computer.online} size="default" />
              <div className="flex min-w-0 flex-col gap-0">
                {editingName ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      commitRename()
                    }}
                    className="flex items-center gap-2"
                  >
                    <Input
                      aria-label="Nama Computer"
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      className="h-8 w-52 text-sm"
                      autoFocus
                    />
                    <Button type="submit" size="icon-xs" aria-label="Simpan nama Computer">
                      <Check aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label="Batal"
                      onClick={() => {
                        setDraftName(computer.displayName)
                        setEditingName(false)
                      }}
                    >
                      <X aria-hidden="true" />
                    </Button>
                  </form>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex min-w-0 items-center gap-1">
                      <h3 className="truncate text-lg leading-6 font-semibold tracking-tight text-foreground">
                        {computer.displayName}
                      </h3>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label="Ganti nama Computer"
                        className="shrink-0 text-muted-foreground hover:text-foreground"
                        onClick={() => {
                          setDraftName(computer.displayName)
                          setEditingName(true)
                        }}
                      >
                        <Pencil className="size-4" aria-hidden="true" />
                      </Button>
                    </div>
                    <span
                      aria-hidden="true"
                      className="size-1 shrink-0 rounded-full bg-muted-foreground/40"
                    />
                    {computer.online ? (
                      <ConnectedSyncText
                        syncLabel={formatRelativeSyncedLabel(computer.lastSeenAt)}
                        isSyncing={checkingAll}
                        align="start"
                      />
                    ) : (
                      <span className="text-xs leading-4 font-medium text-destructive">
                        Not connected
                      </span>
                    )}
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-1.5 text-sm leading-5 text-muted-foreground">
                  <span>Computer</span>
                  {computer.connectorBundleSha256 && (
                    <span
                      className={cn(
                        'inline-flex items-center rounded-full px-2 py-0.5 font-mono text-[11px] leading-4',
                        computer.connectorUpToDate === false
                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
                      )}
                    >
                      {computer.connectorUpToDate === false && computer.latestBundleSha256
                        ? `Update: ${computer.connectorBundleSha256.slice(0, 8)} → ${computer.latestBundleSha256.slice(0, 8)}`
                        : `Bundle ${computer.connectorBundleSha256.slice(0, 8)} (terbaru)`}
                    </span>
                  )}
                </div>
              </div>
            </SheetHeader>

            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2 pr-4">
                <h4 className="px-4 text-sm leading-5 font-medium text-muted-foreground">
                  Connected Mobile Phone
                </h4>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={checkingAll}
                  onClick={onQueueCheckAll}
                >
                  <RefreshCw
                    className={cn('size-3', checkingAll && 'animate-spin')}
                    aria-hidden="true"
                  />
                  Cek Ulang
                </Button>
              </div>

              <div className="flex flex-col gap-2">
                {sortedDevices.length === 0 ? (
                  <div className="rounded-xl border border-dashed bg-card/50 py-6 text-center text-xs leading-4 text-muted-foreground">
                    Belum ada Mobile Phone terhubung ke Computer ini.
                  </div>
                ) : (
                  sortedDevices.map((dev, idx) => (
                    <button
                      key={dev.id}
                      type="button"
                      onClick={() => onSelectDevice(dev.id)}
                      className="group flex min-h-10 w-full min-w-0 items-center justify-between gap-3 rounded-full border border-border/60 bg-muted/30 px-4 py-2 text-left transition-[background-color,border-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:border-primary/40 hover:bg-muted/45 active:scale-[0.99]"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <PhoneBrandTile
                          brand={getPhoneBrand(`${dev.rawName} ${dev.displayName}`)}
                          online={dev.online}
                          size="sm"
                        />
                        <span
                          className={cn(
                            'min-w-0 truncate text-sm leading-5 font-medium',
                            dev.online ? 'text-foreground' : 'text-muted-foreground',
                          )}
                        >
                          {dev.displayName}
                        </span>
                      </div>

                      {dev.online ? (
                        <ConnectedSyncText
                          syncLabel={formatRelativeSyncedLabel(dev.lastSyncedIso)}
                          isSyncing={checkingAll}
                          stagger={idx}
                        />
                      ) : (
                        <span className="shrink-0 text-xs leading-4 font-medium text-destructive">
                          Not connected
                        </span>
                      )}
                    </button>
                  ))
                )}
              </div>
            </section>

            <section className="flex flex-col gap-3">
              <h4 className="px-4 text-sm leading-5 font-medium text-muted-foreground">
                Pengaturan Connector
              </h4>
              <div className="flex flex-col gap-4 rounded-[1.625rem] border bg-card dark:bg-muted/70 p-4">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="inline-flex items-center gap-2 text-sm leading-5 font-medium text-foreground">
                      Kontrol Agent &amp; Jadwal Otomatis
                      {computer.agentControlEnabled && (
                        <CheckCircle2 className="size-4 text-success" aria-hidden="true" />
                      )}
                    </span>
                    <span className="text-xs leading-4 text-muted-foreground">
                      Jalankan upload terjadwal &amp; izinkan perintah kalibrasi dari Agent.
                    </span>
                  </div>
                  <Switch
                    aria-label="Kontrol Agent dan Jadwal Otomatis"
                    checked={computer.agentControlEnabled}
                    onCheckedChange={(v) =>
                      onToggleConnectorOption(computer.id, { agentControlEnabled: v })
                    }
                  />
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="inline-flex items-center gap-2 text-sm leading-5 font-medium text-foreground">
                      Pulihkan koneksi USB ADB otomatis
                      {computer.autoAdbHeal && (
                        <CheckCircle2 className="size-4 text-success" aria-hidden="true" />
                      )}
                    </span>
                    <span className="text-xs leading-4 text-muted-foreground">
                      Restart layanan ADB saat idle jika jalur USB ke Mobile Phone macet.
                    </span>
                  </div>
                  <Switch
                    aria-label="Pulihkan koneksi USB ADB otomatis"
                    checked={computer.autoAdbHeal}
                    onCheckedChange={(v) =>
                      onToggleConnectorOption(computer.id, { autoAdbHeal: v })
                    }
                  />
                </div>
              </div>
            </section>

            <div className="mt-auto pt-4">
              <Button
                type="button"
                variant="destructive"
                disabled={revokingBusy}
                className="h-12 w-full rounded-full text-base sm:text-[15px]"
                onClick={() => setDisconnectOpen(true)}
              >
                Putuskan
              </Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>

      <AlertDialog
        open={disconnectOpen}
        onOpenChange={(nextOpen) => {
          if (!revokingBusy) setDisconnectOpen(nextOpen)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cabut koneksi {computer.displayName}?</AlertDialogTitle>
            <AlertDialogDescription>
              Credential Computer ini akan dinonaktifkan dan Mobile Phone yang tercolok padanya
              tidak dapat diakses sampai dipasangkan ulang.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {revokeError && <FieldError>{revokeError}</FieldError>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={revokingBusy}>Batal</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              disabled={revokingBusy}
              onClick={() => {
                void onRevokeComputer(computer.id).then((ok) => {
                  if (ok) {
                    setDisconnectOpen(false)
                    onOpenChange(false)
                  }
                })
              }}
            >
              {revokingBusy ? 'Mencabut…' : 'Cabut koneksi'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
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
  calibrationPlatforms?: Partial<Record<MobileMcpPlatform, PlatformCalibrationOverrides>>
  /** Calibrated flows that stopped matching the app screen on this phone. */
  brokenFlows?: readonly { platform: MobileMcpPlatform; kind: MobileFlowKind }[]
  /** Platforms where uploading was really tried on this phone and worked. */
  provenPlatforms?: readonly MobileMcpPlatform[]
  /** Newest real job per platform and kind on this phone; what "works" is based on. */
  lastJobs?: readonly LastPhoneJob[]
  checking: boolean
  onQueueCheck: (deviceId: string) => Promise<void>
  onRefresh: () => Promise<void>
  onRenameDevice?: (deviceId: string, nextName: string) => void
  onHideDevice?: (deviceId: string) => void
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
  calibrationPlatforms,
  brokenFlows = [],
  provenPlatforms = [],
  lastJobs = [],
  checking,
  onQueueCheck,
  onRefresh,
  onRenameDevice,
  onHideDevice,
}: DeviceDetailSheetProps) {
  const [editingName, setEditingName] = useState(false)
  const [draftName, setDraftName] = useState('')
  const [mutatingKey, setMutatingKey] = useState<string | null>(null)
  const [tryingAll, setTryingAll] = useState(false)
  const [unassignTarget, setUnassignTarget] = useState<DevicePlatformAccountSlotView | null>(null)
  const [unassignError, setUnassignError] = useState('')
  const [disconnectOpen, setDisconnectOpen] = useState(false)
  const [platformOpenByDevice, setPlatformOpenByDevice] = useState<Record<string, string>>({})
  const [moduleOpenByPlatform, setModuleOpenByPlatform] = useState<Record<string, string>>({})

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && !mutatingKey) {
      setEditingName(false)
      setUnassignTarget(null)
      setUnassignError('')
      setDisconnectOpen(false)
    }
    onOpenChange(nextOpen)
  }

  if (!target) {
    return <Sheet open={open} onOpenChange={handleOpenChange} />
  }

  const { device, displayName, bridgeRevoked } = target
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

  const lastJobOf = (platform: MobileMcpPlatform, moduleKey: string) =>
    lastJobs.find((job) => job.platform === platform && job.jobKind === MODULE_JOB_KINDS[moduleKey])
  /** First part of this platform that a recalibration would repair. */
  const failingModule = (platform: MobileMcpPlatform): string => {
    if (doesPlatformNeedCalibration(platform, platformStates, platformSlots)) return 'account_switch'
    const broken = brokenFlows.find((flow) => flow.platform === platform)
    if (broken) return broken.kind
    const mod = PLATFORM_CALIBRATION_MODULES[platform].find(({ key }) =>
      needsCalibration(lastJobOf(platform, key)),
    )
    return mod ? moduleValue(platform, mod.key) : ''
  }
  const errorPlatforms = DEVICE_CARD_PLATFORMS.filter((p) => failingModule(p) !== '')

  const activePlatform =
    device.id in platformOpenByDevice
      ? platformOpenByDevice[device.id]
      : (errorPlatforms[0] ?? '')

  const setActivePlatform = (next: string) => {
    setPlatformOpenByDevice((prev) => ({ ...prev, [device.id]: next }))
  }

  const getActiveModule = (platform: MobileMcpPlatform): string => {
    const key = `${device.id}:${platform}`
    return key in moduleOpenByPlatform ? moduleOpenByPlatform[key] : failingModule(platform)
  }

  const setActiveModule = (platform: MobileMcpPlatform, next: string) => {
    const key = `${device.id}:${platform}`
    setModuleOpenByPlatform((prev) => ({ ...prev, [key]: next }))
  }

  const selectComboAccount = async (
    platform: MobileMcpPlatform,
    slotNumber: 1 | 2,
    nextAccountId: string,
    existingOccupant: DevicePlatformAccountSlotView | undefined,
  ) => {
    if (!nextAccountId || existingOccupant?.accountId === nextAccountId) return
    const slotKey = `${platform}:${slotNumber}`
    setMutatingKey(slotKey)
    try {
      if (existingOccupant) {
        const removeRes = await fetch(SLOTS_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'unassign_platform_account',
            accountId: existingOccupant.accountId,
          }),
        })
        if (!removeRes.ok) {
          const payload = (await removeRes.json().catch(() => null)) as { error?: string } | null
          toast.error(payload?.error ?? 'Gagal mengganti tautan akun di Combo ini.')
          return
        }
      }

      const response = await fetch(SLOTS_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'assign_platform_account',
          deviceId: device.id,
          accountId: nextAccountId,
          slotNumber,
        }),
      })
      const payload = (await response.json().catch(() => null)) as { error?: string } | null
      if (!response.ok) {
        toast.error(payload?.error ?? 'Gagal menautkan akun ke Mobile Phone.')
        return
      }
      const picked = platformAccounts.find((item) => item.accountId === nextAccountId)
      const label = picked
        ? formatPlatformAccountName(picked.username, platform)
        : DEVICE_PLATFORM_LABELS[platform]
      toast.success(
        `${label} (${DEVICE_PLATFORM_LABELS[platform]}) ditautkan ke ${displayName} · Combo ${slotNumber}.`,
      )
      await onRefresh()
    } catch {
      toast.error('Gagal menautkan akun ke Mobile Phone. Coba lagi.')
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
        setUnassignError(payload?.error ?? 'Gagal melepas akun dari Mobile Phone.')
        return
      }
      const label = formatPlatformAccountName(
        unassignTarget.accountUsername,
        unassignTarget.platform,
      )
      toast.success(
        `${label} (${DEVICE_PLATFORM_LABELS[unassignTarget.platform]}) dilepas dari ${displayName}.`,
      )
      setUnassignTarget(null)
      await onRefresh()
    } catch {
      setUnassignError('Gagal melepas akun dari Mobile Phone. Coba lagi.')
    } finally {
      setMutatingKey(null)
    }
  }

  const tryAllApps = async () => {
    setTryingAll(true)
    try {
      const response = await fetch(DEVICE_FLOWS_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'try_all', deviceId: device.id }),
      })
      const result = (await response.json().catch(() => null)) as {
        started?: MobileMcpPlatform[]
        skipped?: MobileMcpPlatform[]
      } | null
      if (!response.ok || !result?.started || !result.skipped) throw new Error()
      const names = (platforms: MobileMcpPlatform[]) => platforms.map((item) => DEVICE_PLATFORM_LABELS[item]).join(', ')
      const shopeeNote = result.skipped.includes('shopee') ? ' (Shopee butuh video yang punya produk)' : ''
      const skipped = result.skipped.length > 0 ? ` ${names(result.skipped)} dilewati karena belum ada video contoh${shopeeNote}.` : ''
      if (result.started.length > 0) {
        toast.success(`${names(result.started)} dicoba bergantian, sekitar 2 menit per aplikasi. Jangan sentuh HP, kecuali untuk menjawab pertanyaan izin di layarnya.${skipped}`)
      } else {
        toast.info(skipped ? skipped.trim() : 'Semua aplikasi sudah lolos uji atau sedang dicoba.')
      }
      await onRefresh()
    } catch {
      toast.error('Belum bisa dimulai. Coba lagi.')
    } finally {
      setTryingAll(false)
    }
  }

  const triggerAgentCalibration = (
    platform: MobileMcpPlatform,
    mod: CalibrationModuleDef,
  ) => {
    setPlatformOpenByDevice((prev) => ({ ...prev, [device.id]: platform }))
    setModuleOpenByPlatform((prev) => ({ ...prev, [`${device.id}:${platform}`]: mod.key }))
    const promptText = `Kalibrasi tombol ${DEVICE_PLATFORM_LABELS[platform]} (${mod.label}) pada perangkat "${displayName}" (${device.id}) melalui MCP livou-mobile.`
    copyWithToast(promptText, 'Perintah Kalibrasi Agent')
    void onQueueCheck(device.id)
  }

  const renderFlowPanel = (platform: MobileMcpPlatform, kind: MobileFlowKind) => (
    <DeviceFlowPanel
      key={`${device.id}:${kind}`}
      deviceId={device.id}
      displayName={displayName}
      platform={platform}
      platformLabel={DEVICE_PLATFORM_LABELS[platform]}
      kind={kind}
      lastJob={kind === 'upload_post' ? lastJobOf(platform, 'upload') : undefined}
      live={isLive}
      onChanged={onRefresh}
    />
  )

  const lastSyncedIso = checkMeta?.accountsCheckedAt ?? device.lastSeenAt
  const syncLabel = formatRelativeSyncedLabel(lastSyncedIso, now)

  return (
    <>
      <Sheet open={open} onOpenChange={handleOpenChange}>
        <SheetContent
          side="right"
          className="flex w-full flex-col gap-0 overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-xl"
        >
          <div className="flex w-full min-w-0 grow shrink-0 flex-col gap-6 px-5 pb-5">
            {/* Header */}
            <SheetHeader className="-mx-5 -mb-3 flex-row items-center justify-start gap-3">
              <div className="sr-only">
              <SheetTitle>{displayName}</SheetTitle>
              <SheetDescription>
                Pengaturan akun Combo 1 &amp; Combo 2, kalibrasi tombol aplikasi, dan spesifikasi
                Mobile Phone.
              </SheetDescription>
                </div>
              <PhoneBrandTile
                brand={getPhoneBrand(`${device.name} ${displayName}`)}
                online={isLive}
                size="default"
              />
              <div className="flex min-w-0 flex-col gap-0">
                {editingName ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      const trimmed = draftName.trim()
                      if (trimmed && trimmed !== displayName) {
                        onRenameDevice?.(device.id, trimmed)
                      }
                      setEditingName(false)
                    }}
                    className="flex items-center gap-2"
                  >
                    <Input
                      aria-label="Nama perangkat"
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      className="h-8 w-52 text-sm"
                      autoFocus
                    />
                    <Button type="submit" size="icon-xs" aria-label="Simpan nama">
                      <Check aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label="Batal"
                      onClick={() => {
                        setDraftName(displayName)
                        setEditingName(false)
                      }}
                    >
                      <X aria-hidden="true" />
                    </Button>
                  </form>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex min-w-0 items-center gap-1">
                      <h3 className="truncate text-lg leading-6 font-semibold tracking-tight text-foreground">
                        {displayName}
                      </h3>
                      {onRenameDevice && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label="Ganti nama Mobile Phone"
                          className="shrink-0 text-muted-foreground hover:text-foreground"
                          onClick={() => {
                            setDraftName(displayName)
                            setEditingName(true)
                          }}
                        >
                          <Pencil className="size-4" aria-hidden="true" />
                        </Button>
                      )}
                    </div>
                    <span
                      aria-hidden="true"
                      className="size-1 shrink-0 rounded-full bg-muted-foreground/40"
                    />
                    {isLive ? (
                      <ConnectedSyncText
                        syncLabel={formatRelativeSyncedLabel(device.lastSeenAt, now)}
                        isSyncing={checking || isCheckQueued}
                        align="start"
                      />
                    ) : (
                      <span className="text-xs leading-4 font-medium text-destructive">
                        Not connected
                      </span>
                    )}
                  </div>
                )}
                <p className="truncate text-sm leading-5 text-muted-foreground">Mobile Phone</p>
              </div>
            </SheetHeader>

            {/* Combo 1 & Combo 2 */}
            {([1, 2] as const).map((comboNum) => (
              <section key={comboNum} className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2 pr-4">
                  <h4 className="px-4 text-sm leading-5 font-medium text-muted-foreground">
                    Combo {comboNum}
                  </h4>
                  {comboNum === 1 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      disabled={checking || !isLive || mutatingKey !== null}
                      onClick={() => void onQueueCheck(device.id)}
                    >
                      <RefreshCw
                        className={cn('size-3', (checking || isCheckQueued) && 'animate-spin')}
                        aria-hidden="true"
                      />
                      {checking ? 'Memeriksa…' : 'Cek Ulang'}
                    </Button>
                  )}
                </div>

                <div className="flex flex-col gap-2">
                  {DEVICE_CARD_PLATFORMS.map((platform, idx) => {
                    const platformLabel = DEVICE_PLATFORM_LABELS[platform]
                    const slots = slotsByPlatform.get(platform) ?? []
                    const occupant = slots.find((s) => s.slotNumber === comboNum)
                    const state = stateByPlatform.get(platform)

                    const displayHandle = occupant
                      ? formatPlatformAccountName(occupant.accountUsername, platform)
                      : null

                    const brokenIssue = occupant
                      ? getBrokenDeviceSlotIssue(
                          {
                            deviceName: displayName,
                            slotNumber: comboNum,
                            sessionStatus: occupant.sessionStatus,
                            detectedHandle: occupant.detectedHandle,
                          },
                          platform,
                        )
                      : null

                    const isSlotConnected = Boolean(occupant) && !brokenIssue

                    const selectableAccounts = platformAccounts.filter(
                      (acc) =>
                        acc.platform === platform &&
                        (!acc.deviceId ||
                          (acc.deviceId === device.id && acc.slotNumber === comboNum)),
                    )

                    if (!isLive) {
                      return (
                        <div
                          key={platform}
                          className="flex min-h-10 min-w-0 items-center justify-between gap-3 rounded-full border border-border/60 bg-muted/30 px-4 py-2"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-3">
                            <PlatformLogoMark
                              platform={platform}
                              size="md"
                              className="rounded-full"
                            />
                            <span className="w-20 shrink-0 text-sm leading-5 font-medium text-foreground">
                              {platformLabel}
                            </span>
                            {displayHandle && (
                              <span className="min-w-0 truncate text-sm leading-5 text-muted-foreground">
                                {displayHandle}
                              </span>
                            )}
                          </div>
                          <span className="shrink-0 text-xs leading-4 text-muted-foreground">
                            —
                          </span>
                        </div>
                      )
                    }

                    return (
                      <DropdownMenu key={platform}>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            disabled={mutatingKey !== null}
                            aria-label={`Pilih akun ${platformLabel} untuk Combo ${comboNum}`}
                            className="group flex min-h-10 w-full min-w-0 items-center justify-between gap-3 rounded-full border border-border/60 bg-muted/30 px-4 py-2 text-left transition-[background-color,border-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:border-primary/40 hover:bg-muted/45 active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60"
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-3">
                              <PlatformLogoMark
                                platform={platform}
                                size="md"
                                className="rounded-full"
                              />
                              <span className="w-20 shrink-0 text-sm leading-5 font-medium text-foreground">
                                {platformLabel}
                              </span>
                              {displayHandle && (
                                <span className="min-w-0 truncate text-sm leading-5 text-info underline decoration-info/40 underline-offset-4">
                                  {displayHandle}
                                </span>
                              )}
                            </div>

                            <div className="flex shrink-0 items-center gap-2">
                              {isSlotConnected ? (
                                <ConnectedSyncText
                                  syncLabel={syncLabel}
                                  isSyncing={checking || isCheckQueued}
                                  stagger={idx + (comboNum - 1)}
                                />
                              ) : occupant ? (
                                <span className="shrink-0 text-xs leading-4 font-medium text-destructive">
                                  Not connected
                                </span>
                              ) : (
                                <span className="shrink-0 text-xs leading-4 text-muted-foreground">Pilih akun</span>
                              )}
                              <ChevronDown
                                aria-hidden="true"
                                className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] group-data-[state=open]:rotate-180"
                              />
                            </div>
                          </button>
                        </DropdownMenuTrigger>

                        <DropdownMenuContent align="end" className="min-w-64">
                          <DropdownMenuLabel className="px-2 py-1">
                            Pilih akun {platformLabel} · Combo {comboNum}
                          </DropdownMenuLabel>

                          {selectableAccounts.length === 0 ? (
                            <p className="px-2 py-2 text-xs leading-4 text-muted-foreground">
                              Belum ada akun {platformLabel} kosong di registry Account.
                            </p>
                          ) : (
                            <DropdownMenuRadioGroup
                              value={occupant?.accountId ?? ''}
                              onValueChange={(nextAccountId) =>
                                void selectComboAccount(
                                  platform,
                                  comboNum,
                                  nextAccountId,
                                  occupant,
                                )
                              }
                            >
                              {selectableAccounts.map((acc) => {
                                const handle = formatPlatformAccountName(acc.username, platform)
                                const matchesActive =
                                  state?.loginState === 'logged_in' &&
                                  doesDetectedHandleMatchAccount(state.activeHandle, acc)
                                return (
                                  <DropdownMenuRadioItem
                                    key={acc.accountId}
                                    value={acc.accountId}
                                    className="gap-2 px-2 py-2"
                                  >
                                    <span className="font-medium text-foreground">{handle}</span>
                                    <span className="truncate text-xs leading-4 text-muted-foreground">
                                      {matchesActive
                                        ? 'Aktif di perangkat'
                                        : (acc.persona ?? 'Terdaftar')}
                                    </span>
                                  </DropdownMenuRadioItem>
                                )
                              })}
                            </DropdownMenuRadioGroup>
                          )}

                          {occupant && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                variant="destructive"
                                className="px-2 py-2"
                                onSelect={() => {
                                  setUnassignError('')
                                  setUnassignTarget(occupant)
                                }}
                              >
                                Lepas tautan akun
                              </DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )
                  })}
                </div>
              </section>
            ))}

            {/* Section: Kalibrasi (2-level SmoothAccordion, 100% Agent-only, Calibrated / Perlu kalibrasi) */}
            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2 pr-4">
                <h4 className="px-4 text-sm leading-5 font-medium text-muted-foreground">Kalibrasi</h4>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!isLive || tryingAll}
                  onClick={() => void tryAllApps()}
                >
                  <PlayIcon data-icon="inline-start" aria-hidden="true" />
                  Coba semua aplikasi
                </Button>
              </div>

              <SmoothAccordion
                type="single"
                collapsible
                value={activePlatform}
                onValueChange={setActivePlatform}
              >
                {DEVICE_CARD_PLATFORMS.map((platform) => {
                  const modules = PLATFORM_CALIBRATION_MODULES[platform]
                  const platformOverrides = calibrationPlatforms?.[platform]
                  const state = stateByPlatform.get(platform)
                  const slots = slotsByPlatform.get(platform) ?? []
                  const accountCheckFailed = doesPlatformNeedCalibration(
                    platform,
                    platformStates,
                    platformSlots,
                  )
                  const platformNeedsCalibration = failingModule(platform) !== ''
                  const accountProven =
                    state?.loginState === 'logged_in' || slots.some((slot) => slot.sessionStatus === 'verified')
                  const platformProven = provenPlatforms.includes(platform)

                  return (
                    <SmoothAccordionItem key={platform} value={platform}>
                      <SmoothAccordionTrigger>
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <PlatformLogoMark
                            platform={platform}
                            size="md"
                            className="rounded-full"
                          />
                          <span className="w-20 shrink-0 text-sm leading-5 font-medium text-foreground">
                            {DEVICE_PLATFORM_LABELS[platform]}
                          </span>
                          <span className="hidden min-w-0 truncate text-xs leading-4 text-muted-foreground sm:inline">
                            {[
                              ...modules.map((m) => m.label),
                              ...(MOBILE_FLOW_TARGETS.some((flow) => flow.platform === platform && flow.kind === 'read_metrics')
                                ? ['Baca Performa']
                                : []),
                            ].join(' · ')}
                          </span>
                        </div>
                        <span
                          className={cn(
                            'shrink-0 text-xs leading-4 font-medium',
                            platformNeedsCalibration
                              ? 'text-destructive'
                              : platformProven
                                ? 'text-success'
                                : 'text-muted-foreground',
                          )}
                        >
                          {platformNeedsCalibration
                            ? 'Perlu kalibrasi'
                            : platformProven
                              ? 'Calibrated'
                              : 'Belum siap'}
                        </span>
                      </SmoothAccordionTrigger>

                      <SmoothAccordionContent>
                        <SmoothAccordion
                          type="single"
                          collapsible
                          value={getActiveModule(platform)}
                          onValueChange={(next) => setActiveModule(platform, next)}
                        >
                          {modules.map((mod) => {
                            if (moduleValue(platform, mod.key) !== mod.key) {
                              return renderFlowPanel(platform, 'upload_post')
                            }
                            const lastJob = lastJobOf(platform, mod.key)
                            const provenByJobs = MODULE_JOB_KINDS[mod.key] !== undefined
                            const status = provenByJobs
                              ? describePhoneJob(lastJob)
                              : accountProven
                                ? ({ label: 'Akun terbaca', tone: 'success' } as const)
                                : ({ label: 'Belum dicek', tone: 'muted' } as const)
                            const modHasError =
                              mod.key === 'account_switch' && accountCheckFailed

                            const historyEvents: Array<{
                              id: string
                              kind: 'error' | 'calibrated' | 'verified' | 'untried'
                              title: string
                              detail: string
                              timestampLabel: string
                            }> = []

                            if (modHasError) {
                              const errMsg =
                                state?.statusMessage ??
                                slots.find((s) => s.sessionStatus === 'error')?.statusMessage ??
                                'Patokan elemen layar berubah dan perlu dikalibrasi ulang via Agent AI.'
                              historyEvents.push({
                                id: `${platform}-${mod.key}-err`,
                                kind: 'error',
                                title: 'Deteksi tombol gagal',
                                detail: errMsg,
                                timestampLabel: formatRelativeSyncedLabel(
                                  state?.checkedAt ?? lastSyncedIso,
                                  now,
                                ),
                              })
                            }

                            const matchedRolePatterns = mod.roles.flatMap((roleKey) => {
                              const roleList =
                                platformOverrides?.roles?.[
                                  roleKey as keyof NonNullable<
                                    PlatformCalibrationOverrides['roles']
                                  >
                                ]
                              return Array.isArray(roleList) ? roleList : []
                            })

                            if (matchedRolePatterns.length > 0) {
                              historyEvents.push({
                                id: `${platform}-${mod.key}-custom`,
                                kind: 'calibrated',
                                title: 'Dikalibrasi via Agent AI',
                                detail: `${matchedRolePatterns.length} pola selector aktif${
                                  platformOverrides?.updatedBy
                                    ? ` oleh ${platformOverrides.updatedBy}`
                                    : ''
                                }.`,
                                timestampLabel: platformOverrides?.updatedAt
                                  ? formatWibTimestamp(platformOverrides.updatedAt)
                                  : 'Aktif',
                              })
                            }
                            if (provenByJobs && lastJob) {
                              const failed = status.tone === 'destructive' || status.tone === 'warning'
                              historyEvents.push({
                                id: `${platform}-${mod.key}-job`,
                                kind: failed ? 'error' : 'verified',
                                title: status.label,
                                detail: failed
                                  ? (lastJob.message ?? 'Pekerjaan terakhir belum selesai.')
                                  : `${mod.label} terakhir di HP ini selesai.`,
                                timestampLabel: formatWibTimestamp(lastJob.at),
                              })
                            } else if (status.tone === 'muted' && historyEvents.length === 0) {
                              historyEvents.push({
                                id: `${platform}-${mod.key}-untried`,
                                kind: 'untried',
                                title: `${status.label} di HP ini`,
                                detail: provenByJobs
                                  ? `Hasilnya muncul setelah ${mod.label} pertama dijalankan.`
                                  : 'Tekan Cek Ulang supaya akun yang aktif di HP ini diperiksa.',
                                timestampLabel: '',
                              })
                            } else if (!provenByJobs && !modHasError && matchedRolePatterns.length === 0) {
                              historyEvents.push({
                                id: `${platform}-${mod.key}-default`,
                                kind: 'verified',
                                title: 'Kamus selector terkalibrasi',
                                detail: `Patokan ${mod.label} pada ${DEVICE_PLATFORM_LABELS[platform]} berjalan normal.`,
                                timestampLabel: checkMeta?.accountsCheckedAt
                                  ? formatWibTimestamp(checkMeta.accountsCheckedAt)
                                  : 'Aktif',
                              })
                            }

                            return (
                              <SmoothAccordionItem
                                key={mod.key}
                                value={mod.key}
                                className={cn(
                                  'group/mod-item rounded-lg px-3',
                                  modHasError
                                    ? 'border-destructive/40 bg-destructive/5'
                                    : 'border-border bg-muted/15',
                                )}
                              >
                                {modHasError ? (
                                  <AccordionPrimitive.Header className="flex items-center gap-3">
                                    <AccordionPrimitive.Trigger
                                      data-slot="smooth-accordion-trigger"
                                      className="flex min-w-0 flex-1 flex-col gap-0 py-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    >
                                      <span className="text-sm leading-5 font-medium text-foreground">
                                        {mod.label}
                                      </span>
                                      <span className="text-xs leading-4 text-muted-foreground">
                                        {mod.stepsHint}
                                      </span>
                                    </AccordionPrimitive.Trigger>

                                    <Button
                                      type="button"
                                      size="xs"
                                      variant="default"
                                      className="shrink-0"
                                      disabled={!isLive || checking}
                                      onClick={() => triggerAgentCalibration(platform, mod)}
                                    >
                                      <Sparkles className="size-3" aria-hidden="true" />
                                      Kalibrasi via Agent
                                    </Button>

                                    <button
                                      type="button"
                                      tabIndex={-1}
                                      aria-hidden="true"
                                      onClick={() =>
                                        setActiveModule(
                                          platform,
                                          getActiveModule(platform) === mod.key ? '' : mod.key,
                                        )
                                      }
                                      className="flex size-4 shrink-0 items-center justify-center text-muted-foreground"
                                    >
                                      <ChevronDown className="size-4 transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] group-data-[state=open]/mod-item:rotate-180" />
                                    </button>
                                  </AccordionPrimitive.Header>
                                ) : (
                                  <SmoothAccordionTrigger>
                                    <div className="flex min-w-0 flex-1 flex-col gap-0">
                                      <span className="text-sm leading-5 font-medium text-foreground">
                                        {mod.label}
                                      </span>
                                      <span className="text-xs leading-4 text-muted-foreground">
                                        {mod.stepsHint}
                                      </span>
                                    </div>
                                    <span
                                      className={cn(
                                        'shrink-0 text-xs leading-4 font-medium',
                                        JOB_TONE_TEXT[status.tone],
                                      )}
                                    >
                                      {status.label}
                                    </span>
                                  </SmoothAccordionTrigger>
                                )}

                                <SmoothAccordionContent className="flex flex-col gap-3 border-t border-border/50 pt-3 pb-3">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs leading-4 font-medium text-muted-foreground">
                                      Riwayat Kalibrasi
                                    </span>
                                    <span className="text-xs leading-4 text-muted-foreground tabular-nums">
                                      {historyEvents.length} catatan
                                    </span>
                                  </div>

                                  <ol className="flex flex-col">
                                    {historyEvents.map((item, idx) => {
                                      const isLast = idx === historyEvents.length - 1
                                      return (
                                        <li key={item.id} className="flex gap-3">
                                          <div className="flex w-4 shrink-0 flex-col items-center">
                                            <span
                                              aria-hidden="true"
                                              className={cn(
                                                'mt-1 size-2 shrink-0 rounded-full',
                                                  item.kind === 'error'
                                                    ? 'bg-destructive'
                                                    : item.kind === 'verified'
                                                      ? 'bg-success'
                                                      : item.kind === 'untried'
                                                        ? 'bg-muted-foreground/50'
                                                        : 'bg-info',
                                              )}
                                            />
                                            {!isLast && (
                                              <span
                                                aria-hidden="true"
                                                className="mt-1 w-px flex-1 bg-border/70"
                                              />
                                            )}
                                          </div>
                                          <div
                                            className={cn(
                                              'flex min-w-0 flex-1 flex-col gap-1',
                                              !isLast && 'pb-3',
                                            )}
                                          >
                                            <div className="flex flex-wrap items-baseline justify-between gap-2">
                                              <span
                                                className={cn(
                                                  'text-xs leading-4 font-medium',
                                                  item.kind === 'error'
                                                    ? 'text-destructive'
                                                    : 'text-foreground',
                                                )}
                                              >
                                                {item.title}
                                              </span>
                                              <span className="shrink-0 text-xs leading-4 text-muted-foreground tabular-nums">
                                                {item.timestampLabel}
                                              </span>
                                            </div>
                                            <p className="text-xs leading-4 text-muted-foreground">
                                              {item.detail}
                                            </p>
                                          </div>
                                        </li>
                                      )
                                    })}
                                  </ol>
                                </SmoothAccordionContent>
                              </SmoothAccordionItem>
                            )
                          })}
                          {MOBILE_FLOW_TARGETS.filter(
                            (flow) => flow.platform === platform && flow.kind !== 'upload_post',
                          ).map((flow) => renderFlowPanel(platform, flow.kind))}
                        </SmoothAccordion>
                      </SmoothAccordionContent>
                    </SmoothAccordionItem>
                  )
                })}
              </SmoothAccordion>
            </section>

            {/* Section: Spesifikasi HP (NO Baterai row!) */}
            <section className="flex flex-col gap-3">
              <h4 className="px-4 text-sm leading-5 font-medium text-muted-foreground">Spesifikasi HP</h4>
              <div className="divide-y overflow-hidden rounded-[1.625rem] border bg-card dark:bg-muted/70 text-sm leading-5">
                <div className="flex items-center justify-between gap-4 px-4 py-3">
                  <span className="text-muted-foreground">Model</span>
                  <span className="font-medium text-foreground">{device.name}</span>
                </div>
                <div className="flex items-center justify-between gap-4 px-4 py-3">
                  <span className="text-muted-foreground">Layar Perangkat</span>
                  <span className="font-medium text-foreground">
                    {health?.screenLocked === null || health?.screenLocked === undefined
                      ? '—'
                      : health.screenLocked
                        ? 'Terkunci'
                        : 'Siap (Terbuka)'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4 px-4 py-3">
                  <span className="text-muted-foreground">Memori tersedia</span>
                  <span className="font-medium text-foreground tabular-nums">
                    {formatStorageMb(health?.freeStorageMb)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4 px-4 py-3">
                  <span className="text-muted-foreground">Akun Terakhir Dicek</span>
                  <span className="font-medium text-foreground tabular-nums">
                    {formatWibTimestamp(lastSyncedIso)}
                  </span>
                </div>
              </div>
            </section>

            {/* Bottom Putuskan */}
            {onHideDevice && (
              <div className="mt-auto pt-4">
                <Button
                  type="button"
                  variant="destructive"
                  className="h-12 w-full rounded-full text-base sm:text-[15px]"
                  onClick={() => setDisconnectOpen(true)}
                >
                  Putuskan
                </Button>
              </div>
            )}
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
            <AlertDialogTitle>Lepas akun dari Mobile Phone?</AlertDialogTitle>
            <AlertDialogDescription>
              {unassignTarget
                ? `Akun ${formatPlatformAccountName(
                    unassignTarget.accountUsername,
                    unassignTarget.platform,
                  )} (${DEVICE_PLATFORM_LABELS[unassignTarget.platform]}) akan dilepas dari Combo ${unassignTarget.slotNumber} di ${displayName}.`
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

      {onHideDevice && (
        <AlertDialog open={disconnectOpen} onOpenChange={setDisconnectOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Putuskan {displayName}?</AlertDialogTitle>
              <AlertDialogDescription>
                HP ini disembunyikan dari daftar. Kalau tercolok lagi ke PC, tombol Pakai lagi muncul
                di halaman Devices.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Batal</AlertDialogCancel>
              <Button
                type="button"
                variant="destructive"
                onClick={() => {
                  onHideDevice(device.id)
                  setDisconnectOpen(false)
                  onOpenChange(false)
                }}
              >
                Putuskan
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </>
  )
}
