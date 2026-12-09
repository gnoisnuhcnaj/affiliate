'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { type ColumnDef, type SortingState, useTable } from '@tanstack/react-table'
import { RefreshCw, Search } from 'lucide-react'
import { toast } from 'sonner'
import {
  Tabs as MotionTabs,
  TabsList as MotionTabsList,
  TabsTrigger as MotionTabsTrigger,
} from '@/components/motion/tabs'
import { MobileNavigationAvatar } from '@/components/mobile-navigation'
import { NewActionButton } from '@/components/new-action-button'
import {
  DataGrid,
  DataGridContainer,
  dataGridFeatures,
  type DataGridFeatures,
} from '@/components/reui/data-grid/data-grid'
import { DataGridColumnHeader } from '@/components/reui/data-grid/data-grid-column-header'
import { DataGridScrollArea } from '@/components/reui/data-grid/data-grid-scroll-area'
import { DataGridTableVirtual } from '@/components/reui/data-grid/data-grid-table-virtual'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useCurrentUser } from '@/hooks/use-current-user'
import type { AccountView } from '@/lib/api-accounts'
import { ACCOUNTS_API, AUTOMATE_TOOLS_API } from '@/lib/api-paths'
import { getBrokenDeviceSlotIssue, isDeviceSlotLive } from '@/lib/device-slot-types'
import { canManageDeviceConnections, hasPagePermission } from '@/lib/pages'
import { cn } from '@/lib/utils'
import { AccountAutomateToolLinkDialog } from './account-automate-tool-link-dialog'
import { AccountDetailSheet, formatAccountHandle } from './account-detail-sheet'
import { AccountFormDialog } from './account-form-dialog'
import {
  ConnectedSyncText,
  PhoneBrandTile,
  PlatformLogoMark,
  formatRelativeSyncedLabel,
  getPhoneBrand,
  showSyncedPhaseNow,
} from './accounts-shared-ui'
import { AgentAiPanel } from './agent-ai-panel'
import { AutomateToolsPanel } from './automate-tools-panel'
import { InternalInventoryConnections } from './internal-inventory-connections'
import { RevealPasswordDialog } from './reveal-password-dialog'

const FILTER_PLATFORMS = [
  { key: 'tiktok', label: 'TikTok' },
  { key: 'shopee', label: 'Shopee' },
  { key: 'instagram', label: 'Instagram' },
  { key: 'facebook', label: 'Facebook' },
  { key: 'threads', label: 'Threads' },
] as const

type AccountsPageTab = 'akun' | 'tools' | 'devices' | 'agent'

/**
 * Unified `/accounts` workspace:
 * - `Account` (1-row filter bar + 7-column ReUI DataGrid + right-side AccountDetailSheet)
 * - `Automate Tools` (Buffer & PostNify connections)
 * - `Devices` (Wadah Grup per Computer + Mobile Phone cards + right-side Sheets)
 * - `Agent AI` (Founder-only scoped permissions & Remote MCP setup)
 */
