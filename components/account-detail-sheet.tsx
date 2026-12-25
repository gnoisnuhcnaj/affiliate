'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  History,
  Pencil,
  RotateCcw,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertAction, AlertDescription } from '@/components/reui/alert'
import {
  Tabs as MotionTabs,
  TabsList as MotionTabsList,
  TabsTrigger as MotionTabsTrigger,
} from '@/components/motion/tabs'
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
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import type { AccountView, TikTokCartStatus } from '@/lib/api-accounts'
import { ACCOUNTS_API } from '@/lib/api-paths'
import { accountIdentityKey } from '@/lib/auto-schedule'
import {
  getBrokenDeviceSlotIssue,
  isDeviceSlotLive,
  isMobileMcpPlatform,
  type DeviceAccountSlotView,
  type DevicePlatformAccountSlotView,
  type WorkspaceDeviceAccountSlotsResponse,
} from '@/lib/device-slot-types'
import { cn } from '@/lib/utils'
import {
  ConnectedSyncText,
  PhoneBrandTile,
  PlatformLogoMark,
  copyWithToast,
  formatRelativeSyncedLabel,
  getPhoneBrand,
  maskKtpNumber,
} from './accounts-shared-ui'
import { AccountHistoryDialog } from './account-history-dialog'

interface PicOption {
  id: string
  name: string
}

interface InventoryDeviceItem {
  id: string
  name: string
  state: string
  lastSeenAt: string | null
  bridgeId: string
  bridgeName: string
}

interface ActiveInventoryDevice extends InventoryDeviceItem {
  displayName: string
  online: boolean
}

interface InventoryConnectionPayload {
  id: string
  name: string
  revokedAt: string | null
  devices?: Array<{
    id: string
    name: string
    state: string
    lastSeenAt: string | null
  }>
}

type ComboOccupancy =
  | { kind: 'current' }
  | { kind: 'other'; handle: string }
  | { kind: 'free' }

const DEVICE_CONNECTIONS_ENDPOINT = '/api/internal-inventory/connections'
const DEVICE_SLOTS_ENDPOINT = '/api/internal-inventory/device-slots'
const DEVICE_PREFS_ENDPOINT = '/api/internal-inventory/preferences'

const PASSWORD_FIELD = 'password'

const ACCOUNT_PLATFORM_DISPLAY: Record<string, string> = {
  tiktok: 'TikTok',
  shopee: 'Shopee',
  instagram: 'Instagram',
  facebook: 'Facebook',
  threads: 'Threads',
}

const VAULT_PLATFORM_ORDER = ['instagram', 'tiktok', 'shopee', 'facebook', 'threads'] as const
const CROSSPOST_PLATFORMS = new Set(['instagram', 'facebook', 'threads'])
const CART_PLATFORMS = new Set(['instagram', 'facebook', 'tiktok', 'shopee'])

const CART_STATUS_LABELS: Record<TikTokCartStatus, string> = {
  unreviewed: 'Tidak Aktif',
  not_ready: 'Tidak Aktif',
  ready: 'Aktif',
}

function toBinaryCartStatus(status: TikTokCartStatus): 'ready' | 'not_ready' {
  return status === 'ready' ? 'ready' : 'not_ready'
}

function getCartStatusHelper(platformKey: string, status: TikTokCartStatus): string {
  const active = status === 'ready'
  if (platformKey === 'tiktok') {
    return active
      ? 'Keranjang aktif. Unggahan organik masuk antrean Keranjang TikTok untuk dijadwalkan beberapa hari kemudian.'
      : 'Keranjang tidak aktif. Konten hanya di-upload organik dan tidak masuk suggestion atau jadwal Keranjang TikTok.'
  }
  return active
    ? 'Fitur keranjang aktif di akun ini dan dapat dipasang produk tanpa perlu menunggu verifikasi KTP.'
    : 'Fitur keranjang tidak aktif di akun ini. Konten hanya di-upload organik tanpa keranjang produk.'
}

export interface AccountCrossPostPref {
  instagramToFacebook: boolean
  instagramToThreads: boolean
}

export type AccountCrossPostPrefsMap = Record<string, AccountCrossPostPref>

export function normalizeAccountIdentity(username: string): string {
  return username.trim().replace(/^@+/, '').toLowerCase()
}

function platformSortRank(platform: string): number {
  const idx = VAULT_PLATFORM_ORDER.indexOf(
    platform.toLowerCase() as (typeof VAULT_PLATFORM_ORDER)[number],
  )
  return idx === -1 ? VAULT_PLATFORM_ORDER.length : idx
}

const dateFormat = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' })

function formatPlatformDisplay(platform: string): string {
  return ACCOUNT_PLATFORM_DISPLAY[platform.toLowerCase()] ?? platform
}

export function formatAccountHandle(username: string, platform: string): string {
  const trimmed = username.trim()
  if (!trimmed) return ''
  const lower = platform.toLowerCase()
  if (lower === 'facebook' && /\s/.test(trimmed) && !trimmed.startsWith('@')) {
    return trimmed
  }
  return trimmed.startsWith('@') ? trimmed : `@${trimmed}`
}

export interface AccountDetailSheetProps {
  account: AccountView | null
  open: boolean
  onOpenChange: (open: boolean) => void
  canEdit: boolean
  canManage: boolean
  canManageDevices: boolean
  deviceAliases?: Record<string, string>
  siblingAccounts?: AccountView[]
  onSelectAccount?: (account: AccountView) => void
  onCrossPostUpdated?: (identity: string, next: AccountCrossPostPref) => void
  onChanged: () => void
  onRevealPassword: (account: AccountView, mode: 'show' | 'copy') => void
  onOpenLinkTool: (account: AccountView) => void
  onOpenUnlinkTool: (account: AccountView) => void
  onJumpToDevice: (deviceId?: string) => void
}

