'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  Check,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  Pencil,
  RotateCcw,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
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
import { getBrokenDeviceSlotIssue, isDeviceSlotLive } from '@/lib/device-slot-types'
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
import { RevealPasswordDialog } from './reveal-password-dialog'

interface HistoryEntry {
  id: string
  field: string
  oldValue: string | null
  newValue: string | null
  hadOldValue: boolean
  hadNewValue: boolean
  changedAt: string
}

interface PicOption {
  id: string
  name: string
}

const PASSWORD_FIELD = 'password'

const HISTORY_FIELD_LABELS: Record<string, string> = {
  platform: 'Platform',
  username: 'Username',
  email: 'Email',
  [PASSWORD_FIELD]: 'Password',
  persona: 'Persona',
  pic: 'PIC',
  handledBy: 'Tipe',
  status: 'Status',
  dailyLimit: 'Batas harian',
  commissionVerified: 'Verifikasi komisi',
  tiktokCartStatus: 'Keranjang kuning',
  archivedAt: 'Arsip',
}

const ACCOUNT_PLATFORM_DISPLAY: Record<string, string> = {
  tiktok: 'TikTok',
  shopee: 'Shopee',
  instagram: 'Instagram',
  facebook: 'Facebook',
  threads: 'Threads',
}

const dateFormat = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' })
const dateTimeFormat = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

function formatPlatformDisplay(platform: string): string {
  return ACCOUNT_PLATFORM_DISPLAY[platform.toLowerCase()] ?? platform
}

