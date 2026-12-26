'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { type ColumnDef, type SortingState, useTable } from '@tanstack/react-table'
import { LayoutGrid, RefreshCw, Search, TableIcon } from 'lucide-react'
import { toast } from 'sonner'
import {
  Tabs as MotionTabs,
  TabsList as MotionTabsList,
  TabsTrigger as MotionTabsTrigger,
} from '@/components/motion/tabs'
import { MobileNavigationTitle } from '@/components/mobile-navigation'
import { NewActionButton } from '@/components/new-action-button'
import { Badge } from '@/components/reui/badge'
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
import type { AccountView, TikTokCartStatus } from '@/lib/api-accounts'
import { ACCOUNTS_API, AUTOMATE_TOOLS_API } from '@/lib/api-paths'
import { accountIdentityKey } from '@/lib/auto-schedule'
import { getBrokenDeviceSlotIssue, isDeviceSlotLive } from '@/lib/device-slot-types'
import { canManageDeviceConnections, hasPagePermission } from '@/lib/pages'
import { cn } from '@/lib/utils'
import { AccountAutomateToolLinkDialog } from './account-automate-tool-link-dialog'
import {
  AccountDetailSheet,
  formatAccountHandle,
  normalizeAccountIdentity,
  type AccountCrossPostPref,
  type AccountCrossPostPrefsMap,
} from './account-detail-sheet'
import { AccountFormDialog } from './account-form-dialog'
import {
  AccountVaultCards,
  groupAccountsIntoVaultCards,
  matchesVaultCardFilters,
  type VaultQuickFilter,
} from './account-vault-cards'
import {
  ConnectedSyncText,
  PhoneBrandTile,
  PlatformLogoMark,
  formatRelativeSyncedLabel,
  getPhoneBrand,
  showSyncedPhaseNow,
} from './accounts-shared-ui'
import { RevealPasswordDialog } from './reveal-password-dialog'

function AccountsTabSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-48 w-full" />
    </div>
  )
}

const AutomateToolsPanel = dynamic(
  () => import('./automate-tools-panel').then((mod) => mod.AutomateToolsPanel),
  { ssr: false, loading: () => <AccountsTabSkeleton /> },
)
const InternalInventoryConnections = dynamic(
  () =>
    import('./internal-inventory-connections').then((mod) => mod.InternalInventoryConnections),
  { ssr: false, loading: () => <AccountsTabSkeleton /> },
)
const AgentAiPanel = dynamic(
  () => import('./agent-ai-panel').then((mod) => mod.AgentAiPanel),
  { ssr: false, loading: () => <AccountsTabSkeleton /> },
)

const FILTER_PLATFORMS = [
  { key: 'tiktok', label: 'TikTok' },
  { key: 'shopee', label: 'Shopee' },
  { key: 'instagram', label: 'Instagram' },
  { key: 'facebook', label: 'Facebook' },
  { key: 'threads', label: 'Threads' },
] as const

type AccountsPageTab = 'akun' | 'tools' | 'devices' | 'agent'
type AccountViewMode = 'cards' | 'table'

const VAULT_QUICK_FILTERS: ReadonlyArray<{ key: VaultQuickFilter; label: string }> = [
  { key: 'all', label: 'Semua' },
  { key: 'auto_ig', label: 'Auto-post IG' },
  { key: 'cart_ready', label: 'Keranjang Aktif' },
  { key: 'upload_only', label: 'Keranjang Tidak Aktif' },
  { key: 'offline', label: 'HP Offline' },
]

function normalizeCrossPostPrefsPayload(
  raw: Record<string, { instagramToFacebook?: boolean; instagramToThreads?: boolean }>,
): AccountCrossPostPrefsMap {
  const out: AccountCrossPostPrefsMap = {}
  for (const [key, value] of Object.entries(raw)) {
    const normalizedKey = normalizeAccountIdentity(key)
    if (!normalizedKey) continue
    out[normalizedKey] = {
      instagramToFacebook: Boolean(value?.instagramToFacebook),
      instagramToThreads: Boolean(value?.instagramToThreads),
    }
  }
  return out
}