export function AccountDetailSheet({
  account,
  open,
  onOpenChange,
  canEdit,
  canManage,
  canManageDevices,
  deviceAliases,
  siblingAccounts,
  onSelectAccount,
  onCrossPostUpdated,
  onChanged,
  onRevealPassword,
  onOpenLinkTool,
  onOpenUnlinkTool,
  onJumpToDevice,
}: AccountDetailSheetProps) {
  const [picMembers, setPicMembers] = useState<PicOption[]>([])
  const [historyOpenForId, setHistoryOpenForId] = useState<string | null>(null)

  const [editingUsername, setEditingUsername] = useState(false)
  const [draftUsername, setDraftUsername] = useState('')
  const [editingEmail, setEditingEmail] = useState(false)
  const [draftEmail, setDraftEmail] = useState('')
  const [editingSecret, setEditingSecret] = useState(false)
  const [draftSecret, setDraftSecret] = useState('')
  const [secretAttempted, setSecretAttempted] = useState(false)
  const [personaDraftByAccount, setPersonaDraftByAccount] = useState<Record<string, string>>({})
  const [groupNameDraftByAccount, setGroupNameDraftByAccount] = useState<Record<string, string>>({})
  const [editingKtp, setEditingKtp] = useState(false)
  const [draftKtpName, setDraftKtpName] = useState('')
  const [draftKtpNumber, setDraftKtpNumber] = useState('')
  const [ktpRevealed, setKtpRevealed] = useState(false)
  const [draftLimit, setDraftLimit] = useState('')
  const [editingLimit, setEditingLimit] = useState(false)
  const [limitAttempted, setLimitAttempted] = useState(false)
  const [savingField, setSavingField] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [crossPost, setCrossPost] = useState<{
    instagramToFacebook: boolean
    instagramToThreads: boolean
  }>({ instagramToFacebook: false, instagramToThreads: false })
  const [crossPostLoadedFor, setCrossPostLoadedFor] = useState<string | null>(null)
  const [crossPostErrorFor, setCrossPostErrorFor] = useState<{
    identity: string
    message: string
  } | null>(null)
  const [crossPostRetryTick, setCrossPostRetryTick] = useState(0)
  const [savingCrossPost, setSavingCrossPost] = useState(false)

  const [inventoryDevices, setInventoryDevices] = useState<InventoryDeviceItem[]>([])
  const [platformSlotsByDevice, setPlatformSlotsByDevice] = useState<
    Record<string, DevicePlatformAccountSlotView[]>
  >({})
  const [slotsByDevice, setSlotsByDevice] = useState<Record<string, DeviceAccountSlotView[]>>({})
  const [hiddenDeviceIds, setHiddenDeviceIds] = useState<string[]>([])
  const [fetchedDeviceAliases, setFetchedDeviceAliases] = useState<Record<string, string>>({})
  const [inventoryNow, setInventoryNow] = useState(0)
  const [deviceInventoryLoaded, setDeviceInventoryLoaded] = useState(false)
  const [deviceInventoryError, setDeviceInventoryError] = useState<string | null>(null)
  const [deviceSlotsWarning, setDeviceSlotsWarning] = useState<string | null>(null)
  const [deviceMenuOpen, setDeviceMenuOpen] = useState(false)
  const [savingDevice, setSavingDevice] = useState(false)
  const deviceInventoryReqIdRef = useRef(0)
  const deviceInventoryInFlightRef = useRef(false)
  const deviceInventoryLoadedAtRef = useRef(0)

  const normalizedAccountIdentity = account ? accountIdentityKey(account) : ''
  const normalizedPlatformKey = account?.platform?.toLowerCase() ?? ''
  const isCrossPostPlatform = CROSSPOST_PLATFORMS.has(normalizedPlatformKey)
  const canInlineDevicePicker =
    canManageDevices &&
    Boolean(account && !account.archivedAt) &&
    isMobileMcpPlatform(normalizedPlatformKey)
  const deviceInventoryLoading = !deviceInventoryLoaded && !deviceInventoryError
  const crossPostReady =
    Boolean(normalizedAccountIdentity) && crossPostLoadedFor === normalizedAccountIdentity
  const crossPostError =
    normalizedAccountIdentity && crossPostErrorFor?.identity === normalizedAccountIdentity
      ? crossPostErrorFor.message
      : null
  const crossPostLoading =
    Boolean(normalizedAccountIdentity) && !crossPostReady && !crossPostError

  const orderedSiblings = useMemo(() => {
    if (!account || !siblingAccounts || siblingAccounts.length === 0) return []
    const identity = accountIdentityKey(account)
    const byId = new Map<string, AccountView>()
    for (const candidate of siblingAccounts) {
      if (identity && accountIdentityKey(candidate) !== identity) continue
      byId.set(candidate.id, candidate)
    }
    if (!byId.has(account.id)) {
      byId.set(account.id, account)
    }
    return Array.from(byId.values()).sort((a, b) => {
      const rankDiff = platformSortRank(a.platform) - platformSortRank(b.platform)
      if (rankDiff !== 0) return rankDiff
      const archivedDiff = Number(Boolean(a.archivedAt)) - Number(Boolean(b.archivedAt))
      if (archivedDiff !== 0) return archivedDiff
      const platDiff = a.platform.localeCompare(b.platform)
      if (platDiff !== 0) return platDiff
      return a.id.localeCompare(b.id)
    })
  }, [account, siblingAccounts])

  const distinctSiblingPlatformCount = useMemo(
    () => new Set(orderedSiblings.map((item) => item.platform.toLowerCase())).size,
    [orderedSiblings],
  )

  const retryCrossPost = useCallback(() => {
    if (!normalizedAccountIdentity) return
    setCrossPostErrorFor((current) =>
      current?.identity === normalizedAccountIdentity ? null : current,
    )
    setCrossPostLoadedFor((current) =>
      current === normalizedAccountIdentity ? null : current,
    )
    setCrossPostRetryTick((tick) => tick + 1)
  }, [normalizedAccountIdentity])

  useEffect(() => {
    if (!open || !canEdit) return
    let cancelled = false
    fetch('/api/options?scope=accounts')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { members?: Array<{ id: string; name: string }> } | null) => {
        if (cancelled || !Array.isArray(data?.members)) return
        setPicMembers(data.members.map((m) => ({ id: m.id, name: m.name })))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [open, canEdit])

  useEffect(() => {
    if (!open || !isCrossPostPlatform || !normalizedAccountIdentity) return
    let cancelled = false
    const identity = normalizedAccountIdentity

    const loadCrossPost = async () => {
      try {
        const res = await fetch('/api/accounts/cross-post', { cache: 'no-store' })
        const data = (await res.json().catch(() => null)) as {
          prefs?: Record<string, { instagramToFacebook?: boolean; instagramToThreads?: boolean }>
          error?: string
        } | null
        if (cancelled) return
        if (!res.ok || !data || typeof data.prefs !== 'object' || data.prefs === null) {
          setCrossPostLoadedFor((current) => (current === identity ? null : current))
          setCrossPostErrorFor({
            identity,
            message: data?.error ?? 'Gagal memuat pengaturan cross-post Instagram.',
          })
          return
        }
        const entry = Object.hasOwn(data.prefs, identity) ? data.prefs[identity] : undefined
        setCrossPost({
          instagramToFacebook: Boolean(entry?.instagramToFacebook),
          instagramToThreads: Boolean(entry?.instagramToThreads),
        })
        setCrossPostErrorFor((current) => (current?.identity === identity ? null : current))
        setCrossPostLoadedFor(identity)
      } catch {
        if (cancelled) return
        setCrossPostLoadedFor((current) => (current === identity ? null : current))
        setCrossPostErrorFor({
          identity,
          message: 'Koneksi bermasalah saat memuat pengaturan cross-post.',
        })
      }
    }

    void loadCrossPost()
    return () => {
      cancelled = true
    }
  }, [open, isCrossPostPlatform, normalizedAccountIdentity, crossPostRetryTick])

  const loadDeviceInventory = useCallback(
    async (options?: { force?: boolean; silent?: boolean }) => {
      const force = options?.force ?? false
      const silent = options?.silent ?? false
      if (deviceInventoryInFlightRef.current && !force) return
      const reqId = ++deviceInventoryReqIdRef.current
      deviceInventoryInFlightRef.current = true

      try {
        const [connectionsRes, slotsRes, prefsRes] = await Promise.all([
          fetch(DEVICE_CONNECTIONS_ENDPOINT, { cache: 'no-store' }),
          fetch(DEVICE_SLOTS_ENDPOINT, { cache: 'no-store' }).catch(() => null),
          fetch(DEVICE_PREFS_ENDPOINT, { cache: 'no-store' }).catch(() => null),
        ])

        if (deviceInventoryReqIdRef.current !== reqId) return

        if (!connectionsRes.ok) {
          if (!silent) {
            setInventoryDevices([])
            setPlatformSlotsByDevice({})
            setSlotsByDevice({})
            setDeviceSlotsWarning(null)
            setDeviceInventoryLoaded(false)
            if (connectionsRes.status === 403) {
              setDeviceInventoryError('Tidak memiliki izin mengelola koneksi perangkat.')
            } else if (connectionsRes.status === 503) {
              setDeviceInventoryError('Koneksi perangkat sementara tidak tersedia.')
            } else {
              setDeviceInventoryError('Gagal memuat daftar perangkat.')
            }
          }
          return
        }

        const connJson = (await connectionsRes.json().catch(() => null)) as {
          connections?: InventoryConnectionPayload[]
        } | null
        if (deviceInventoryReqIdRef.current !== reqId) return

        const collected: InventoryDeviceItem[] = []
        const seenIds = new Set<string>()
        if (Array.isArray(connJson?.connections)) {
          for (const conn of connJson.connections) {
            if (!conn || conn.revokedAt) continue
            const devices = Array.isArray(conn.devices) ? conn.devices : []
            for (const dev of devices) {
              if (!dev || !dev.id || seenIds.has(dev.id)) continue
              seenIds.add(dev.id)
              collected.push({
                id: dev.id,
                name: dev.name,
                state: dev.state,
                lastSeenAt: dev.lastSeenAt ?? null,
                bridgeId: conn.id,
                bridgeName: conn.name,
              })
            }
          }
        }

        if (slotsRes?.ok) {
          const slotJson = (await slotsRes.json().catch(() => null)) as
            | Partial<WorkspaceDeviceAccountSlotsResponse>
            | null
          if (deviceInventoryReqIdRef.current !== reqId) return
          setPlatformSlotsByDevice(
            slotJson?.platformSlotsByDevice &&
              typeof slotJson.platformSlotsByDevice === 'object'
              ? slotJson.platformSlotsByDevice
              : {},
          )
          setSlotsByDevice(
            slotJson?.slotsByDevice && typeof slotJson.slotsByDevice === 'object'
              ? slotJson.slotsByDevice
              : {},
          )
          setDeviceSlotsWarning(null)
        } else {
          setPlatformSlotsByDevice({})
          setSlotsByDevice({})
          setDeviceSlotsWarning('Status slot belum termuat.')
        }

        if (prefsRes?.ok) {
          const prefJson = (await prefsRes.json().catch(() => null)) as {
            prefs?: {
              hiddenDeviceIds?: string[]
              deviceAliases?: Record<string, string>
            }
          } | null
          if (deviceInventoryReqIdRef.current !== reqId) return
          if (prefJson?.prefs && typeof prefJson.prefs === 'object') {
            setHiddenDeviceIds(
              Array.isArray(prefJson.prefs.hiddenDeviceIds)
                ? prefJson.prefs.hiddenDeviceIds
                : [],
            )
            setFetchedDeviceAliases(
              prefJson.prefs.deviceAliases && typeof prefJson.prefs.deviceAliases === 'object'
                ? prefJson.prefs.deviceAliases
                : {},
            )
          }
        }

        setInventoryDevices(collected)
        setInventoryNow(Date.now())
        setDeviceInventoryError(null)
        setDeviceInventoryLoaded(true)
        deviceInventoryLoadedAtRef.current = Date.now()
      } catch {
        if (deviceInventoryReqIdRef.current !== reqId) return
        if (!silent) {
          setInventoryDevices([])
          setPlatformSlotsByDevice({})
          setSlotsByDevice({})
          setDeviceSlotsWarning(null)
          setDeviceInventoryLoaded(false)
          setDeviceInventoryError('Koneksi bermasalah saat memuat daftar perangkat.')
        }
      } finally {
        if (deviceInventoryReqIdRef.current === reqId) {
          deviceInventoryInFlightRef.current = false
        }
      }
    },
    [],
  )

  useEffect(() => {
    if (!open || !canInlineDevicePicker) return
    void loadDeviceInventory()
    return () => {
      deviceInventoryReqIdRef.current += 1
      deviceInventoryInFlightRef.current = false
    }
  }, [open, canInlineDevicePicker, loadDeviceInventory])

  const activeDevices = useMemo<ActiveInventoryDevice[]>(() => {
    const hiddenSet = new Set(hiddenDeviceIds)
    return inventoryDevices
      .filter((dev) => !hiddenSet.has(dev.id))
      .map((dev) => ({
        ...dev,
        displayName:
          deviceAliases?.[dev.id]?.trim() || fetchedDeviceAliases[dev.id]?.trim() || dev.name,
        online: isDeviceSlotLive(
          { deviceState: dev.state, deviceLastSeenAt: dev.lastSeenAt },
          inventoryNow,
        ),
      }))
      .sort((a, b) => {
        if (a.online !== b.online) return a.online ? -1 : 1
        return a.displayName.localeCompare(b.displayName, 'id')
      })
  }, [inventoryDevices, hiddenDeviceIds, deviceAliases, fetchedDeviceAliases, inventoryNow])

  const handleDeviceMenuOpenChange = (nextOpen: boolean) => {
    setDeviceMenuOpen(nextOpen)
    if (!nextOpen) return
    const stale = Date.now() - deviceInventoryLoadedAtRef.current >= 2_000
    if (deviceInventoryError) {
      setDeviceInventoryError(null)
      setDeviceInventoryLoaded(false)
      void loadDeviceInventory({ force: true })
    } else if (!deviceInventoryLoaded) {
      void loadDeviceInventory()
    } else if (stale) {
      void loadDeviceInventory({ silent: true })
    }
  }

  const handleAssignDeviceSlot = async (
    targetDevice: ActiveInventoryDevice,
    targetSlot: 1 | 2,
  ) => {
    if (!account || savingDevice) return
    const currentSlot = account.deviceSlot ?? null
    if (
      currentSlot &&
      currentSlot.deviceId === targetDevice.id &&
      currentSlot.slotNumber === targetSlot
    ) {
      return
    }

    setSavingDevice(true)
    let detachedPreviousDevice = false
    try {
      if (currentSlot && currentSlot.deviceId !== targetDevice.id) {
        const unassignRes = await fetch(DEVICE_SLOTS_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'unassign_platform_account',
            accountId: account.id,
          }),
        })
        if (!unassignRes.ok) {
          const data = (await unassignRes.json().catch(() => null)) as { error?: string } | null
          toast.error(data?.error ?? 'Gagal melepas akun dari perangkat sebelumnya.')
          return
        }
        detachedPreviousDevice = true
      }

      const assignRes = await fetch(DEVICE_SLOTS_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'assign_platform_account',
          deviceId: targetDevice.id,
          accountId: account.id,
          slotNumber: targetSlot,
        }),
      })
      const assignData = (await assignRes.json().catch(() => null)) as { error?: string } | null
      if (!assignRes.ok) {
        toast.error(assignData?.error ?? 'Gagal menautkan akun ke perangkat.')
        if (detachedPreviousDevice) {
          onChanged()
          void loadDeviceInventory({ force: true, silent: true })
        }
        return
      }

      toast.success(`Akun ditautkan ke ${targetDevice.displayName} · Combo ${targetSlot}.`)
      void loadDeviceInventory({ force: true, silent: true })
      onChanged()
    } catch {
      toast.error('Gagal menautkan akun ke perangkat.')
      if (detachedPreviousDevice) {
        onChanged()
        void loadDeviceInventory({ force: true, silent: true })
      }
    } finally {
      setSavingDevice(false)
    }
  }

  const handleUnassignDeviceSlot = async () => {
    if (!account || !account.deviceSlot || savingDevice) return
    setSavingDevice(true)
    try {
      const res = await fetch(DEVICE_SLOTS_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'unassign_platform_account',
          accountId: account.id,
        }),
      })
      const data = (await res.json().catch(() => null)) as { error?: string } | null
      if (!res.ok) {
        toast.error(data?.error ?? 'Gagal melepas akun dari perangkat.')
        return
      }
      toast.success('Akun dilepas dari perangkat')
      void loadDeviceInventory({ force: true, silent: true })
      onChanged()
    } catch {
      toast.error('Gagal melepas akun dari perangkat.')
    } finally {
      setSavingDevice(false)
    }
  }

  const toggleCrossPost = async (
    patch: Partial<AccountCrossPostPref>,
  ) => {
    if (!normalizedAccountIdentity || !crossPostReady || crossPostError) return
    const previous = crossPost
    const next: AccountCrossPostPref = { ...previous, ...patch }
    setCrossPost(next)
    setSavingCrossPost(true)
    try {
      const res = await fetch('/api/accounts/cross-post', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identity: normalizedAccountIdentity,
          ...next,
        }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null
        setCrossPost(previous)
        toast.error(data?.error ?? 'Gagal menyimpan pengaturan cross-post')
        return
      }
      onCrossPostUpdated?.(normalizedAccountIdentity, next)
      toast.success('Pengaturan cross-post Instagram disimpan.')
    } catch {
      setCrossPost(previous)
      toast.error('Gagal menyimpan pengaturan cross-post')
    } finally {
      setSavingCrossPost(false)
    }
  }

  const patchAccount = async (
    payload: Record<string, unknown>,
    successMessage: string,
  ): Promise<boolean> => {
    if (!account) return false
    setSavingField(true)
    try {
      const res = await fetch(`${ACCOUNTS_API}/${account.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = (await res.json().catch(() => null)) as { error?: string } | null
      if (!res.ok) {
        toast.error(data?.error ?? 'Gagal menyimpan perubahan akun')
        return false
      }
      toast.success(successMessage)
      onChanged()
      return true
    } catch {
      toast.error('Gagal menyimpan perubahan akun')
      return false
    } finally {
      setSavingField(false)
    }
  }

  const handleArchive = async () => {
    if (!account || !canManage) return
    setSavingField(true)
    try {
      const res = await fetch(`${ACCOUNTS_API}/${account.id}/archive`, { method: 'POST' })
      const data = (await res.json().catch(() => null)) as { error?: string } | null
      if (!res.ok) {
        toast.error(data?.error ?? 'Gagal mengarsipkan akun')
        return
      }
      toast.success('Akun diarsipkan — riwayatnya tetap tersimpan')
      setArchiveOpen(false)
      setHistoryOpenForId(null)
      onOpenChange(false)
      onChanged()
    } catch {
      toast.error('Gagal mengarsipkan akun')
    } finally {
      setSavingField(false)
    }
  }

  const handleRestore = async () => {
    if (!account || !canManage) return
    setSavingField(true)
    try {
      const res = await fetch(`${ACCOUNTS_API}/${account.id}/restore`, { method: 'POST' })
      const data = (await res.json().catch(() => null)) as { error?: string } | null
      if (!res.ok) {
        toast.error(data?.error ?? 'Gagal memulihkan akun')
        return
      }
      toast.success('Akun dipulihkan')
      setHistoryOpenForId(null)
      onOpenChange(false)
      onChanged()
    } catch {
      toast.error('Gagal memulihkan akun')
    } finally {
      setSavingField(false)
    }
  }

  const resetInlineEditors = useCallback(() => {
    setEditingUsername(false)
    setEditingEmail(false)
    setEditingSecret(false)
    setDraftSecret('')
    setSecretAttempted(false)
    setEditingKtp(false)
    setKtpRevealed(false)
    setEditingLimit(false)
    setLimitAttempted(false)
    setArchiveOpen(false)
    setHistoryOpenForId(null)
    setDeviceMenuOpen(false)
  }, [])

  const handleSheetOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      resetInlineEditors()
      setDeviceInventoryLoaded(false)
      setDeviceInventoryError(null)
      setDeviceSlotsWarning(null)
    }
    onOpenChange(nextOpen)
  }

  if (!account) {
    return <Sheet open={open} onOpenChange={handleSheetOpenChange} />
  }

  const draftPersona =
    account.id in personaDraftByAccount
      ? personaDraftByAccount[account.id]
      : (account.persona ?? '')
  const setDraftPersona = (nextVal: string) => {
    setPersonaDraftByAccount((prev) => ({ ...prev, [account.id]: nextVal }))
  }
  const draftGroupName =
    account.id in groupNameDraftByAccount
      ? groupNameDraftByAccount[account.id]
      : (account.groupName ?? '')
  const setDraftGroupName = (nextVal: string) => {
    setGroupNameDraftByAccount((prev) => ({ ...prev, [account.id]: nextVal }))
  }
  const historyOpen = Boolean(open && historyOpenForId === account.id)

  const isArchived = Boolean(account.archivedAt)
  const platformKey = account.platform.toLowerCase()
  const isAffiliatePlatform = platformKey === 'tiktok' || platformKey === 'shopee'
  const isCartPlatform = CART_PLATFORMS.has(platformKey)
  const slot = account.deviceSlot ?? null
  const slotDeviceDisplayName = slot
    ? (deviceAliases?.[slot.deviceId]?.trim() ||
        fetchedDeviceAliases[slot.deviceId]?.trim() ||
        slot.deviceName)
    : null
  const slotLive = slot ? isDeviceSlotLive(slot) : false
  const slotBroken = slot ? getBrokenDeviceSlotIssue(slot, account.platform) !== null : false
  const slotConnected = slotLive && !slotBroken

  const getComboOccupancy = (deviceId: string, comboNum: 1 | 2): ComboOccupancy => {
    const platformOccupant = (platformSlotsByDevice[deviceId] ?? []).find(
      (entry) =>
        !entry.bridgeRevoked &&
        entry.platform === platformKey &&
        entry.slotNumber === comboNum,
    )
    if (platformOccupant) {
      if (platformOccupant.accountId === account.id) {
        return { kind: 'current' }
      }
      return {
        kind: 'other',
        handle: formatAccountHandle(platformOccupant.accountUsername, platformKey),
      }
    }

    const legacyOccupant = (slotsByDevice[deviceId] ?? []).find(
      (entry) =>
        !entry.bridgeRevoked &&
        entry.slotNumber === comboNum &&
        entry.platforms.some((p) => p.toLowerCase() === platformKey),
    )
    if (legacyOccupant) {
      const matchesCurrent =
        legacyOccupant.accountIds.includes(account.id) ||
        (slot?.deviceId === deviceId && slot.slotNumber === comboNum)
      if (matchesCurrent) {
        return { kind: 'current' }
      }
      return {
        kind: 'other',
        handle: formatAccountHandle(legacyOccupant.identityUsername, platformKey),
      }
    }

    if (slot?.deviceId === deviceId && slot.slotNumber === comboNum) {
      return { kind: 'current' }
    }

    return { kind: 'free' }
  }

  const automateEngineFull = account.automateToolAccountId
    ? account.automateTool === 'buffer'
      ? `Buffer${account.bufferOrganizationName ? ` — ${account.bufferOrganizationName}` : ''}`
      : 'PostNify'
    : null

  const invalidLimit =
    draftLimit.trim() !== '' &&
    (!Number.isInteger(Number(draftLimit)) || Number(draftLimit) < 0)

  return (
    <>
      <Sheet open={open} onOpenChange={handleSheetOpenChange}>
        <SheetContent
          side="right"
          className="flex w-full flex-col gap-0 overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-xl"
        >
          <div className="flex w-full min-w-0 grow shrink-0 flex-col gap-6 px-5 pb-5">
            {/* Header */}
            <SheetHeader className="-mx-5 -mb-3 flex-row items-center justify-start gap-3">
              <div className="sr-only">
              <SheetTitle>{formatAccountHandle(account.username, account.platform)}</SheetTitle>
              <SheetDescription>
                Detail koneksi perangkat, Automate Tools, profil operasional, dan riwayat akun.
              </SheetDescription>
                </div>
              <PlatformLogoMark platform={account.platform} size="lg" className="rounded-full" />
              <div className="flex min-w-0 flex-col gap-0">
                {editingUsername ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      const trimmed = draftUsername.trim()
                      if (!trimmed || trimmed === account.username) {
                        setDraftUsername(account.username)
                        setEditingUsername(false)
                        return
                      }
                      void patchAccount(
                        { username: trimmed },
                        `Username diperbarui menjadi ${trimmed}.`,
                      ).then((ok) => {
                        if (ok) setEditingUsername(false)
                      })
                    }}
                    className="flex items-center gap-2"
                  >
                    <Input
                      aria-label="Username akun"
                      value={draftUsername}
                      disabled={savingField}
                      onChange={(e) => setDraftUsername(e.target.value)}
                      className="h-8 w-52 text-sm"
                      autoFocus
                    />
                    <Button
                      type="submit"
                      size="icon-xs"
                      disabled={savingField}
                      aria-label="Simpan username"
                    >
                      <Check aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label="Batal"
                      onClick={() => {
                        setDraftUsername(account.username)
                        setEditingUsername(false)
                      }}
                    >
                      <X aria-hidden="true" />
                    </Button>
                  </form>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex min-w-0 items-center gap-1">
                      <h3 className="truncate text-lg leading-6 font-semibold tracking-tight text-foreground">
                        {formatAccountHandle(account.username, account.platform)}
                      </h3>
                      {canEdit && !isArchived && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label="Edit username"
                          className="shrink-0 text-muted-foreground hover:text-foreground"
                          onClick={() => {
                            setDraftUsername(account.username)
                            setEditingUsername(true)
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
                    <span
                      className={cn(
                        'text-xs leading-4 font-medium',
                        isArchived
                          ? 'text-muted-foreground'
                          : account.status === 'active'
                            ? 'text-success'
                            : 'text-muted-foreground',
                      )}
                    >
                      {isArchived ? 'Arsip' : account.status === 'active' ? 'Active' : 'Paused'}
                    </span>
                  </div>
                )}
                <p className="truncate text-sm leading-5 text-muted-foreground">
                  {formatPlatformDisplay(account.platform)} Account · Dibuat{' '}
                  {dateFormat.format(new Date(account.createdAt))}
                </p>
              </div>
            </SheetHeader>

            {/* Account Vault Platform Switcher */}
            {distinctSiblingPlatformCount >= 2 && (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs leading-4 font-medium text-muted-foreground">
                    Platform akun ini
                  </span>
                  <span className="text-xs leading-4 text-muted-foreground tabular-nums">
                    {distinctSiblingPlatformCount} platform
                  </span>
                </div>
                <div className="max-w-full min-w-0 overflow-x-auto">
                  <MotionTabs
                    variant="pill"
                    value={account.id}
                    onValueChange={(nextId) => {
                      const target = orderedSiblings.find((item) => item.id === nextId)
                      if (!target || target.id === account.id) return
                      resetInlineEditors()
                      onSelectAccount?.(target)
                    }}
                    className="max-w-full min-w-0"
                  >
                    <MotionTabsList
                      aria-label="Pindah platform untuk username ini"
                      className="border border-border/60 bg-muted/45"
                    >
                      {orderedSiblings.map((sib) => (
                        <MotionTabsTrigger
                          key={sib.id}
                          value={sib.id}
                          icon={
                            <span className="inline-flex size-4 items-center justify-center rounded-full bg-background p-0.5">
                              <PlatformLogoMark platform={sib.platform} size="xs" className="size-3" />
                            </span>
                          }
                          className="px-2.5 py-1 text-xs leading-4"
                        >
                          {formatPlatformDisplay(sib.platform)}
                          {sib.archivedAt ? ' (Arsip)' : ''}
                        </MotionTabsTrigger>
                      ))}
                    </MotionTabsList>
                  </MotionTabs>
                </div>
              </div>
            )}

            {/* Section 1: Koneksi */}
            <section className="flex flex-col gap-3">
              <h4 className="px-4 text-sm leading-5 font-medium text-muted-foreground">Koneksi</h4>
              <div className="flex flex-col gap-2">
                {platformKey === 'threads' && !slot ? (
                  <div className="flex min-h-10 min-w-0 items-center justify-between gap-3 rounded-full border border-border/60 bg-muted/30 px-4 py-2">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="w-28 shrink-0 text-sm leading-5 font-medium text-foreground">
                        Devices
                      </span>
                      <span className="truncate text-sm leading-5 text-muted-foreground">
                        Server Auto Comment
                      </span>
                    </div>
                    <span className="shrink-0 text-xs leading-4 font-medium text-success">
                      Connected
                    </span>
                  </div>
                ) : canInlineDevicePicker ? (
                  <DropdownMenu open={deviceMenuOpen} onOpenChange={handleDeviceMenuOpenChange}>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        disabled={savingDevice}
                        aria-label="Pilih perangkat Mobile Phone & Combo"
                        className="group flex min-h-10 w-full min-w-0 items-center justify-between gap-3 rounded-full border border-border/60 bg-muted/30 px-4 py-2 text-left transition-[background-color,border-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:border-primary/40 hover:bg-muted/45 active:scale-[0.99] disabled:pointer-events-none disabled:opacity-60"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <span className="w-28 shrink-0 text-sm leading-5 font-medium text-foreground">
                            Devices
                          </span>
                          {slot ? (
                            <>
                              <PhoneBrandTile
                                brand={getPhoneBrand(
                                  `${slot.deviceName} ${slotDeviceDisplayName ?? ''}`,
                                )}
                                online={slotLive}
                                size="xs"
                              />
                              <span className="min-w-0 truncate text-sm leading-5 text-foreground">
                                {slotDeviceDisplayName} · Combo {slot.slotNumber}
                              </span>
                            </>
                          ) : (
                            <span className="min-w-0 truncate text-sm leading-5 text-muted-foreground">
                              Belum tertaut di Mobile Phone
                            </span>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span
                            className={cn(
                              'text-xs leading-4 font-medium',
                              savingDevice
                                ? 'text-muted-foreground'
                                : slot && slotConnected
                                  ? 'text-success'
                                  : 'text-destructive',
                            )}
                          >
                            {savingDevice
                              ? 'Menyimpan…'
                              : slot && slotConnected
                                ? 'Connected'
                                : 'Not connected'}
                          </span>
                          <ChevronDown
                            aria-hidden="true"
                            className="size-4 text-muted-foreground transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] group-data-[state=open]:rotate-180"
                          />
                        </div>
                      </button>
                    </DropdownMenuTrigger>

                    <DropdownMenuContent
                      align="end"
                      className="max-h-80 min-w-72 overflow-y-auto"
                    >
                      <DropdownMenuLabel className="px-2 py-1">
                        Pilih Perangkat &amp; Combo
                      </DropdownMenuLabel>

                      {deviceInventoryLoading ? (
                        <div
                          className="flex flex-col gap-1.5 px-2 py-2"
                          aria-label="Memuat daftar perangkat"
                        >
                          <Skeleton className="h-4 w-32" />
                          <Skeleton className="h-7 w-full" />
                          <Skeleton className="h-7 w-full" />
                        </div>
                      ) : deviceInventoryError ? (
                        <div className="flex flex-col gap-2 px-2 py-2.5">
                          <p className="text-xs leading-4 text-destructive">
                            {deviceInventoryError}
                          </p>
                          <div>
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              onClick={() => {
                                setDeviceInventoryError(null)
                                setDeviceInventoryLoaded(false)
                                void loadDeviceInventory({ force: true })
                              }}
                            >
                              Coba lagi
                            </Button>
                          </div>
                        </div>
                      ) : activeDevices.length === 0 ? (
                        <p className="px-2 py-3 text-center text-xs leading-4 text-muted-foreground">
                          Belum ada HP terhubung
                        </p>
                      ) : (
                        <>
                          {deviceSlotsWarning && (
                            <div className="flex items-center justify-between gap-2 px-2 py-1 text-xs leading-4 text-muted-foreground">
                              <span>{deviceSlotsWarning}</span>
                              <Button
                                type="button"
                                size="xs"
                                variant="ghost"
                                className="h-6 px-1.5 text-xs"
                                onClick={() => void loadDeviceInventory({ force: true })}
                              >
                                Coba lagi
                              </Button>
                            </div>
                          )}
                          {activeDevices.map((device, idx) => (
                            <DropdownMenuGroup key={device.id}>
                              {idx > 0 && <DropdownMenuSeparator />}
                              <DropdownMenuLabel className="flex items-center justify-between gap-2 px-2 py-1.5 text-foreground">
                                <div className="flex min-w-0 items-center gap-2">
                                  <PhoneBrandTile
                                    brand={getPhoneBrand(`${device.name} ${device.displayName}`)}
                                    online={device.online}
                                    size="xs"
                                  />
                                  <span className="truncate text-xs leading-4 font-semibold text-foreground">
                                    {device.displayName}
                                  </span>
                                </div>
                                <span
                                  className={cn(
                                    'shrink-0 text-[11px] leading-4 font-medium',
                                    device.online ? 'text-success' : 'text-muted-foreground',
                                  )}
                                >
                                  {device.online ? 'Online' : 'Offline'}
                                </span>
                              </DropdownMenuLabel>
                              {([1, 2] as const).map((comboNum) => {
                                const occupancy = getComboOccupancy(device.id, comboNum)
                                const isCurrent = occupancy.kind === 'current'
                                const isOther = occupancy.kind === 'other'
                                return (
                                  <DropdownMenuItem
                                    key={`${device.id}:combo-${comboNum}`}
                                    disabled={savingDevice || isOther}
                                    aria-label={`${device.displayName} Combo ${comboNum} — ${
                                      isCurrent
                                        ? 'Sedang dipakai'
                                        : isOther
                                          ? `Terisi ${occupancy.handle}`
                                          : 'Kosong'
                                    }`}
                                    className="flex items-center justify-between gap-3 px-2 py-2 pl-4"
                                    onSelect={() => {
                                      if (isCurrent || isOther || savingDevice) return
                                      void handleAssignDeviceSlot(device, comboNum)
                                    }}
                                  >
                                    <div className="flex min-w-0 items-center gap-2">
                                      <span className="inline-flex size-4 shrink-0 items-center justify-center">
                                        {isCurrent && (
                                          <Check
                                            className="size-3.5 text-primary"
                                            aria-hidden="true"
                                          />
                                        )}
                                      </span>
                                      <span
                                        className={cn(
                                          'text-sm leading-5',
                                          isCurrent && 'font-medium',
                                        )}
                                      >
                                        Combo {comboNum}
                                      </span>
                                    </div>
                                    {isCurrent ? (
                                      <span className="shrink-0 text-xs leading-4 font-medium text-primary">
                                        Sedang dipakai
                                      </span>
                                    ) : isOther ? (
                                      <span className="max-w-44 truncate text-xs leading-4 text-muted-foreground">
                                        Terisi {occupancy.handle}
                                      </span>
                                    ) : (
                                      <span className="shrink-0 text-xs leading-4 text-muted-foreground">
                                        Kosong
                                      </span>
                                    )}
                                  </DropdownMenuItem>
                                )
                              })}
                            </DropdownMenuGroup>
                          ))}
                        </>
                      )}

                      <DropdownMenuSeparator />
                      {slot && (
                        <DropdownMenuItem
                          variant="destructive"
                          disabled={savingDevice}
                          className="px-2 py-2"
                          onSelect={() => {
                            if (savingDevice) return
                            void handleUnassignDeviceSlot()
                          }}
                        >
                          Lepas dari perangkat
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem
                        disabled={savingDevice}
                        className="px-2 py-2"
                        onSelect={() => {
                          handleSheetOpenChange(false)
                          onJumpToDevice(slot?.deviceId)
                        }}
                      >
                        Kelola di tab Devices
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : slot ? (
                  <div className="flex min-h-10 min-w-0 items-center justify-between gap-3 rounded-full border border-border/60 bg-muted/30 px-4 py-2">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <span className="w-28 shrink-0 text-sm leading-5 font-medium text-foreground">
                        Devices
                      </span>
                      <PhoneBrandTile
                        brand={getPhoneBrand(`${slot.deviceName} ${slotDeviceDisplayName ?? ''}`)}
                        online={slotLive}
                        size="xs"
                      />
                      <span className="min-w-0 truncate text-sm leading-5 text-foreground">
                        {slotDeviceDisplayName} · Combo {slot.slotNumber}
                      </span>
                    </div>
                    <span
                      className={cn(
                        'shrink-0 text-xs leading-4 font-medium',
                        slotConnected ? 'text-success' : 'text-destructive',
                      )}
                    >
                      {slotConnected ? 'Connected' : 'Not connected'}
                    </span>
                  </div>
                ) : (
                  <div className="flex min-h-10 min-w-0 items-center justify-between gap-3 rounded-full border border-border/60 bg-muted/30 px-4 py-2">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="w-28 shrink-0 text-sm leading-5 font-medium text-foreground">
                        Devices
                      </span>
                      <span className="truncate text-sm leading-5 text-muted-foreground">
                        Belum tertaut di Mobile Phone
                      </span>
                    </div>
                    <span className="shrink-0 text-xs leading-4 font-medium text-destructive">
                      Not connected
                    </span>
                  </div>
                )}

                {/* Pill 2: Automate Tools */}
                {canManage && !isArchived ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        aria-label="Pilih koneksi Automate Tools"
                        className="group flex min-h-10 w-full min-w-0 items-center justify-between gap-3 rounded-full border border-border/60 bg-muted/30 px-4 py-2 text-left transition-[background-color,border-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:border-primary/40 hover:bg-muted/45 active:scale-[0.99]"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <span className="w-28 shrink-0 text-sm leading-5 font-medium text-foreground">
                            Automate Tools
                          </span>
                          {automateEngineFull && (
                            <span className="min-w-0 truncate text-sm leading-5 text-foreground">
                              {automateEngineFull}
                            </span>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          {!account.automateToolAccountId ? (
                            <span className="text-xs leading-4 font-medium text-muted-foreground">
                              Not connected
                            </span>
                          ) : account.automateToolStatus === 'connected' ? (
                            <ConnectedSyncText
                              syncLabel={formatRelativeSyncedLabel(account.automateToolCheckedAt)}
                              align="start"
                            />
                          ) : account.automateToolStatus === 'broken' ? (
                            <span className="text-xs leading-4 font-medium text-destructive">
                              Error
                            </span>
                          ) : (
                            <span className="text-xs leading-4 font-medium text-muted-foreground">
                              Belum Cek
                            </span>
                          )}
                          <ChevronDown
                            aria-hidden="true"
                            className="size-4 text-muted-foreground transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] group-data-[state=open]:rotate-180"
                          />
                        </div>
                      </button>
                    </DropdownMenuTrigger>

                    <DropdownMenuContent align="end" className="min-w-64">
                      <DropdownMenuLabel className="px-2 py-1">
                        Koneksi Automate Tools
                      </DropdownMenuLabel>
                      <DropdownMenuItem
                        className="px-2 py-2"
                        onSelect={() => onOpenLinkTool(account)}
                      >
                        {account.automateToolAccountId
                          ? 'Ganti akun Automate Tools…'
                          : 'Sambungkan ke Automate Tools…'}
                      </DropdownMenuItem>

                      {account.automateToolAccountId && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            variant="destructive"
                            className="px-2 py-2"
                            onSelect={() => onOpenUnlinkTool(account)}
                          >
                            Lepas dari Automate Tools
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : (
                  <div className="flex min-h-10 min-w-0 items-center justify-between gap-3 rounded-full border border-border/60 bg-muted/30 px-4 py-2">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <span className="w-28 shrink-0 text-sm leading-5 font-medium text-foreground">
                        Automate Tools
                      </span>
                      {automateEngineFull && (
                        <span className="min-w-0 truncate text-sm leading-5 text-foreground">
                          {automateEngineFull}
                        </span>
                      )}
                    </div>
                    {!account.automateToolAccountId ? (
                      <span className="shrink-0 text-xs leading-4 text-muted-foreground">
                        Not connected
                      </span>
                    ) : account.automateToolStatus === 'connected' ? (
                      <ConnectedSyncText
                        syncLabel={formatRelativeSyncedLabel(account.automateToolCheckedAt)}
                        align="start"
                      />
                    ) : account.automateToolStatus === 'broken' ? (
                      <span className="shrink-0 text-xs leading-4 font-medium text-destructive">
                        Error
                      </span>
                    ) : (
                      <span className="shrink-0 text-xs leading-4 text-muted-foreground">
                        Belum Cek
                      </span>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* Section 2: Profil & Operasional */}
            <section className="flex flex-col gap-3">
              <h4 className="px-4 text-sm leading-5 font-medium text-muted-foreground">
                Profil &amp; Operasional
              </h4>
              <div className="divide-y overflow-hidden rounded-[1.625rem] border bg-card dark:bg-muted/70">
                <div className="flex items-center justify-between gap-4 px-4 py-3">
                  <div className="flex min-w-0 flex-1 flex-col gap-0">
                    <span className="text-sm leading-5 font-medium text-foreground">
                      Status Akun
                    </span>
                    <span className="text-xs leading-4 text-muted-foreground">
                      Nonaktifkan sementara jika akun sedang masa jeda/rotasi.
                    </span>
                  </div>
                  <Switch
                    aria-label="Status akun aktif"
                    disabled={!canEdit || isArchived || savingField}
                    checked={!isArchived && account.status === 'active'}
                    onCheckedChange={(checked) =>
                      void patchAccount(
                        { status: checked ? 'active' : 'paused' },
                        `Status diubah menjadi ${checked ? 'Active' : 'Paused'}.`,
                      )
                    }
                  />
                </div>

                <div className="flex items-center justify-between gap-4 px-4 py-3">
                  <span className="text-sm leading-5 font-medium text-foreground">PIC</span>
                  {canEdit && !isArchived ? (
                    <Select
                      value={account.picMemberId ?? '__none__'}
                      disabled={savingField}
                      onValueChange={(next) =>
                        void patchAccount(
                          { picMemberId: next === '__none__' ? '' : next },
                          'PIC akun diperbarui.',
                        )
                      }
                    >
                      <SelectTrigger aria-label="Pilih PIC" className="h-9 w-44 shrink-0 justify-end border-0 bg-transparent pr-0 text-sm shadow-none dark:bg-transparent">
                        <SelectValue placeholder={account.pic ?? 'Belum ditentukan'} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">Belum ditentukan</SelectItem>
                        {picMembers.map((m) => (
                          <SelectItem key={m.id} value={m.id}>
                            {m.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <span className="text-sm leading-5 font-medium text-foreground">
                      {account.pic ?? '—'}
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between gap-4 px-4 py-3">
                  <span className="shrink-0 text-sm leading-5 font-medium text-foreground">
                    Persona
                  </span>
                  {canEdit && !isArchived ? (
                    <Input
                      aria-label="Persona akun"
                      disabled={savingField}
                      value={draftPersona}
                      onChange={(e) => setDraftPersona(e.target.value)}
                      onBlur={() => {
                        const trimmed = draftPersona.trim()
                        if (trimmed !== (account.persona ?? '')) {
                          void patchAccount(
                            { persona: trimmed || null },
                            'Persona akun diperbarui.',
                          )
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.currentTarget.blur()
                        }
                      }}
                      placeholder="Contoh: Beauty & Daily"
                      className="h-9 max-w-56 border-0 bg-transparent px-0 text-right text-sm shadow-none dark:bg-transparent"
                    />
                  ) : (
                    <span className="truncate text-sm leading-5 text-foreground">
                      {account.persona ?? '—'}
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between gap-4 px-4 py-3">
                  <div className="flex min-w-0 flex-col gap-0">
                    <span className="shrink-0 text-sm leading-5 font-medium text-foreground">
                      Nama Akun (Grup)
                    </span>
                    <span className="text-xs leading-4 text-muted-foreground">
                      Gabungkan platform yang beda username dalam 1 kartu.
                    </span>
                  </div>
                  {canEdit && !isArchived ? (
                    <Input
                      aria-label="Nama Akun (Grup)"
                      value={draftGroupName}
                      disabled={savingField}
                      onChange={(e) => setDraftGroupName(e.target.value)}
                      onBlur={() => {
                        const nextVal = draftGroupName.trim() || null
                        if (nextVal === (account.groupName ?? null)) return
                        void patchAccount(
                          { groupName: nextVal },
                          'Nama akun (grup) diperbarui.',
                        )
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.currentTarget.blur()
                        }
                      }}
                      placeholder="Mis. Livou Daily"
                      className="h-9 max-w-56 border-0 bg-transparent px-0 text-right text-sm shadow-none dark:bg-transparent"
                    />
                  ) : (
                    <span className="truncate text-sm leading-5 text-foreground">
                      {account.groupName ?? '—'}
                    </span>
                  )}
                </div>

                {(platformKey === 'threads' || account.dailyLimit !== null) && (
                  <div className="flex flex-col gap-2 px-4 py-3">
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex min-w-0 flex-1 flex-col gap-0">
                        <span className="text-sm leading-5 font-medium text-foreground">
                          Batas Komentar Harian
                        </span>
                        <span className="text-xs leading-4 text-muted-foreground">
                          Kuota maksimal komentar agent per hari.
                        </span>
                      </div>

                      {editingLimit ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault()
                            setLimitAttempted(true)
                            if (invalidLimit) return
                            const nextVal =
                              draftLimit.trim() === '' ? null : Number(draftLimit.trim())
                            void patchAccount(
                              { dailyLimit: nextVal },
                              nextVal === null
                                ? 'Batas komentar harian dinonaktifkan.'
                                : `Batas komentar harian disimpan (${nextVal}/hari).`,
                            ).then((ok) => {
                              if (ok) {
                                setEditingLimit(false)
                                setLimitAttempted(false)
                              }
                            })
                          }}
                          className="flex items-center gap-2"
                        >
                          <Input
                            aria-label="Batas komentar harian"
                            type="number"
                            min={0}
                            value={draftLimit}
                            disabled={savingField}
                            onChange={(e) => setDraftLimit(e.target.value)}
                            placeholder="Kosong = nonaktif"
                            aria-invalid={(limitAttempted && invalidLimit) || undefined}
                            className="h-8 w-28 text-sm"
                          />
                          <Button type="submit" size="xs" disabled={savingField}>
                            Simpan
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            onClick={() => {
                              setDraftLimit(
                                account.dailyLimit !== null ? String(account.dailyLimit) : '',
                              )
                              setEditingLimit(false)
                              setLimitAttempted(false)
                            }}
                          >
                            Batal
                          </Button>
                        </form>
                      ) : (
                        <div className="flex items-center gap-2">
                          <span className="text-sm leading-5 font-medium text-foreground tabular-nums">
                            {account.dailyLimit !== null
                              ? `${account.dailyLimit} / hari`
                              : 'Nonaktif'}
                          </span>
                          {canManage && !isArchived && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              aria-label="Ubah batas komentar harian"
                              onClick={() => {
                                setDraftLimit(
                                  account.dailyLimit !== null ? String(account.dailyLimit) : '',
                                )
                                setEditingLimit(true)
                              }}
                            >
                              <Pencil className="size-4" aria-hidden="true" />
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                    {limitAttempted && invalidLimit && (
                      <FieldError>Batas harian harus angka bulat ≥ 0.</FieldError>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* Section 3: Keranjang (independent of KTP / Komisi — TikTok, Shopee, Instagram, Facebook) */}
            {isCartPlatform && (
              <section className="flex flex-col gap-3">
                <h4 className="px-4 text-sm leading-5 font-medium text-muted-foreground">Keranjang</h4>
                <div className="overflow-hidden rounded-[1.625rem] border bg-card dark:bg-muted/70">
                  <div className="flex flex-col gap-2 px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="text-sm leading-5 font-medium text-foreground">
                        Status Keranjang
                      </span>
                      {canEdit && !isArchived ? (
                        <MotionTabs
                          variant="pill"
                          value={toBinaryCartStatus(account.tiktokCartStatus)}
                          onValueChange={(next) => {
                            const status = next as 'ready' | 'not_ready'
                            if (status === toBinaryCartStatus(account.tiktokCartStatus)) return
                            void patchAccount(
                              { tiktokCartStatus: status },
                              'Status keranjang diperbarui.',
                            )
                          }}
                          className="shrink-0"
                        >
                          <MotionTabsList
                            aria-label="Status keranjang"
                            className="border border-border/60 bg-muted/45"
                          >
                            <MotionTabsTrigger
                              value="ready"
                              className="px-3 py-1 text-xs leading-4"
                            >
                              Aktif
                            </MotionTabsTrigger>
                            <MotionTabsTrigger
                              value="not_ready"
                              className="px-3 py-1 text-xs leading-4"
                            >
                              Tidak Aktif
                            </MotionTabsTrigger>
                          </MotionTabsList>
                        </MotionTabs>
                      ) : (
                        <span
                          className={cn(
                            'text-xs leading-4 font-medium',
                            account.tiktokCartStatus === 'ready'
                              ? 'text-success'
                              : 'text-muted-foreground',
                          )}
                        >
                          {CART_STATUS_LABELS[account.tiktokCartStatus]}
                        </span>
                      )}
                    </div>
                    <p className="text-xs leading-4 text-muted-foreground">
                      {getCartStatusHelper(platformKey, account.tiktokCartStatus)}
                    </p>
                  </div>
                </div>
              </section>
            )}

            {/* Section 4: Komisi & Identitas KTP (TikTok & Shopee only) */}
            {isAffiliatePlatform && (
              <section className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2 pr-4">
                  <h4 className="px-4 text-sm leading-5 font-medium text-muted-foreground">
                    Komisi &amp; Identitas KTP
                  </h4>
                  {canManage && !isArchived && !editingKtp && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        setDraftKtpName(account.ktpName ?? '')
                        setDraftKtpNumber(account.ktpNumber ?? '')
                        setEditingKtp(true)
                      }}
                    >
                      <Pencil className="size-3" aria-hidden="true" />
                      Edit KTP
                    </Button>
                  )}
                </div>

                <div className="divide-y overflow-hidden rounded-[1.625rem] border bg-card dark:bg-muted/70">
                  <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <span className="text-sm leading-5 font-medium text-foreground">
                      Verifikasi Komisi
                    </span>
                    {canManage && !isArchived ? (
                      <MotionTabs
                        variant="pill"
                        value={account.commissionVerified}
                        onValueChange={(next) => {
                          if (next === account.commissionVerified) return
                          void patchAccount(
                            { commissionVerified: next },
                            'Status verifikasi komisi diperbarui.',
                          )
                        }}
                        className="shrink-0"
                      >
                        <MotionTabsList
                          aria-label="Status verifikasi komisi"
                          className="border border-border/60 bg-muted/45"
                        >
                          <MotionTabsTrigger value="unknown" className="px-3 py-1 text-xs leading-4">
                            Belum Cek
                          </MotionTabsTrigger>
                          <MotionTabsTrigger
                            value="unverified"
                            className="px-3 py-1 text-xs leading-4"
                          >
                            Unverified
                          </MotionTabsTrigger>
                          <MotionTabsTrigger
                            value="verified"
                            className="px-3 py-1 text-xs leading-4"
                          >
                            Verified
                          </MotionTabsTrigger>
                        </MotionTabsList>
                      </MotionTabs>
                    ) : (
                      <span
                        className={cn(
                          'text-xs leading-4 font-medium',
                          account.commissionVerified === 'verified'
                            ? 'text-success'
                            : account.commissionVerified === 'unverified'
                              ? 'text-destructive'
                              : 'text-muted-foreground',
                        )}
                      >
                        {account.commissionVerified === 'verified'
                          ? 'Verified'
                          : account.commissionVerified === 'unverified'
                            ? 'Unverified'
                            : 'Belum Cek'}
                      </span>
                    )}
                  </div>

                  {canManage &&
                    (editingKtp ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault()
                          void patchAccount(
                            {
                              ktpName: draftKtpName.trim() || null,
                              ktpNumber: draftKtpNumber.replace(/\s+/g, '') || null,
                            },
                            'Data identitas KTP diperbarui.',
                          ).then((ok) => {
                            if (ok) setEditingKtp(false)
                          })
                        }}
                        className="flex flex-col gap-3 p-4"
                      >
                        <Field className="gap-1">
                          <FieldLabel htmlFor="ktp-name-input">Nama Sesuai KTP</FieldLabel>
                          <Input
                            id="ktp-name-input"
                            value={draftKtpName}
                            disabled={savingField}
                            onChange={(e) => setDraftKtpName(e.target.value)}
                            placeholder="Nama lengkap sesuai KTP"
                            className="h-9 text-sm"
                          />
                        </Field>
                        <Field className="gap-1">
                          <FieldLabel htmlFor="ktp-num-input">Nomor KTP (16 digit)</FieldLabel>
                          <Input
                            id="ktp-num-input"
                            value={draftKtpNumber}
                            disabled={savingField}
                            onChange={(e) => setDraftKtpNumber(e.target.value)}
                            placeholder="3275000000000000"
                            inputMode="numeric"
                            className="h-9 font-mono text-sm"
                          />
                        </Field>
                        <div className="flex justify-end gap-2">
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            disabled={savingField}
                            onClick={() => setEditingKtp(false)}
                          >
                            Batal
                          </Button>
                          <Button type="submit" size="xs" disabled={savingField}>
                            Simpan KTP
                          </Button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <div className="flex items-center justify-between gap-4 px-4 py-3 text-sm leading-5">
                          <span className="text-muted-foreground">Nama KTP</span>
                          <span className="font-medium text-foreground">
                            {account.ktpName ?? '—'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-4 px-4 py-3 text-sm leading-5">
                          <span className="text-muted-foreground">No. KTP</span>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs leading-4 text-foreground">
                              {ktpRevealed
                                ? (account.ktpNumber ?? '—')
                                : maskKtpNumber(account.ktpNumber)}
                            </span>
                            {account.ktpNumber && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                aria-label={
                                  ktpRevealed ? 'Sembunyikan No. KTP' : 'Lihat No. KTP'
                                }
                                onClick={() => setKtpRevealed((v) => !v)}
                              >
                                {ktpRevealed ? (
                                  <EyeOff className="size-4" aria-hidden="true" />
                                ) : (
                                  <Eye className="size-4" aria-hidden="true" />
                                )}
                              </Button>
                            )}
                          </div>
                        </div>
                      </>
                    ))}
                </div>
              </section>
            )}

            {isCrossPostPlatform && (
              <section className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2 pr-4">
                  <h4 className="px-4 text-sm leading-5 font-medium text-muted-foreground">
                    Cross-post Otomatis dari Instagram
                  </h4>
                  <span className="text-xs leading-4 text-muted-foreground">
                    Akun dengan username sama
                  </span>
                </div>
                {crossPostError && (
                  <Alert variant="destructive">
                    <AlertCircle aria-hidden="true" />
                    <AlertDescription>{crossPostError}</AlertDescription>
                    <AlertAction>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={retryCrossPost}
                      >
                        Coba lagi
                      </Button>
                    </AlertAction>
                  </Alert>
                )}
                <div className="divide-y overflow-hidden rounded-[1.625rem] border bg-card dark:bg-muted/70">
                  <div className="flex items-center justify-between gap-4 px-4 py-3">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <PlatformLogoMark platform="facebook" size="sm" className="rounded-full" />
                      <div className="flex min-w-0 flex-col gap-0">
                        <span className="text-sm leading-5 font-medium text-foreground">
                          Facebook
                        </span>
                        <span className="text-xs leading-4 text-muted-foreground">
                          Otomatis melewati antrean upload Facebook terpisah saat Jadwalkan Semua Platform.
                        </span>
                      </div>
                    </div>
                    {crossPostLoading ? (
                      <Skeleton
                        aria-label="Memuat pengaturan cross-post ke Facebook"
                        className="h-[18.4px] w-8 shrink-0 rounded-full"
                      />
                    ) : (
                      <Switch
                        aria-label="Auto cross-post ke Facebook"
                        disabled={
                          !canEdit ||
                          isArchived ||
                          savingCrossPost ||
                          !crossPostReady ||
                          Boolean(crossPostError)
                        }
                        checked={crossPostReady ? crossPost.instagramToFacebook : false}
                        onCheckedChange={(checked) =>
                          void toggleCrossPost({ instagramToFacebook: checked })
                        }
                      />
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-4 px-4 py-3">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <PlatformLogoMark platform="threads" size="sm" className="rounded-full" />
                      <div className="flex min-w-0 flex-col gap-0">
                        <span className="text-sm leading-5 font-medium text-foreground">
                          Threads
                        </span>
                        <span className="text-xs leading-4 text-muted-foreground">
                          Menampilkan penanda cross-post dari Instagram pada baris Threads di halaman Content.
                        </span>
                      </div>
                    </div>
                    {crossPostLoading ? (
                      <Skeleton
                        aria-label="Memuat pengaturan cross-post ke Threads"
                        className="h-[18.4px] w-8 shrink-0 rounded-full"
                      />
                    ) : (
                      <Switch
                        aria-label="Auto cross-post ke Threads"
                        disabled={
                          !canEdit ||
                          isArchived ||
                          savingCrossPost ||
                          !crossPostReady ||
                          Boolean(crossPostError)
                        }
                        checked={crossPostReady ? crossPost.instagramToThreads : false}
                        onCheckedChange={(checked) =>
                          void toggleCrossPost({ instagramToThreads: checked })
                        }
                      />
                    )}
                  </div>
                </div>
              </section>
            )}

            {/* Section 4: Kredensial Login */}
            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2 pr-4">
                <h4 className="px-4 text-sm leading-5 font-medium text-muted-foreground">
                  Kredensial Login
                </h4>
                <span className="text-xs leading-4 text-muted-foreground">
                  Tercatat di activity log
                </span>
              </div>

              <div className="divide-y overflow-hidden rounded-[1.625rem] border bg-card dark:bg-muted/70 text-sm leading-5">
                <div className="flex items-center justify-between gap-3 px-4 py-3">
                  <span className="shrink-0 text-muted-foreground">Email</span>
                  {editingEmail ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        const trimmed = draftEmail.trim()
                        void patchAccount(
                          { email: trimmed || null },
                          'Email login diperbarui.',
                        ).then((ok) => {
                          if (ok) setEditingEmail(false)
                        })
                      }}
                      className="flex items-center gap-2"
                    >
                      <Input
                        aria-label="Email login"
                        type="email"
                        value={draftEmail}
                        disabled={savingField}
                        onChange={(e) => setDraftEmail(e.target.value)}
                        className="h-8 w-52 text-sm"
                        autoFocus
                      />
                      <Button
                        type="submit"
                        size="icon-xs"
                        disabled={savingField}
                        aria-label="Simpan email"
                      >
                        <Check aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        aria-label="Batal"
                        onClick={() => {
                          setDraftEmail(account.email ?? '')
                          setEditingEmail(false)
                        }}
                      >
                        <X aria-hidden="true" />
                      </Button>
                    </form>
                  ) : (
                    <div className="flex min-w-0 items-center gap-1">
                      <span className="truncate pr-1 font-medium text-foreground">
                        {account.email ?? '—'}
                      </span>
                      {account.email && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label="Salin email"
                          onClick={() => copyWithToast(account.email!, 'Email akun')}
                        >
                          <Copy className="size-4" aria-hidden="true" />
                        </Button>
                      )}
                      {canEdit && !isArchived && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label="Ubah email"
                          onClick={() => {
                            setDraftEmail(account.email ?? '')
                            setEditingEmail(true)
                          }}
                        >
                          <Pencil className="size-4" aria-hidden="true" />
                        </Button>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex flex-col gap-2 px-4 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="shrink-0 text-muted-foreground">Password</span>
                    {editingSecret ? (
                      <form
                        noValidate
                        onSubmit={(e) => {
                          e.preventDefault()
                          setSecretAttempted(true)
                          if (!draftSecret.trim()) return
                          const payload: Record<string, unknown> = {
                            [PASSWORD_FIELD]: draftSecret,
                          }
                          void patchAccount(payload, 'Password akun diperbarui.').then((ok) => {
                            setDraftSecret('')
                            if (ok) {
                              setEditingSecret(false)
                              setSecretAttempted(false)
                            }
                          })
                        }}
                        className="flex items-center gap-2"
                      >
                        <Input
                          aria-label="Password baru"
                          type="password"
                          autoComplete="new-password"
                          value={draftSecret}
                          disabled={savingField}
                          onChange={(e) => setDraftSecret(e.target.value)}
                          placeholder="Password baru"
                          aria-invalid={
                            (secretAttempted && !draftSecret.trim()) || undefined
                          }
                          className="h-8 w-44 text-sm"
                          autoFocus
                        />
                        <Button
                          type="submit"
                          size="icon-xs"
                          disabled={savingField}
                          aria-label="Simpan password"
                        >
                          <Check aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          aria-label="Batal"
                          onClick={() => {
                            setDraftSecret('')
                            setEditingSecret(false)
                            setSecretAttempted(false)
                          }}
                        >
                          <X aria-hidden="true" />
                        </Button>
                      </form>
                    ) : (
                      <div className="flex items-center gap-1">
                        <span className="pr-1 font-mono text-xs leading-4 text-foreground">
                          {account.hasPassword ? '••••••••••••' : '—'}
                        </span>
                        {canManage && account.hasPassword && (
                          <>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              aria-label="Buka password"
                              onClick={() => onRevealPassword(account, 'show')}
                            >
                              <Eye className="size-4" aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              aria-label="Salin password"
                              onClick={() => onRevealPassword(account, 'copy')}
                            >
                              <Copy className="size-4" aria-hidden="true" />
                            </Button>
                          </>
                        )}
                        {canEdit && !isArchived && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label="Ganti password"
                            onClick={() => {
                              setDraftSecret('')
                              setSecretAttempted(false)
                              setEditingSecret(true)
                            }}
                          >
                            <Pencil className="size-4" aria-hidden="true" />
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                  {editingSecret && secretAttempted && !draftSecret.trim() && (
                    <FieldError>Isi password baru terlebih dahulu.</FieldError>
                  )}
                </div>
              </div>
            </section>

            {/* Section 5: Compact Riwayat Akun Trigger */}
            <Button
              type="button"
              variant="outline"
              onClick={() => setHistoryOpenForId(account.id)}
              className="h-auto w-full justify-between gap-3 rounded-xl border-border bg-card px-4 py-3 text-left font-normal whitespace-normal hover:border-primary/40 hover:bg-muted/35 dark:bg-card dark:hover:bg-muted/35"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-muted/50 text-muted-foreground transition-colors group-hover/button:text-foreground">
                  <History className="size-4" aria-hidden="true" />
                </span>
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-sm leading-5 font-medium text-foreground">
                    Riwayat Akun
                  </span>
                  <span className="truncate text-xs leading-4 text-muted-foreground">
                    Perubahan password, perangkat, status &amp; akses
                  </span>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1 text-xs leading-4 font-medium text-muted-foreground transition-colors group-hover/button:text-foreground">
                <span>Lihat Riwayat</span>
                <ChevronRight
                  className="size-4 transition-transform duration-150 group-hover/button:translate-x-0.5"
                  aria-hidden="true"
                />
              </div>
            </Button>

            {/* Bottom Archive / Restore Action */}
            {canManage && (
              <div className="mt-auto pt-4">
                {isArchived ? (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={savingField}
                    className="h-12 w-full rounded-full text-base sm:text-[15px]"
                    onClick={() => void handleRestore()}
                  >
                    <RotateCcw className="size-4" aria-hidden="true" />
                    Pulihkan Akun
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={savingField}
                    className="h-12 w-full rounded-full text-base sm:text-[15px]"
                    onClick={() => setArchiveOpen(true)}
                  >
                    Arsipkan Akun
                  </Button>
                )}
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>

      <AlertDialog open={archiveOpen} onOpenChange={setArchiveOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Arsipkan {formatAccountHandle(account.username, account.platform)}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Akun akan disembunyikan dari daftar aktif dan tidak dipakai untuk Auto Schedule maupun
              komentar Agent, namun seluruh riwayatnya tetap tersimpan.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={savingField}>Batal</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              disabled={savingField}
              onClick={() => void handleArchive()}
            >
              Arsipkan
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AccountHistoryDialog
        account={account}
        open={historyOpen}
        onOpenChange={(nextOpen) => setHistoryOpenForId(nextOpen ? account.id : null)}
        canManage={canManage}
      />
    </>
  )
}