export function AccountRegistryPanel() {
  const { user } = useCurrentUser()
  const canEdit = user !== null && hasPagePermission(user, '/accounts', 'edit')
  const canManage = user !== null && hasPagePermission(user, '/accounts', 'manage')
  const canManageDevices = user !== null && canManageDeviceConnections(user)
  const isFounder = user?.accountLevel === 'founder'

  const [activeTab, setActiveTab] = useState<AccountsPageTab>('akun')
  const [requestedDeviceId, setRequestedDeviceId] = useState<string | null>(null)
  const [deviceAliases, setDeviceAliases] = useState<Record<string, string>>({})

  const [accounts, setAccounts] = useState<AccountView[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [search, setSearch] = useState('')
  const [platformFilter, setPlatformFilter] = useState<string>('all')
  const [showArchived, setShowArchived] = useState(false)
  const [checking, setChecking] = useState(false)
  const [engineNotice, setEngineNotice] = useState<string | null>(null)

  const [createDialogOpen, setCreateDialogOpen] = useState(false)
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null)
  const [revealing, setRevealing] = useState<AccountView | null>(null)
  const [revealMode, setRevealMode] = useState<'show' | 'copy'>('show')
  const [linkingFor, setLinkingFor] = useState<AccountView | null>(null)
  const [pendingUnlink, setPendingUnlink] = useState<AccountView | null>(null)

  const load = useCallback(async () => {
    try {
      const [res, prefRes] = await Promise.all([
        fetch(ACCOUNTS_API),
        fetch('/api/internal-inventory/preferences').catch(() => null),
      ])
      if (!res.ok) throw new Error()
      const data = (await res.json()) as { accounts?: AccountView[] }
      setAccounts(Array.isArray(data.accounts) ? data.accounts : [])
      if (prefRes?.ok) {
        const prefJson = (await prefRes.json().catch(() => null)) as {
          prefs?: { deviceAliases?: Record<string, string> }
        } | null
        if (prefJson?.prefs?.deviceAliases) {
          setDeviceAliases(prefJson.prefs.deviceAliases)
        }
      }
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => {
      void load()
    }, 0)
    return () => clearTimeout(timer)
  }, [load])

  useEffect(() => {
    if (canManage) return
    let cancelled = false
    fetch(AUTOMATE_TOOLS_API)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { engines?: Array<{ source: string | null; label: string }> } | null) => {
        if (cancelled) return
        const unconfigured = (data?.engines ?? []).filter((e) => e.source === null)
        setEngineNotice(
          unconfigured.length > 0
            ? `Automate Tools belum dikonfigurasi — minta admin mengisi kunci (${unconfigured
                .map((e) => e.label)
                .join(', ')}).`
            : null,
        )
      })
      .catch(() => setEngineNotice(null))
    return () => {
      cancelled = true
    }
  }, [canManage])

  const displayedEngineNotice = canManage ? null : engineNotice

  const archivedCount = useMemo(
    () => (accounts ?? []).filter((a) => Boolean(a.archivedAt)).length,
    [accounts],
  )

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (accounts ?? []).filter((acc) => {
      if (!showArchived && acc.archivedAt) return false
      if (platformFilter !== 'all' && acc.platform.toLowerCase() !== platformFilter) return false
      if (!q) return true
      const haystack =
        `${acc.username} ${acc.persona ?? ''} ${acc.pic ?? ''} ${acc.platform} ${acc.ktpName ?? ''}`.toLowerCase()
      return haystack.includes(q)
    })
  }, [accounts, showArchived, platformFilter, search])

  const selectedAccount = useMemo(
    () =>
      selectedAccountId !== null
        ? (accounts ?? []).find((a) => a.id === selectedAccountId) ?? null
        : null,
    [accounts, selectedAccountId],
  )

  const checkConnections = async () => {
    if (!canManage) return
    setChecking(true)
    try {
      const res = await fetch(`${ACCOUNTS_API}/sync-postnify`, { method: 'POST' })
      const data = (await res.json().catch(() => null)) as {
        connected?: number
        broken?: number
        mismatch?: number
        error?: string
      } | null
      if (!res.ok) {
        toast.error(data?.error ?? 'Gagal memeriksa koneksi')
        return
      }
      const connected = data?.connected ?? 0
      const broken = data?.broken ?? 0
      const mismatch = data?.mismatch ?? 0
      if (connected === 0 && broken === 0 && mismatch === 0) {
        toast.success('Belum ada akun yang disambungkan ke Automate Tools')
      } else {
        const parts = [`${connected} terhubung`, broken > 0 ? `${broken} terputus` : null]
        if (mismatch > 0) parts.push(`${mismatch} salah akun`)
        toast.success(parts.filter(Boolean).join(' · '))
      }
      showSyncedPhaseNow()
      void load()
    } catch {
      toast.error('Gagal memeriksa koneksi')
    } finally {
      setChecking(false)
    }
  }

  const unlinkConfirmed = async () => {
    if (!canManage) return
    const target = pendingUnlink
    setPendingUnlink(null)
    if (!target) return
    try {
      const res = await fetch(`${ACCOUNTS_API}/${target.id}/postnify`, { method: 'DELETE' })
      const data = (await res.json().catch(() => null)) as { error?: string } | null
      if (!res.ok) {
        toast.error(data?.error ?? 'Gagal melepaskan akun')
        return
      }
      toast.success('Akun dilepas dari Automate Tools')
      void load()
    } catch {
      toast.error('Gagal melepaskan akun')
    }
  }

  return (
    <Tabs
      value={activeTab}
      onValueChange={(value) => {
        const next = value as AccountsPageTab
        setActiveTab(next)
        if (next === 'akun') void load()
      }}
      className="flex flex-col gap-4"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-2xl leading-8 font-semibold tracking-tight">Account</h2>
        <MobileNavigationAvatar />
      </div>

      <TabsList variant="line">
        <TabsTrigger value="akun">Account</TabsTrigger>
        <TabsTrigger value="tools">Automate Tools</TabsTrigger>
        {canManageDevices && <TabsTrigger value="devices">Devices</TabsTrigger>}
        {isFounder && <TabsTrigger value="agent">Agent AI</TabsTrigger>}
      </TabsList>

      <TabsContent value="akun" className="flex min-w-0 flex-col gap-4">
        {/* Strict 1-row top control bar: Search + Platform pills + Archive Switch + Periksa Koneksi + + Account */}
        <div className="flex min-w-0 items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <div className="relative w-44 shrink-0 lg:w-56">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                aria-label="Cari akun"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari username atau PIC…"
                className="h-8 pl-9 text-xs"
              />
            </div>

            <MotionTabs
              variant="pill"
              value={platformFilter}
              onValueChange={setPlatformFilter}
              className="min-w-0 shrink"
            >
              <MotionTabsList
                aria-label="Filter platform"
                className="border border-border/60 bg-muted/40"
              >
                <MotionTabsTrigger value="all" className="px-2 py-1 text-xs leading-4">
                  Semua
                </MotionTabsTrigger>
                {FILTER_PLATFORMS.map((p) => (
                  <MotionTabsTrigger
                    key={p.key}
                    value={p.key}
                    className="px-2 py-1 text-xs leading-4"
                  >
                    {p.label}
                  </MotionTabsTrigger>
                ))}
              </MotionTabsList>
            </MotionTabs>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {canManage && (archivedCount > 0 || showArchived) && (
              <div className="flex shrink-0 items-center gap-2 pr-1">
                <Switch
                  id="toggle-show-archived-accounts"
                  checked={showArchived}
                  onCheckedChange={setShowArchived}
                />
                <label
                  htmlFor="toggle-show-archived-accounts"
                  className="cursor-pointer text-xs leading-4 whitespace-nowrap text-muted-foreground select-none"
                >
                  Arsip ({archivedCount})
                </label>
              </div>
            )}

            {canManage && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void checkConnections()}
                disabled={checking}
              >
                <RefreshCw className={cn(checking && 'animate-spin')} aria-hidden="true" />
                {checking ? 'Memeriksa…' : 'Periksa Koneksi'}
              </Button>
            )}

            {canEdit && (
              <NewActionButton size="sm" onClick={() => setCreateDialogOpen(true)}>
                + Account
              </NewActionButton>
            )}
          </div>
        </div>

        {displayedEngineNotice && (
          <p className="text-sm leading-5 text-muted-foreground">{displayedEngineNotice}</p>
        )}
        {failed && <p className="text-sm leading-5 text-destructive">Gagal memuat daftar akun.</p>}

        {!failed && accounts === null && (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        )}

        {accounts !== null && (accounts.length > 0 || search.trim() || platformFilter !== 'all') ? (
          <AccountTable
            accounts={filteredAccounts}
            canManage={canManage}
            checkingAccounts={checking}
            selectedAccountId={selectedAccount?.id ?? null}
            deviceAliases={deviceAliases}
            onSelectRow={(acc) => setSelectedAccountId(acc.id)}
          />
        ) : (
          accounts !== null && (
            <div className="flex items-center justify-center rounded-xl border border-dashed bg-card/50 py-10 text-xs leading-4 text-muted-foreground">
              {showArchived
                ? 'Belum ada akun sama sekali.'
                : 'Belum ada akun aktif. Tambahkan lewat tombol + Account.'}
            </div>
          )
        )}
      </TabsContent>

      <TabsContent value="tools" className="flex min-w-0 flex-col gap-4">
        <AutomateToolsPanel canManage={canManage} />
      </TabsContent>

      {canManageDevices && (
        <TabsContent value="devices" className="min-w-0 pt-1">
          <InternalInventoryConnections
            initialSelectedDeviceId={requestedDeviceId}
            onClearInitialDevice={() => setRequestedDeviceId(null)}
            onDeviceAliasesChange={setDeviceAliases}
          />
        </TabsContent>
      )}

      {isFounder && (
        <TabsContent value="agent" className="min-w-0 pt-1">
          <AgentAiPanel />
        </TabsContent>
      )}

      {/* Right-Side Account Detail Sheet */}
      <AccountDetailSheet
        account={selectedAccount}
        open={selectedAccount !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setSelectedAccountId(null)
        }}
        canEdit={canEdit}
        canManage={canManage}
        canManageDevices={canManageDevices}
        deviceAliases={deviceAliases}
        onChanged={() => void load()}
        onRevealPassword={(acc, mode) => {
          if (!canManage) return
          setRevealMode(mode)
          setRevealing(acc)
        }}
        onOpenLinkTool={(acc) => {
          if (canManage) setLinkingFor(acc)
        }}
        onOpenUnlinkTool={(acc) => {
          if (canManage) setPendingUnlink(acc)
        }}
        onJumpToDevice={(deviceId) => {
          if (!canManageDevices) return
          if (deviceId) setRequestedDeviceId(deviceId)
          setActiveTab('devices')
        }}
      />

      {canEdit && (
        <AccountFormDialog
          account={null}
          accounts={accounts ?? []}
          open={createDialogOpen}
          onOpenChange={setCreateDialogOpen}
          onChanged={() => void load()}
        />
      )}

      {canManage && (
        <RevealPasswordDialog
          open={revealing !== null}
          onOpenChange={(o) => !o && setRevealing(null)}
          mode={revealMode}
          title={
            revealMode === 'copy'
              ? `Salin password ${revealing?.username ?? ''}`
              : `Buka password ${revealing?.username ?? ''}`
          }
          description={
            revealMode === 'copy'
              ? 'Nilai disalin ke clipboard tanpa ditampilkan. Akses ini tercatat di activity log atas namamu.'
              : 'Akses ini tercatat di activity log atas namamu. Lanjutkan bila memang perlu.'
          }
          resolveValue={async (revealedBy) => {
            if (!revealing) return { error: 'Gagal membuka password' }
            try {
              const res = await fetch(`${ACCOUNTS_API}/${revealing.id}/reveal`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ revealedBy }),
              })
              const data = (await res.json()) as { password?: string; error?: string }
              if (!res.ok) return { error: data.error ?? 'Gagal membuka password' }
              return { value: data.password ?? '' }
            } catch {
              return { error: 'Gagal membuka password' }
            }
          }}
        />
      )}

      {canManage && (
        <AccountAutomateToolLinkDialog
          account={linkingFor}
          onClose={() => setLinkingFor(null)}
          onSaved={() => {
            setLinkingFor(null)
            void load()
          }}
        />
      )}

      {canManage && (
        <AlertDialog
          open={pendingUnlink !== null}
          onOpenChange={(open) => !open && setPendingUnlink(null)}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Lepas akun dari Automate Tools?</AlertDialogTitle>
              <AlertDialogDescription>
                {pendingUnlink?.username} tidak lagi bisa dipakai Auto Schedule. Baris antrean yang
                sudah ada tidak dihapus — hanya yang belum diproses yang akan ditolak saat
                disetujui.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Batal</AlertDialogCancel>
              <AlertDialogAction onClick={() => void unlinkConfirmed()}>Lepas</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </Tabs>
  )
}