function getCrossPostBadgeLabel(
  platform: string,
  username: string,
  prefs: AccountCrossPostPrefsMap,
  groupName?: string | null,
): string | null {
  const identity = accountIdentityKey({ username, groupName })
  if (!identity || !Object.hasOwn(prefs, identity)) return null
  const entry = prefs[identity]
  if (!entry) return null
  const p = platform.toLowerCase()
  if (p === 'instagram') {
    if (entry.instagramToFacebook && entry.instagramToThreads) return 'Auto → FB & Threads'
    if (entry.instagramToFacebook) return 'Auto → FB'
    if (entry.instagramToThreads) return 'Auto → Threads'
    return null
  }
  if (p === 'facebook' && entry.instagramToFacebook) return 'Auto dari IG'
  if (p === 'threads' && entry.instagramToThreads) return 'Auto dari IG'
  return null
}

export interface AccountRegistryPanelProps {
  /** Opens on this tab, for links from the app on the PC. */
  initialTab?: AccountsPageTab
  /** Server-prefetched account rows so `/accounts` paints complete without an initial client waterfall. */
  initialAccounts?: AccountView[]
  /** Server-prefetched per-identity Instagram cross-post prefs so badges paint without a client waterfall. */
  initialCrossPostPrefs?: AccountCrossPostPrefsMap
}

/**
 * Unified `/accounts` workspace:
 * - `Account` (Kartu Vault `Per Akun` default view + 7-column `Tabel` ReUI DataGrid + right-side AccountDetailSheet)
 * - `Automate Tools` (Buffer & PostNify connections)
 * - `Devices` (Wadah Grup per Computer + Mobile Phone cards + right-side Sheets)
 * - `Agent AI` (Founder-only scoped permissions & Remote MCP setup)
 */
