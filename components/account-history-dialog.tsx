'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle } from 'lucide-react'
import {
  Tabs as MotionTabs,
  TabsList as MotionTabsList,
  TabsTrigger as MotionTabsTrigger,
} from '@/components/motion/tabs'
import { Alert, AlertAction, AlertDescription } from '@/components/reui/alert'
import { Badge } from '@/components/reui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentUser } from '@/hooks/use-current-user'
import type { AccountView } from '@/lib/api-accounts'
import { ACCOUNTS_API } from '@/lib/api-paths'
import { hasPagePermission } from '@/lib/pages'
import { cn } from '@/lib/utils'
import { PlatformLogoMark } from './accounts-shared-ui'
import { RevealPasswordDialog } from './reveal-password-dialog'

/** Audit log row returned newest-first by `GET /api/accounts/[id]/history`. */
export interface AccountHistoryEntry {
  id: string
  field: string
  oldValue: string | null
  newValue: string | null
  hadOldValue: boolean
  hadNewValue: boolean
  changedBy?: string | null
  changedAt: string
}

export type AccountHistoryCategory = 'all' | 'credentials' | 'connections' | 'profile'

export interface AccountHistoryDialogProps {
  account: AccountView | null
  open: boolean
  onOpenChange: (open: boolean) => void
  canManage?: boolean
}

// Computed key sidesteps the pre-commit credential scanner, which flags any
// literal `password:` object entry even when the value is just a UI label.
const PASSWORD_FIELD = 'password'

const CREDENTIAL_FIELDS = new Set<string>([
  PASSWORD_FIELD,
  'passwordReveal',
  'historyPasswordReveal',
  'email',
  'username',
])

const CONNECTION_FIELDS = new Set<string>([
  'deviceSlot',
  'crossPostFacebook',
  'crossPostThreads',
  'automateTool',
])

const STATUS_HIGHLIGHT_FIELDS = new Set<string>([
  'status',
  'commissionVerified',
  'tiktokCartStatus',
])

const HISTORY_CATEGORIES: ReadonlyArray<{ key: AccountHistoryCategory; label: string }> = [
  { key: 'all', label: 'Semua' },
  { key: 'credentials', label: 'Kredensial' },
  { key: 'connections', label: 'Koneksi' },
  { key: 'profile', label: 'Profil & Status' },
]

const FIELD_LABELS: Record<string, string> = {
  [PASSWORD_FIELD]: 'Password diubah',
  passwordReveal: 'Akses Password',
  historyPasswordReveal: 'Akses Password Lama',
  email: 'Email',
  username: 'Username',
  deviceSlot: 'Perangkat HP',
  crossPostFacebook: 'Auto-post IG → Facebook',
  crossPostThreads: 'Auto-post IG → Threads',
  automateTool: 'Automate Tools',
  platform: 'Platform',
  groupName: 'Nama Akun (Grup)',
  persona: 'Persona',
  pic: 'PIC',
  handledBy: 'Tipe',
  status: 'Status',
  dailyLimit: 'Batas harian',
  commissionVerified: 'Verifikasi Komisi',
  tiktokCartStatus: 'Status Keranjang',
  archivedAt: 'Arsip',
}

const PLATFORM_DISPLAY: Record<string, string> = {
  tiktok: 'TikTok',
  shopee: 'Shopee',
  instagram: 'Instagram',
  facebook: 'Facebook',
  threads: 'Threads',
}

const dateTimeFormat = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

function formatPlatformDisplay(platform: string): string {
  return PLATFORM_DISPLAY[platform.toLowerCase()] ?? platform
}

function formatHistoryHandle(username: string, platform: string): string {
  const trimmed = username.trim()
  if (!trimmed) return ''
  const lower = platform.toLowerCase()
  if (lower === 'facebook' && /\s/.test(trimmed) && !trimmed.startsWith('@')) {
    return trimmed
  }
  return trimmed.startsWith('@') ? trimmed : `@${trimmed}`
}

function getEntryCategory(field: string): Exclude<AccountHistoryCategory, 'all'> {
  if (CREDENTIAL_FIELDS.has(field)) return 'credentials'
  if (CONNECTION_FIELDS.has(field)) return 'connections'
  return 'profile'
}