function AccountTable({
  accounts,
  canManage,
  checkingAccounts,
  selectedAccountId,
  deviceAliases,
  onSelectRow,
}: {
  accounts: AccountView[]
  canManage: boolean
  checkingAccounts: boolean
  selectedAccountId: string | null
  deviceAliases: Record<string, string>
  onSelectRow: (account: AccountView) => void
}) {
  const [sorting, setSorting] = useState<SortingState>([])

  const columns = useMemo<ColumnDef<DataGridFeatures, AccountView>[]>(
    () => [
      {
        id: 'account',
        accessorKey: 'username',
        header: ({ column }) => <DataGridColumnHeader title="Account" column={column} />,
        cell: ({ row }) => {
          const a = row.original
          return (
            <div
              className={cn(
                'flex min-w-0 items-center gap-3 py-1',
                a.archivedAt && 'opacity-60',
              )}
            >
              <PlatformLogoMark platform={a.platform} size="md" className="rounded-full" />
              <div className="flex min-w-0 flex-col gap-0">
                <span className="truncate text-sm leading-5 font-semibold text-foreground">
                  {formatAccountHandle(a.username, a.platform)}
                </span>
                {a.persona && (
                  <span className="truncate text-xs leading-4 text-muted-foreground">
                    {a.persona}
                  </span>
                )}
              </div>
            </div>
          )
        },
        sortFn: 'text',
        size: 188,
        minSize: 164,
        meta: { fillWidth: true },
      },
      {
        id: 'pic',
        accessorFn: (a) => a.pic ?? '',
        header: ({ column }) => <DataGridColumnHeader title="PIC" column={column} />,
        cell: ({ row }) =>
          row.original.pic ? (
            <span className="text-sm leading-5 text-foreground">{row.original.pic}</span>
          ) : (
            <span className="text-sm leading-5 text-muted-foreground">—</span>
          ),
        sortFn: 'text',
        size: 88,
        minSize: 76,
      },
      {
        id: 'devices',
        accessorFn: (a) => {
          const slot = a.deviceSlot
          if (!slot) return ''
          const disp = deviceAliases[slot.deviceId]?.trim() || slot.deviceName
          return `${disp} Combo ${slot.slotNumber}`
        },
        header: ({ column }) => <DataGridColumnHeader title="Devices" column={column} />,
        cell: ({ row }) => {
          const a = row.original
          const platformKey = a.platform.toLowerCase()
          const slot = a.deviceSlot
          if (platformKey === 'threads' && !slot) {
            return (
              <div className="flex min-w-0 flex-col gap-0 py-1">
                <span className="truncate text-sm leading-5 font-medium text-foreground">
                  Server Auto Comment
                </span>
                <span className="text-xs leading-4 text-muted-foreground">Hermes Agent</span>
              </div>
            )
          }
          if (!slot) {
            return (
              <span className="text-xs leading-4 font-medium text-destructive">Not connected</span>
            )
          }
          const dispName = deviceAliases[slot.deviceId]?.trim() || slot.deviceName
          const live = isDeviceSlotLive(slot)
          const broken = getBrokenDeviceSlotIssue(slot, a.platform) !== null
          const connected = live && !broken

          return (
            <div className="flex min-w-0 items-center gap-2 py-1">
              <PhoneBrandTile
                brand={getPhoneBrand(`${slot.deviceName} ${dispName}`)}
                online={live}
                size="sm"
              />
              <div className="flex min-w-0 flex-col gap-0">
                <span className="truncate text-sm leading-5 font-medium text-foreground">
                  {dispName} · Combo {slot.slotNumber}
                </span>
                {connected ? (
                  <ConnectedSyncText
                    syncLabel={formatRelativeSyncedLabel(
                      slot.verifiedAt ?? slot.deviceLastSeenAt,
                    )}
                    stagger={row.index}
                    align="start"
                  />
                ) : (
                  <span className="text-xs leading-4 font-medium text-destructive">
                    Not connected
                  </span>
                )}
              </div>
            </div>
          )
        },
        sortFn: 'text',
        size: 212,
        minSize: 176,
      },
      {
        id: 'automate',
        accessorFn: (a) => (a.automateToolAccountId ? a.automateTool : ''),
        header: ({ column }) => <DataGridColumnHeader title="Automate Tools" column={column} />,
        cell: ({ row }) => {
          const a = row.original
          if (!a.automateToolAccountId) {
            return <span className="text-xs leading-4 text-muted-foreground">—</span>
          }
          const engineName = a.automateTool === 'buffer' ? 'Buffer' : 'PostNify'
          return (
            <div className="flex min-w-0 flex-col gap-0 py-1">
              <span className="truncate text-sm leading-5 font-medium text-foreground">
                {engineName}
              </span>
              {a.automateToolStatus === 'connected' ? (
                <ConnectedSyncText
                  syncLabel={formatRelativeSyncedLabel(a.automateToolCheckedAt)}
                  isSyncing={checkingAccounts}
                  stagger={row.index + 1}
                  align="start"
                />
              ) : a.automateToolStatus === 'broken' ? (
                <span className="text-xs leading-4 font-medium text-destructive">Error</span>
              ) : (
                <span className="text-xs leading-4 text-muted-foreground">Belum Cek</span>
              )}
            </div>
          )
        },
        sortFn: 'text',
        size: 164,
        minSize: 152,
      },
      {
        id: 'komisi',
        accessorFn: (a) => {
          const p = a.platform.toLowerCase()
          return p === 'tiktok' || p === 'shopee'
            ? `${a.ktpName ?? ''} ${a.commissionVerified}`
            : ''
        },
        header: ({ column }) => <DataGridColumnHeader title="Komisi" column={column} />,
        cell: ({ row }) => {
          const a = row.original
          const p = a.platform.toLowerCase()
          if (p !== 'tiktok' && p !== 'shopee') {
            return <span className="text-xs leading-4 text-muted-foreground">—</span>
          }

          const statusNode =
            a.commissionVerified === 'verified' ? (
              <span className="text-xs leading-4 font-medium text-success">Verified</span>
            ) : a.commissionVerified === 'unverified' ? (
              <span className="text-xs leading-4 font-medium text-destructive">Unverified</span>
            ) : (
              <span className="text-xs leading-4 text-muted-foreground">Belum Cek</span>
            )

          return (
            <div className="flex min-w-0 flex-col gap-0 py-1">
              {canManage && (
                <span
                  className={cn(
                    'truncate text-sm leading-5',
                    a.ktpName ? 'font-medium text-foreground' : 'text-muted-foreground',
                  )}
                >
                  {a.ktpName ?? 'Belum isi KTP'}
                </span>
              )}
              {statusNode}
            </div>
          )
        },
        sortFn: 'text',
        size: 164,
        minSize: 144,
      },
      {
        id: 'keranjang',
        accessorFn: (a) => (a.platform.toLowerCase() === 'tiktok' ? a.tiktokCartStatus : ''),
        header: ({ column }) => <DataGridColumnHeader title="Keranjang" column={column} />,
        cell: ({ row }) => {
          const a = row.original
          if (a.platform.toLowerCase() !== 'tiktok') {
            return <span className="text-xs leading-4 text-muted-foreground">—</span>
          }
          if (a.tiktokCartStatus === 'ready') {
            return <span className="text-xs leading-4 font-medium text-success">Siap</span>
          }
          if (a.tiktokCartStatus === 'not_ready') {
            return (
              <span className="text-xs leading-4 font-medium text-destructive">Belum Siap</span>
            )
          }
          return <span className="text-xs leading-4 text-muted-foreground">Belum Cek</span>
        },
        sortFn: 'text',
        size: 128,
        minSize: 120,
      },
      {
        id: 'status',
        accessorFn: (a) => (a.archivedAt ? 'arsip' : a.status),
        header: ({ column }) => <DataGridColumnHeader title="Status" column={column} />,
        cell: ({ row }) => {
          const a = row.original
          if (a.archivedAt) {
            return (
              <span className="text-xs leading-4 font-medium text-muted-foreground">Arsip</span>
            )
          }
          return (
            <div className="flex min-w-0 flex-col gap-0 py-1 text-xs leading-4">
              <span
                className={cn(
                  'font-medium',
                  a.status === 'active' ? 'text-success' : 'text-muted-foreground',
                )}
              >
                {a.status === 'active' ? 'Active' : 'Paused'}
              </span>
              {a.dailyLimit !== null && (
                <span className="text-muted-foreground tabular-nums">
                  Limit {a.dailyLimit}/hari
                </span>
              )}
            </div>
          )
        },
        sortFn: 'text',
        size: 124,
        minSize: 116,
      },
    ],
    [canManage, checkingAccounts, deviceAliases],
  )

  const table = useTable({
    features: dataGridFeatures,
    data: accounts,
    manualPagination: true,
    columns,
    getRowId: (a: AccountView) => a.id,
    state: { sorting },
    onSortingChange: setSorting,
  })

  return (
    <DataGrid
      table={table}
      recordCount={accounts.length}
      emptyMessage="Tidak ada akun yang cocok dengan pencarian atau filter ini."
      onRowClick={(row) => onSelectRow(row)}
      tableLayout={{
        width: 'fixed',
        columnsResizable: true,
        columnsMovable: true,
        headerSticky: true,
      }}
    >
      <div className="w-full" data-selected-account={selectedAccountId ?? undefined}>
        <Card className="overflow-hidden p-0">
          <DataGridContainer>
            <DataGridScrollArea
              className="h-[calc(100dvh-216px)] w-full [&_tbody_tr]:cursor-pointer"
              viewportClassName="overscroll-contain"
            >
              <DataGridTableVirtual />
            </DataGridScrollArea>
          </DataGridContainer>
        </Card>
      </div>
    </DataGrid>
  )
}