export function AccountRegistryPanel({
  initialAccounts,
  initialCrossPostPrefs,
  initialTab = 'akun',
}: AccountRegistryPanelProps = {}) {
  const { user } = useCurrentUser()
  const canEdit = user !== null && hasPagePermission(user, '/accounts', 'edit')
  const canManage = user !== null && hasPagePermission(user, '/accounts', 'manage')
  const canManageDevices = user !== null && canManageDeviceConnections(user)
  const isFounder = user?.accountLevel === 'founder'

  const [activeTab, setActiveTab] = useState<AccountsPageTab>(initialTab)
  const [accountViewMode, setAccountViewMode] = useState<AccountViewMode>('cards')
  const [vaultQuickFilter, setVaultQuickFilter] = useState<VaultQuickFilter>('all')
  const [requestedDeviceId, setRequestedDeviceId] = useState<string | null>(null)
  const [deviceAliases, setDeviceAliases] = useState<Record<string, string>>({})

  const [accounts, setAccounts] = useState<AccountView[] | null>(() => initialAccounts ?? null)
  const hasInitialAccountsRef = useRef(initialAccounts !== undefined)
  const [crossPostPrefs, setCrossPostPrefs] = useState<AccountCrossPostPrefsMap>(
    () => (initialCrossPostPrefs ? normalizeCrossPostPrefsPayload(initialCrossPostPrefs) : {}),
  )
  const hasInitialCrossPostPrefsRef = useRef(initialCrossPostPrefs !== undefined)
  const [failed, setFailed] = useState(false)
  const [search, setSearch] = useState('')
  const [platformFilter, setPlatformFilter] = useState<string>('all')
  const [showArchived, setShowArchived] = useState(false)
  const [checking, setChecking] = useState(false)
  const [engineNotice, setEngineNotice] = useState<string | null>(null)

  const [createDialogOpen, setCreateDialogOpen] = useState(false)
  const [createDefaults, setCreateDefaults] = useState<{
    platform?: string
    username?: string
    groupName?: string | null
  } | null>(null)
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null)
  const [revealing, setRevealing] = useState<AccountView | null>(null)
  const [revealMode, setRevealMode] = useState<'show' | 'copy'>('show')
  const [linkingFor, setLinkingFor] = useState<AccountView | null>(null)
  const [pendingUnlink, setPendingUnlink] = useState<AccountView | null>(null)

  const loadDeviceAliases = useCallback(async () => {
    try {
      const prefRes = await fetch('/api/internal-inventory/preferences')
      if (!prefRes.ok) return
      const prefJson = (await prefRes.json().catch(() => null)) as {
        prefs?: { deviceAliases?: Record<string, string> }
      } | null
      if (prefJson?.prefs?.deviceAliases) {
        setDeviceAliases(prefJson.prefs.deviceAliases)
      }
    } catch {
      // Optional device alias enrichment; raw device names still display safely.
    }
  }, [])

  const loadCrossPostPrefs = useCallback(async () => {
    try {
      const res = await fetch('/api/accounts/cross-post', { cache: 'no-store' })
      if (!res.ok) return
      const json = (await res.json().catch(() => null)) as {
        prefs?: Record<string, { instagramToFacebook?: boolean; instagramToThreads?: boolean }>
      } | null
      if (json && typeof json.prefs === 'object' && json.prefs !== null) {
        setCrossPostPrefs(normalizeCrossPostPrefsPayload(json.prefs))
      }
    } catch {
      // Optional cross-post indicator enrichment; badges stay safely hidden on transient errors.
    }
  }, [])

  const load = useCallback(async () => {
    try {
      const [res, prefRes, crossPostRes] = await Promise.all([
        fetch(ACCOUNTS_API),
        fetch('/api/internal-inventory/preferences').catch(() => null),
        fetch('/api/accounts/cross-post', { cache: 'no-store' }).catch(() => null),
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
      if (crossPostRes?.ok) {
        const crossPostJson = (await crossPostRes.json().catch(() => null)) as {
          prefs?: Record<string, { instagramToFacebook?: boolean; instagramToThreads?: boolean }>
        } | null
        if (crossPostJson && typeof crossPostJson.prefs === 'object' && crossPostJson.prefs !== null) {
          setCrossPostPrefs(normalizeCrossPostPrefsPayload(crossPostJson.prefs))
        }
      }
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => {
      if (hasInitialAccountsRef.current) {
        void loadDeviceAliases()
        if (!hasInitialCrossPostPrefsRef.current) {
          void loadCrossPostPrefs()
        }
      } else {
        void load()
      }
    }, 0)
    return () => clearTimeout(timer)
  }, [load, loadDeviceAliases, loadCrossPostPrefs])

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

  const visibleAccounts = useMemo(
    () => (accounts ?? []).filter((acc) => showArchived || !acc.archivedAt),
    [accounts, showArchived],
  )

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase()
    return visibleAccounts.filter((acc) => {
      if (platformFilter !== 'all' && acc.platform.toLowerCase() !== platformFilter) return false
      if (!q) return true
      const slot = acc.deviceSlot
      const deviceAlias = slot ? (deviceAliases[slot.deviceId]?.trim() ?? '') : ''
      const deviceName = slot?.deviceName ?? ''
      const haystack = [
        acc.username,
        `@${acc.username.replace(/^@+/, '')}`,
        acc.groupName ?? '',
        acc.persona ?? '',
        acc.pic ?? '',
        acc.platform,
        acc.ktpName ?? '',
        deviceName,
        deviceAlias,
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(q)
    })
  }, [visibleAccounts, platformFilter, search, deviceAliases])

  const filteredVaultGroups = useMemo(() => {
    const grouped = groupAccountsIntoVaultCards(visibleAccounts)
    return grouped.filter((group) =>
      matchesVaultCardFilters(group, {
        query: search,
        quickFilter: vaultQuickFilter,
        crossPostPrefs,
        deviceAliases,
      }),
    )
  }, [visibleAccounts, search, vaultQuickFilter, crossPostPrefs, deviceAliases])

  const selectedAccount = useMemo(
    () =>
      selectedAccountId !== null
        ? (accounts ?? []).find((a) => a.id === selectedAccountId) ?? null
        : null,
    [accounts, selectedAccountId],
  )

  const siblingAccounts = useMemo(() => {
    if (!selectedAccount) return []
    const identity = accountIdentityKey(selectedAccount)
    if (!identity) return [selectedAccount]
    return (accounts ?? []).filter((acc) => {
      if (accountIdentityKey(acc) !== identity) return false
      if (acc.archivedAt && !showArchived && acc.id !== selectedAccount.id) return false
      return true
    })
  }, [accounts, selectedAccount, showArchived])

  const handleCrossPostUpdated = useCallback(
    (identity: string, next: AccountCrossPostPref) => {
      const normalized = normalizeAccountIdentity(identity)
      if (!normalized) return
      setCrossPostPrefs((prev) => {
        const updated = { ...prev }
        if (!next.instagramToFacebook && !next.instagramToThreads) {
          delete updated[normalized]
        } else {
          updated[normalized] = next
        }
        return updated
      })
    },
    [],
  )

  const handleTikTokCartUpdated = useCallback(
    (accountId: string, nextStatus: TikTokCartStatus) => {
      setAccounts((prev) =>
        prev
          ? prev.map((acc) =>
              acc.id === accountId ? { ...acc, tiktokCartStatus: nextStatus } : acc,
            )
          : prev,
      )
    },
    [],
  )

  const handleAddPlatformFromVault = useCallback(
    (platform: string, username: string, groupName: string | null) => {
      setCreateDefaults({ platform, username, groupName })
      setCreateDialogOpen(true)
    },
    [],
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
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-2xl leading-8 font-semibold tracking-tight">
          <MobileNavigationTitle>Account</MobileNavigationTitle>
        </h2>
        {activeTab === 'akun' && (
          <div
            role="tablist"
            aria-label="Tampilan Account"
            className="flex flex-wrap items-center gap-1.5"
          >
            <Button
              type="button"
              role="tab"
              aria-selected={accountViewMode === 'cards'}
              size="sm"
              variant={accountViewMode === 'cards' ? 'default' : 'outline'}
              className="h-8 rounded-full px-3 text-xs font-medium"
              onClick={() => setAccountViewMode('cards')}
            >
              <LayoutGrid className="size-3.5" aria-hidden="true" />
              <span>Per Akun</span>
            </Button>
            <Button
              type="button"
              role="tab"
              aria-selected={accountViewMode === 'table'}
              size="sm"
              variant={accountViewMode === 'table' ? 'default' : 'outline'}
              className="h-8 rounded-full px-3 text-xs font-medium"
              onClick={() => setAccountViewMode('table')}
            >
              <TableIcon className="size-3.5" aria-hidden="true" />
              <span>Tabel</span>
            </Button>
          </div>
        )}
      </div>

      <TabsList variant="line">
        <TabsTrigger value="akun">Account</TabsTrigger>
        <TabsTrigger value="tools">Automate Tools</TabsTrigger>
        {canManageDevices && <TabsTrigger value="devices">Devices</TabsTrigger>}
        {isFounder && <TabsTrigger value="agent">Agent AI</TabsTrigger>}
      </TabsList>

      <TabsContent value="akun" className="flex min-w-0 flex-col gap-4">
        {/* Responsive top control bar: Search + Platform pills + Archive Switch + Periksa Koneksi + + Account */}
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 grow basis-full flex-wrap items-center gap-2 sm:basis-0">
            <div className="relative w-full shrink-0 sm:w-44 lg:w-56">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                aria-label="Cari akun"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari username, PIC, atau HP…"
                className="h-8 pl-9 text-xs"
              />
            </div>

            <div className="max-w-full min-w-0 overflow-x-auto">
              {accountViewMode === 'cards' ? (
                <MotionTabs
                  variant="pill"
                  value={vaultQuickFilter}
                  onValueChange={(value) => setVaultQuickFilter(value as VaultQuickFilter)}
                  className="max-w-full min-w-0 shrink"
                >
                  <MotionTabsList
                    aria-label="Filter cepat akun"
                    className="border border-border/60 bg-muted/40"
                  >
                    {VAULT_QUICK_FILTERS.map((filter) => (
                      <MotionTabsTrigger
                        key={filter.key}
                        value={filter.key}
                        className="px-2.5 py-1 text-xs leading-4"
                      >
                        {filter.label}
                      </MotionTabsTrigger>
                    ))}
                  </MotionTabsList>
                </MotionTabs>
              ) : (
                <MotionTabs
                  variant="pill"
                  value={platformFilter}
                  onValueChange={setPlatformFilter}
                  className="max-w-full min-w-0 shrink"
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
              )}
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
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
              <NewActionButton
                size="sm"
                onClick={() => {
                  setCreateDefaults(null)
                  setCreateDialogOpen(true)
                }}
              >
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

        {accounts !== null &&
        (visibleAccounts.length > 0 ||
          search.trim() !== '' ||
          (accountViewMode === 'cards' ? vaultQuickFilter !== 'all' : platformFilter !== 'all')) ? (
          accountViewMode === 'cards' ? (
            <AccountVaultCards
              groups={filteredVaultGroups}
              canEdit={canEdit}
              deviceAliases={deviceAliases}
              crossPostPrefs={crossPostPrefs}
              onSelectAccount={(acc) => setSelectedAccountId(acc.id)}
              onAddPlatform={handleAddPlatformFromVault}
              onCrossPostUpdated={handleCrossPostUpdated}
              onTikTokCartUpdated={handleTikTokCartUpdated}
            />
          ) : (
            <AccountTable
              accounts={filteredAccounts}
              canManage={canManage}
              checkingAccounts={checking}
              selectedAccountId={selectedAccount?.id ?? null}
              deviceAliases={deviceAliases}
              crossPostPrefs={crossPostPrefs}
              onSelectRow={(acc) => setSelectedAccountId(acc.id)}
            />
          )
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
        siblingAccounts={siblingAccounts}
        onSelectAccount={(acc) => setSelectedAccountId(acc.id)}
        onCrossPostUpdated={handleCrossPostUpdated}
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
          defaultPlatform={createDefaults?.platform ?? null}
          defaultUsername={createDefaults?.username ?? null}
          defaultGroupName={createDefaults?.groupName ?? null}
          open={createDialogOpen}
          onOpenChange={(nextOpen) => {
            setCreateDialogOpen(nextOpen)
            if (!nextOpen) setCreateDefaults(null)
          }}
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

interface AccountTableRow {
  account: AccountView
  crossPostBadgeLabel: string | null
  deviceDisplayName: string | null
  checking: boolean
}

function AccountTable({
  accounts,
  canManage,
  checkingAccounts,
  selectedAccountId,
  deviceAliases,
  crossPostPrefs,
  onSelectRow,
}: {
  accounts: AccountView[]
  canManage: boolean
  checkingAccounts: boolean
  selectedAccountId: string | null
  deviceAliases: Record<string, string>
  crossPostPrefs: AccountCrossPostPrefsMap
  onSelectRow: (account: AccountView) => void
}) {
  const [sorting, setSorting] = useState<SortingState>([])

  // Precompute visual enrichments per row so virtualized memoized rows always repaint
  // immediately when cross-post prefs, device aliases, or connection sync state change.
  const tableData = useMemo<AccountTableRow[]>(
    () =>
      accounts.map((account) => {
        const slot = account.deviceSlot
        return {
          account,
          crossPostBadgeLabel: getCrossPostBadgeLabel(
            account.platform,
            account.username,
            crossPostPrefs,
            account.groupName,
          ),
          deviceDisplayName: slot
            ? deviceAliases[slot.deviceId]?.trim() || slot.deviceName
            : null,
          checking: checkingAccounts,
        }
      }),
    [accounts, crossPostPrefs, deviceAliases, checkingAccounts],
  )

  const columns = useMemo<ColumnDef<DataGridFeatures, AccountTableRow>[]>(
    () => [
      {
        id: 'account',
        accessorFn: (row) => row.account.username,
        header: ({ column }) => <DataGridColumnHeader title="Account" column={column} />,
        cell: ({ row }) => {
          const { account: a, crossPostBadgeLabel } = row.original
          return (
            <div
              className={cn(
                'flex min-w-0 items-center gap-3 py-1',
                a.archivedAt && 'opacity-60',
              )}
            >
              <PlatformLogoMark platform={a.platform} size="md" className="rounded-full" />
              <div className="flex min-w-0 flex-col gap-0.5">
                <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <span className="truncate text-sm leading-5 font-semibold text-foreground">
                    {formatAccountHandle(a.username, a.platform)}
                  </span>
                  {crossPostBadgeLabel && (
                    <Badge
                      variant="info-light"
                      size="sm"
                      radius="full"
                      className="shrink-0 px-1.5"
                    >
                      {crossPostBadgeLabel}
                    </Badge>
                  )}
                </div>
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
        size: 236,
        minSize: 188,
        meta: { fillWidth: true },
      },
      {
        id: 'pic',
        accessorFn: (row) => row.account.pic ?? '',
        header: ({ column }) => <DataGridColumnHeader title="PIC" column={column} />,
        cell: ({ row }) =>
          row.original.account.pic ? (
            <span className="text-sm leading-5 text-foreground">{row.original.account.pic}</span>
          ) : (
            <span className="text-sm leading-5 text-muted-foreground">—</span>
          ),
        sortFn: 'text',
        size: 88,
        minSize: 76,
      },
      {
        id: 'devices',
        accessorFn: (row) => {
          const slot = row.account.deviceSlot
          if (!slot) return ''
          const disp = row.deviceDisplayName ?? slot.deviceName
          return `${disp} Combo ${slot.slotNumber}`
        },
        header: ({ column }) => <DataGridColumnHeader title="Devices" column={column} />,
        cell: ({ row }) => {
          const { account: a, deviceDisplayName } = row.original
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
          const dispName = deviceDisplayName ?? slot.deviceName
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
        accessorFn: (row) => (row.account.automateToolAccountId ? row.account.automateTool : ''),
        header: ({ column }) => <DataGridColumnHeader title="Automate Tools" column={column} />,
        cell: ({ row }) => {
          const { account: a, checking } = row.original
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
                  isSyncing={checking}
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
        accessorFn: (row) => {
          const a = row.account
          const p = a.platform.toLowerCase()
          return p === 'tiktok' || p === 'shopee'
            ? `${a.ktpName ?? ''} ${a.commissionVerified}`
            : ''
        },
        header: ({ column }) => <DataGridColumnHeader title="Komisi" column={column} />,
        cell: ({ row }) => {
          const a = row.original.account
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
        accessorFn: (row) => {
          const p = row.account.platform.toLowerCase()
          return p === 'tiktok' || p === 'shopee' || p === 'instagram' || p === 'facebook'
            ? row.account.tiktokCartStatus === 'ready'
              ? 'ready'
              : 'not_ready'
            : ''
        },
        header: ({ column }) => <DataGridColumnHeader title="Keranjang" column={column} />,
        cell: ({ row }) => {
          const a = row.original.account
          const p = a.platform.toLowerCase()
          if (p !== 'tiktok' && p !== 'shopee' && p !== 'instagram' && p !== 'facebook') {
            return <span className="text-xs leading-4 text-muted-foreground">—</span>
          }
          if (a.tiktokCartStatus === 'ready') {
            return <span className="text-xs leading-4 font-medium text-success">Aktif</span>
          }
          return <span className="text-xs leading-4 text-muted-foreground">Tidak Aktif</span>
        },
        sortFn: 'text',
        size: 132,
        minSize: 124,
      },
      {
        id: 'status',
        accessorFn: (row) => (row.account.archivedAt ? 'arsip' : row.account.status),
        header: ({ column }) => <DataGridColumnHeader title="Status" column={column} />,
        cell: ({ row }) => {
          const a = row.original.account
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
    [canManage],
  )

  const table = useTable({
    features: dataGridFeatures,
    data: tableData,
    manualPagination: true,
    columns,
    getRowId: (row: AccountTableRow) => row.account.id,
    state: { sorting },
    onSortingChange: setSorting,
  })

  return (
    <DataGrid
      table={table}
      recordCount={accounts.length}
      emptyMessage="Tidak ada akun yang cocok dengan pencarian atau filter ini."
      onRowClick={(row) => onSelectRow(row.account)}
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