function formatHistoryValue(field: string, value: string | null): string {
  if (value === null || value === '') return '—'
  if (field === 'archivedAt') return 'Diarsipkan'
  if (field === 'status') return value === 'active' ? 'Active' : 'Paused'
  if (field === 'handledBy') {
    return value === 'agent' ? 'Agent' : value === 'staff' || value === 'human' ? 'Human' : value
  }
  if (field === 'commissionVerified') {
    return value === 'verified' ? 'Verified' : value === 'unverified' ? 'Unverified' : 'Belum Cek'
  }
  if (field === 'tiktokCartStatus') {
    return value === 'ready' ? 'Siap' : value === 'not_ready' ? 'Belum Siap' : 'Belum Cek'
  }
  return value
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
  onChanged,
  onRevealPassword,
  onOpenLinkTool,
  onOpenUnlinkTool,
  onJumpToDevice,
}: AccountDetailSheetProps) {
  const [picMembers, setPicMembers] = useState<PicOption[]>([])
  const [history, setHistory] = useState<HistoryEntry[] | null>(null)
  const [historyForId, setHistoryForId] = useState<string | null>(null)
  const [historyFailed, setHistoryFailed] = useState(false)
  const [historyReveal, setHistoryReveal] = useState<{
    historyId: string
    side: 'old' | 'new'
  } | null>(null)

  const [editingUsername, setEditingUsername] = useState(false)
  const [draftUsername, setDraftUsername] = useState('')
  const [editingEmail, setEditingEmail] = useState(false)
  const [draftEmail, setDraftEmail] = useState('')
  const [editingSecret, setEditingSecret] = useState(false)
  const [draftSecret, setDraftSecret] = useState('')
  const [secretAttempted, setSecretAttempted] = useState(false)
  const [personaDraftByAccount, setPersonaDraftByAccount] = useState<Record<string, string>>({})
  const [editingKtp, setEditingKtp] = useState(false)
  const [draftKtpName, setDraftKtpName] = useState('')
  const [draftKtpNumber, setDraftKtpNumber] = useState('')
  const [ktpRevealed, setKtpRevealed] = useState(false)
  const [draftLimit, setDraftLimit] = useState('')
  const [editingLimit, setEditingLimit] = useState(false)
  const [limitAttempted, setLimitAttempted] = useState(false)
  const [savingField, setSavingField] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)

  const accountId = account?.id ?? null

  const loadHistory = useCallback(async () => {
    if (!accountId) return
    try {
      const res = await fetch(`${ACCOUNTS_API}/${accountId}/history`)
      if (!res.ok) throw new Error()
      const data = (await res.json()) as { history?: HistoryEntry[] }
      setHistory(Array.isArray(data.history) ? [...data.history].reverse() : [])
      setHistoryForId(accountId)
      setHistoryFailed(false)
    } catch {
      setHistoryForId(accountId)
      setHistoryFailed(true)
    }
  }, [accountId])

  useEffect(() => {
    if (!open || !accountId) return
    const timer = setTimeout(() => {
      void loadHistory()
    }, 0)
    return () => clearTimeout(timer)
  }, [open, accountId, loadHistory])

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
      void loadHistory()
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
      onOpenChange(false)
      onChanged()
    } catch {
      toast.error('Gagal memulihkan akun')
    } finally {
      setSavingField(false)
    }
  }

  const revealHistorySide = async (
    revealedBy: string,
  ): Promise<{ value: string } | { error: string }> => {
    if (!historyReveal || !account) return { error: 'Gagal membuka password' }
    try {
      const res = await fetch(`/api/account-history/${historyReveal.historyId}/reveal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revealedBy }),
      })
      const data = (await res.json().catch(() => null)) as {
        oldValue?: string | null
        newValue?: string | null
        error?: string
      } | null
      if (!res.ok) return { error: data?.error ?? 'Gagal membuka password' }
      const value = historyReveal.side === 'old' ? data?.oldValue : data?.newValue
      return { value: value ?? '(kosong)' }
    } catch {
      return { error: 'Gagal membuka password' }
    }
  }

  const handleSheetOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setEditingUsername(false)
      setEditingEmail(false)
      setEditingSecret(false)
      setDraftSecret('')
      setSecretAttempted(false)
      setEditingKtp(false)
      setKtpRevealed(false)
      setEditingLimit(false)
      setLimitAttempted(false)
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
  const activeHistory = historyForId === account.id ? history : null
  const activeHistoryFailed = historyForId === account.id ? historyFailed : false

  const isArchived = Boolean(account.archivedAt)
  const platformKey = account.platform.toLowerCase()
  const isAffiliatePlatform = platformKey === 'tiktok' || platformKey === 'shopee'
  const slot = account.deviceSlot ?? null
  const slotDeviceDisplayName = slot
    ? (deviceAliases?.[slot.deviceId]?.trim() || slot.deviceName)
    : null
  const slotLive = slot ? isDeviceSlotLive(slot) : false
  const slotBroken = slot ? getBrokenDeviceSlotIssue(slot, account.platform) !== null : false
  const slotConnected = slotLive && !slotBroken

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
          className="flex w-full flex-col gap-0 overflow-y-auto p-6 data-[side=right]:w-full data-[side=right]:sm:max-w-xl"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>{formatAccountHandle(account.username, account.platform)}</SheetTitle>
            <SheetDescription>
              Detail koneksi perangkat, Automate Tools, profil operasional, dan riwayat akun.
            </SheetDescription>
          </SheetHeader>

          <div className="flex w-full min-w-0 grow shrink-0 flex-col gap-6">
            {/* Header */}
            <div className="flex min-w-0 items-center gap-3 pr-8">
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
            </div>

            {/* Section 1: Koneksi */}
            <section className="flex flex-col gap-3">
              <h4 className="text-sm leading-5 font-medium text-foreground">Koneksi</h4>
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
                ) : slot ? (
                  canManageDevices ? (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenChange(false)
                        onJumpToDevice(slot.deviceId)
                      }}
                      className="group flex min-h-10 w-full min-w-0 items-center justify-between gap-3 rounded-full border border-border/60 bg-muted/30 px-4 py-2 text-left transition-[background-color,border-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:border-primary/40 hover:bg-muted/45 active:scale-[0.99]"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <span className="w-28 shrink-0 text-sm leading-5 font-medium text-foreground">
                          Devices
                        </span>
                        <PhoneBrandTile
                          brand={getPhoneBrand(`${slot.deviceName} ${slotDeviceDisplayName ?? ''}`)}
                          online={slotLive}
                          size="xs"
                        />
                        <span className="min-w-0 truncate text-sm leading-5 text-info underline decoration-info/40 underline-offset-4">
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
                    </button>
                  ) : (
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
                  )
                ) : canManageDevices ? (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChange(false)
                      onJumpToDevice()
                    }}
                    className="group flex min-h-10 w-full min-w-0 items-center justify-between gap-3 rounded-full border border-border/60 bg-muted/30 px-4 py-2 text-left transition-[background-color,border-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:border-primary/40 hover:bg-muted/45 active:scale-[0.99]"
                  >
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
                  </button>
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
              <h4 className="text-sm leading-5 font-medium text-foreground">
                Profil &amp; Operasional
              </h4>
              <div className="divide-y overflow-hidden rounded-xl border bg-card">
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
                      <SelectTrigger aria-label="Pilih PIC" className="h-9 w-44 shrink-0 text-sm">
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
                      className="h-9 max-w-56 text-sm"
                    />
                  ) : (
                    <span className="truncate text-sm leading-5 text-foreground">
                      {account.persona ?? '—'}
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

            {/* Section 3: Affiliate & Identitas KTP (TikTok & Shopee only) */}
            {isAffiliatePlatform && (
              <section className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm leading-5 font-medium text-foreground">
                    Affiliate &amp; Identitas KTP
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

                <div className="divide-y overflow-hidden rounded-xl border bg-card">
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

                  {platformKey === 'tiktok' && (
                    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                      <span className="text-sm leading-5 font-medium text-foreground">
                        Keranjang Kuning
                      </span>
                      {canEdit && !isArchived ? (
                        <MotionTabs
                          variant="pill"
                          value={account.tiktokCartStatus}
                          onValueChange={(next) => {
                            const status = next as TikTokCartStatus
                            if (status === account.tiktokCartStatus) return
                            void patchAccount(
                              { tiktokCartStatus: status },
                              'Status keranjang kuning diperbarui.',
                            )
                          }}
                          className="shrink-0"
                        >
                          <MotionTabsList
                            aria-label="Status keranjang TikTok"
                            className="border border-border/60 bg-muted/45"
                          >
                            <MotionTabsTrigger
                              value="unreviewed"
                              className="px-3 py-1 text-xs leading-4"
                            >
                              Belum Cek
                            </MotionTabsTrigger>
                            <MotionTabsTrigger
                              value="not_ready"
                              className="px-3 py-1 text-xs leading-4"
                            >
                              Belum Siap
                            </MotionTabsTrigger>
                            <MotionTabsTrigger
                              value="ready"
                              className="px-3 py-1 text-xs leading-4"
                            >
                              Siap
                            </MotionTabsTrigger>
                          </MotionTabsList>
                        </MotionTabs>
                      ) : (
                        <span
                          className={cn(
                            'text-xs leading-4 font-medium',
                            account.tiktokCartStatus === 'ready'
                              ? 'text-success'
                              : account.tiktokCartStatus === 'not_ready'
                                ? 'text-destructive'
                                : 'text-muted-foreground',
                          )}
                        >
                          {account.tiktokCartStatus === 'ready'
                            ? 'Siap'
                            : account.tiktokCartStatus === 'not_ready'
                              ? 'Belum Siap'
                              : 'Belum Cek'}
                        </span>
                      )}
                    </div>
                  )}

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

            {/* Section 4: Kredensial Login */}
            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-sm leading-5 font-medium text-foreground">
                  Kredensial Login
                </h4>
                <span className="text-xs leading-4 text-muted-foreground">
                  Tercatat di activity log
                </span>
              </div>

              <div className="divide-y overflow-hidden rounded-xl border bg-card text-sm leading-5">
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

            {/* Section 5: Riwayat Akun */}
            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-sm leading-5 font-medium text-foreground">Riwayat Akun</h4>
                {activeHistory !== null && (
                  <span className="text-xs leading-4 text-muted-foreground tabular-nums">
                    {activeHistory.length} catatan
                  </span>
                )}
              </div>

              <div className="rounded-xl border bg-card p-4">
                {activeHistoryFailed ? (
                  <p className="text-xs leading-4 text-destructive">
                    Gagal memuat riwayat perubahan.
                  </p>
                ) : activeHistory === null ? (
                  <div className="flex flex-col gap-2">
                    <Skeleton className="h-8 w-full" />
                    <Skeleton className="h-8 w-full" />
                  </div>
                ) : activeHistory.length === 0 ? (
                  <p className="text-xs leading-4 text-muted-foreground">
                    Belum ada riwayat perubahan yang tercatat.
                  </p>
                ) : (
                  <ol className="flex flex-col">
                    {activeHistory.map((item, idx) => {
                      const isLast = idx === activeHistory.length - 1
                      return (
                        <li key={item.id} className="flex gap-3">
                          <div className="flex w-4 shrink-0 flex-col items-center">
                            <span
                              aria-hidden="true"
                              className="mt-1 size-2 shrink-0 rounded-full bg-info"
                            />
                            {!isLast && (
                              <span aria-hidden="true" className="mt-1 w-px flex-1 bg-border/70" />
                            )}
                          </div>
                          <div
                            className={cn(
                              'flex min-w-0 flex-1 flex-col gap-1',
                              !isLast && 'pb-3',
                            )}
                          >
                            <div className="flex flex-wrap items-baseline justify-between gap-2">
                              <span className="text-xs leading-4 font-medium text-foreground">
                                {HISTORY_FIELD_LABELS[item.field] ?? item.field}
                              </span>
                              <span className="shrink-0 text-xs leading-4 text-muted-foreground tabular-nums">
                                {dateTimeFormat.format(new Date(item.changedAt))}
                              </span>
                            </div>
                            {item.field === PASSWORD_FIELD ? (
                              canManage ? (
                                <div className="flex flex-wrap items-center gap-2 pt-1">
                                  {item.hadOldValue && (
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="xs"
                                      onClick={() =>
                                        setHistoryReveal({ historyId: item.id, side: 'old' })
                                      }
                                    >
                                      Nilai lama ••••
                                    </Button>
                                  )}
                                  {item.hadNewValue && (
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="xs"
                                      onClick={() =>
                                        setHistoryReveal({ historyId: item.id, side: 'new' })
                                      }
                                    >
                                      Nilai baru ••••
                                    </Button>
                                  )}
                                  {!item.hadNewValue && (
                                    <span className="text-xs leading-4 text-muted-foreground">
                                      Password dihapus
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <p className="text-xs leading-4 text-muted-foreground">
                                  Password diperbarui
                                </p>
                              )
                            ) : (
                              <p className="text-xs leading-4 text-muted-foreground">
                                {formatHistoryValue(item.field, item.oldValue)} →{' '}
                                {formatHistoryValue(item.field, item.newValue)}
                              </p>
                            )}
                          </div>
                        </li>
                      )
                    })}
                  </ol>
                )}
              </div>
            </section>

            {/* Bottom Archive / Restore Action */}
            {canManage && (
              <div className="mt-auto border-t border-border/60 pt-4">
                {isArchived ? (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={savingField}
                    className="h-10 w-full rounded-xl"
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
                    className="h-10 w-full rounded-xl"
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

      {canManage && (
        <RevealPasswordDialog
          open={historyReveal !== null}
          onOpenChange={(o) => {
            if (!o) setHistoryReveal(null)
          }}
          title="Buka password riwayat"
          description="Akses ini tercatat di activity log atas namamu. Ketik namamu untuk konfirmasi."
          resolveValue={revealHistorySide}
        />
      )}
    </>
  )
}