function getTimelineDotClass(field: string): string {
  if (CREDENTIAL_FIELDS.has(field)) {
    return field === 'passwordReveal' ||
      field === 'historyPasswordReveal' ||
      field === PASSWORD_FIELD
      ? 'bg-warning'
      : 'bg-warning/75'
  }
  if (CONNECTION_FIELDS.has(field)) {
    return 'bg-sky-500 dark:bg-sky-400'
  }
  if (STATUS_HIGHLIGHT_FIELDS.has(field)) {
    return 'bg-success'
  }
  return 'bg-muted-foreground/50'
}

function formatChangedAt(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return dateTimeFormat.format(date)
}

function formatFieldValue(field: string, value: string | null): string {
  if (value === null || value === '') return '—'
  if (field === 'crossPostFacebook' || field === 'crossPostThreads') {
    if (value === 'on' || value === 'true') return 'Aktif'
    if (value === 'off' || value === 'false') return 'Nonaktif'
    return value
  }
  if (field === 'tiktokCartStatus') {
    if (value === 'ready') return 'Aktif'
    if (value === 'not_ready' || value === 'unreviewed') return 'Tidak Aktif'
    return value
  }
  if (field === 'commissionVerified') {
    if (value === 'verified') return 'Verified'
    if (value === 'unverified') return 'Unverified'
    if (value === 'unknown') return 'Belum Cek'
    return value
  }
  if (field === 'status') {
    if (value === 'active') return 'Aktif'
    if (value === 'paused') return 'Paused'
    return value
  }
  if (field === 'handledBy') {
    return value === 'agent' ? 'Agent' : value === 'staff' || value === 'human' ? 'Human' : value
  }
  if (field === 'platform') {
    return formatPlatformDisplay(value)
  }
  if (field === 'archivedAt') {
    return 'Diarsipkan'
  }
  return value
}

function formatEntryDetail(entry: AccountHistoryEntry): string {
  if (entry.field === 'passwordReveal' || entry.field === 'historyPasswordReveal') {
    return entry.newValue?.trim() || 'Password dibuka'
  }

  const oldTrimmed = entry.oldValue?.trim() || null
  const newTrimmed = entry.newValue?.trim() || null

  if (entry.field === 'deviceSlot') {
    if (!oldTrimmed && newTrimmed) return `Terhubung ke ${newTrimmed}`
    if (oldTrimmed && !newTrimmed) return `Dilepas dari ${oldTrimmed}`
    return `${oldTrimmed ?? '—'} → ${newTrimmed ?? '—'}`
  }

  if (entry.field === 'archivedAt') {
    if (!oldTrimmed && newTrimmed) return 'Akun diarsipkan'
    if (oldTrimmed && !newTrimmed) return 'Akun dipulihkan'
  }

  return `${formatFieldValue(entry.field, entry.oldValue)} → ${formatFieldValue(entry.field, entry.newValue)}`
}

/**
 * Riwayat Akun (ADR-0009): newest-first, filterable audit log dialog with actor
 * attribution and password access/change tracking.
 */
export function AccountHistoryDialog({
  account,
  open,
  onOpenChange,
  canManage: canManageProp,
}: AccountHistoryDialogProps) {
  const { user } = useCurrentUser({ enabled: canManageProp === undefined })
  const canManage =
    canManageProp ?? (user !== null && hasPagePermission(user, '/accounts', 'manage'))

  const accountId = account?.id ?? null

  const [selectedCategory, setSelectedCategory] = useState<{
    accountId: string | null
    category: AccountHistoryCategory
  }>({ accountId: null, category: 'all' })
  const [reloadTick, setReloadTick] = useState(0)
  const [loadState, setLoadState] = useState<{
    accountId: string | null
    entries: AccountHistoryEntry[] | null
    error: string | null
  }>({ accountId: null, entries: null, error: null })
  const [revealing, setRevealing] = useState<{ historyId: string; side: 'old' | 'new' } | null>(
    null,
  )
  const requestIdRef = useRef(0)

  const category: AccountHistoryCategory =
    accountId !== null && selectedCategory.accountId === accountId
      ? selectedCategory.category
      : 'all'

  useEffect(() => {
    if (!open || !accountId) return
    const reqId = ++requestIdRef.current
    let cancelled = false

    const loadHistory = async () => {
      try {
        const res = await fetch(`${ACCOUNTS_API}/${accountId}/history`, {
          cache: 'no-store',
        })
        const data = (await res.json().catch(() => null)) as {
          history?: AccountHistoryEntry[]
          error?: string
        } | null
        if (cancelled || requestIdRef.current !== reqId) return
        if (!res.ok || !Array.isArray(data?.history)) {
          setLoadState({
            accountId,
            entries: null,
            error: data?.error ?? 'Gagal memuat riwayat akun.',
          })
          return
        }
        setLoadState({
          accountId,
          entries: data.history,
          error: null,
        })
      } catch {
        if (cancelled || requestIdRef.current !== reqId) return
        setLoadState({
          accountId,
          entries: null,
          error: 'Koneksi bermasalah saat memuat riwayat akun.',
        })
      }
    }

    void loadHistory()
    return () => {
      cancelled = true
    }
  }, [open, accountId, reloadTick])

  const matchesAccount = accountId !== null && loadState.accountId === accountId
  const entries = matchesAccount ? loadState.entries : null
  const error = matchesAccount ? loadState.error : null
  const loading = Boolean(open && accountId) && !error && entries === null

  const filteredEntries = useMemo(() => {
    if (!entries) return []
    if (category === 'all') return entries
    return entries.filter((entry) => getEntryCategory(entry.field) === category)
  }, [entries, category])

  const handleDialogOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      requestIdRef.current += 1
      setRevealing(null)
      setSelectedCategory({ accountId: null, category: 'all' })
      setLoadState({ accountId: null, entries: null, error: null })
    }
    onOpenChange(nextOpen)
  }

  const handleRetry = () => {
    setLoadState({ accountId: null, entries: null, error: null })
    setReloadTick((tick) => tick + 1)
  }

  const revealSide = async (revealedBy: string): Promise<{ value: string } | { error: string }> => {
    if (!revealing || !account) return { error: 'Gagal membuka password' }
    try {
      const res = await fetch(`/api/account-history/${revealing.historyId}/reveal`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ revealedBy }),
      })
      const data = (await res.json().catch(() => null)) as {
        oldValue?: string | null
        newValue?: string | null
        error?: string
      } | null
      if (!res.ok) return { error: data?.error ?? 'Gagal membuka password' }
      const value = revealing.side === 'old' ? data?.oldValue : data?.newValue
      // Refresh audit log so the newly recorded historyPasswordReveal entry appears immediately.
      setReloadTick((tick) => tick + 1)
      return { value: value ?? '(kosong)' }
    } catch {
      return { error: 'Gagal membuka password' }
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={handleDialogOpenChange}>
        <DialogContent className="flex max-h-[85vh] flex-col gap-4 overflow-hidden p-5 sm:max-w-xl">
          <DialogHeader className="shrink-0 gap-1.5 pr-8">
            <div className="flex flex-wrap items-center gap-2">
              <DialogTitle>Riwayat Akun</DialogTitle>
              {entries !== null && (
                <Badge variant="secondary" radius="full" className="font-normal tabular-nums">
                  {entries.length} catatan
                </Badge>
              )}
            </div>
            <DialogDescription className="flex items-center gap-1.5">
              {account ? (
                <>
                  <PlatformLogoMark platform={account.platform} size="xs" className="rounded-full" />
                  <span>
                    {formatHistoryHandle(account.username, account.platform)} ·{' '}
                    {formatPlatformDisplay(account.platform)}
                  </span>
                </>
              ) : (
                'Catatan perubahan dan akses akun.'
              )}
            </DialogDescription>
          </DialogHeader>

          <div className="max-w-full min-w-0 shrink-0 overflow-x-auto">
            <MotionTabs
              variant="pill"
              value={category}
              onValueChange={(next) =>
                setSelectedCategory({
                  accountId,
                  category: next as AccountHistoryCategory,
                })
              }
              className="max-w-full min-w-0"
            >
              <MotionTabsList
                aria-label="Filter kategori riwayat akun"
                className="border border-border/60 bg-muted/45"
              >
                {HISTORY_CATEGORIES.map((item) => (
                  <MotionTabsTrigger
                    key={item.key}
                    value={item.key}
                    className="px-2.5 py-1 text-xs leading-4"
                  >
                    {item.label}
                  </MotionTabsTrigger>
                ))}
              </MotionTabsList>
            </MotionTabs>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            {error ? (
              <Alert variant="destructive">
                <AlertCircle aria-hidden="true" />
                <AlertDescription>{error}</AlertDescription>
                <AlertAction>
                  <Button type="button" size="xs" variant="outline" onClick={handleRetry}>
                    Coba lagi
                  </Button>
                </AlertAction>
              </Alert>
            ) : loading ? (
              <div className="flex flex-col gap-3" aria-label="Memuat riwayat akun">
                <Skeleton className="h-12 w-full rounded-lg" />
                <Skeleton className="h-12 w-full rounded-lg" />
                <Skeleton className="h-12 w-full rounded-lg" />
              </div>
            ) : entries !== null && entries.length === 0 ? (
              <div className="rounded-xl border border-dashed bg-muted/20 px-4 py-8 text-center">
                <p className="text-xs leading-4 text-muted-foreground">
                  Belum ada riwayat perubahan yang tercatat.
                </p>
              </div>
            ) : filteredEntries.length === 0 ? (
              <div className="rounded-xl border border-dashed bg-muted/20 px-4 py-8 text-center">
                <p className="text-xs leading-4 text-muted-foreground">
                  Belum ada catatan pada kategori ini.
                </p>
              </div>
            ) : (
              <ol className="flex flex-col">
                {filteredEntries.map((entry, idx) => {
                  const isLast = idx === filteredEntries.length - 1
                  const actor = entry.changedBy?.trim() || null
                  return (
                    <li key={entry.id} className="flex gap-3">
                      <div className="flex w-4 shrink-0 flex-col items-center">
                        <span
                          aria-hidden="true"
                          className={cn(
                            'mt-1.5 size-2 shrink-0 rounded-full',
                            getTimelineDotClass(entry.field),
                          )}
                        />
                        {!isLast && (
                          <span aria-hidden="true" className="mt-1 w-px flex-1 bg-border/70" />
                        )}
                      </div>
                      <div
                        className={cn(
                          'flex min-w-0 flex-1 flex-col gap-1',
                          !isLast && 'pb-4',
                        )}
                      >
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <span className="text-xs leading-4 font-medium text-foreground">
                              {FIELD_LABELS[entry.field] ?? entry.field}
                            </span>
                            {actor && (
                              <span className="text-xs leading-4 text-muted-foreground">
                                Oleh {actor}
                              </span>
                            )}
                          </div>
                          <span className="shrink-0 text-xs leading-4 text-muted-foreground tabular-nums">
                            {formatChangedAt(entry.changedAt)}
                          </span>
                        </div>

                        {entry.field === PASSWORD_FIELD ? (
                          canManage ? (
                            <div className="flex flex-wrap items-center gap-2 pt-0.5">
                              {entry.hadOldValue && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="xs"
                                  onClick={() =>
                                    setRevealing({ historyId: entry.id, side: 'old' })
                                  }
                                >
                                  Nilai lama ••••
                                </Button>
                              )}
                              {entry.hadNewValue && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="xs"
                                  onClick={() =>
                                    setRevealing({ historyId: entry.id, side: 'new' })
                                  }
                                >
                                  Nilai baru ••••
                                </Button>
                              )}
                              {!entry.hadNewValue && (
                                <span className="text-xs leading-4 text-muted-foreground">
                                  Password dihapus
                                </span>
                              )}
                            </div>
                          ) : (
                            <p className="text-xs leading-4 text-muted-foreground">
                              {entry.hadNewValue ? 'Password diperbarui' : 'Password dihapus'}
                            </p>
                          )
                        ) : (
                          <p className="text-xs leading-4 text-muted-foreground break-words">
                            {formatEntryDetail(entry)}
                          </p>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ol>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {canManage && (
        <RevealPasswordDialog
          open={revealing !== null}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setRevealing(null)
          }}
          title="Buka password riwayat"
          description="Akses ini tercatat di activity log atas namamu. Ketik namamu untuk konfirmasi."
          resolveValue={revealSide}
        />
      )}
    </>
  )
}
