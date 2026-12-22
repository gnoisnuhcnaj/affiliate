'use client'

import { useState } from 'react'
import { Link2, Lock } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card'
import type { AccountView, TikTokCartStatus } from '@/lib/api-accounts'
import { ACCOUNTS_API } from '@/lib/api-paths'
import { accountIdentityKey } from '@/lib/auto-schedule'
import { getBrokenDeviceSlotIssue, isDeviceSlotLive } from '@/lib/device-slot-types'
import { cn } from '@/lib/utils'
import {
  formatAccountHandle,
  normalizeAccountIdentity,
  type AccountCrossPostPref,
  type AccountCrossPostPrefsMap,
} from './account-detail-sheet'
import { PlatformLogoMark } from './accounts-shared-ui'

export type VaultQuickFilter = 'all' | 'auto_ig' | 'cart_ready' | 'upload_only' | 'offline'

const VAULT_CARD_PLATFORMS = [
  { key: 'instagram', label: 'Instagram', treeRole: 'parent' },
  { key: 'facebook', label: 'Facebook', treeRole: 'child-middle' },
  { key: 'threads', label: 'Threads', treeRole: 'child-last' },
  { key: 'tiktok', label: 'TikTok', treeRole: 'root' },
  { key: 'shopee', label: 'Shopee', treeRole: 'root' },
] as const

type VaultCardPlatformKey = (typeof VAULT_CARD_PLATFORMS)[number]['key']

const CART_ENABLED_PLATFORMS = new Set<string>(['instagram', 'facebook', 'tiktok', 'shopee'])

const PLATFORM_LABELS_BY_KEY: Record<string, string> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  threads: 'Threads',
  tiktok: 'TikTok',
  shopee: 'Shopee',
}

const TIKTOK_CART_LABELS: Record<TikTokCartStatus, string> = {
  ready: 'Aktif',
  not_ready: 'Tidak Aktif',
  unreviewed: 'Tidak Aktif',
}

const NEXT_TIKTOK_CART_STATUS: Record<TikTokCartStatus, TikTokCartStatus> = {
  ready: 'not_ready',
  not_ready: 'ready',
  unreviewed: 'ready',
}

const EMPTY_CROSSPOST: AccountCrossPostPref = {
  instagramToFacebook: false,
  instagramToThreads: false,
}

export interface AccountVaultGroup {
  /** Normalized identity key (uses `groupName` when set, else `username`, or fallback account ID). */
  identity: string
  /** Display heading for the Vault Card (custom `groupName` when set, else `@username`). */
  displayHandle: string
  /** Explicit shared group name if set on any account in this group. */
  groupName: string | null
  /** Best raw username to pre-fill AccountFormDialog (prefers active TikTok row). */
  prefillUsername: string
  /** All accounts belonging to this identity group. */
  accounts: AccountView[]
  /** Primary account per known platform key (active preferred over archived). */
  byPlatform: Partial<Record<VaultCardPlatformKey, AccountView>>
  /** Default account opened when clicking card chrome or `Detail Vault →`. */
  primaryAccount: AccountView
  /** Number of rows with a stored password. */
  savedPasswordCount: number
  /** Whether every account in this identity group is archived. */
  allArchived: boolean
}

/**
 * True when an account's device column is healthy (Threads Hermes server fallback,
 * or a bound mobile phone slot that is live and has no broken session issue).
 */
export function isAccountDeviceHealthy(acc: AccountView): boolean {
  const platform = acc.platform.toLowerCase()
  const slot = acc.deviceSlot ?? null
  if (platform === 'threads' && !slot) return true
  if (!slot) return false
  return isDeviceSlotLive(slot) && getBrokenDeviceSlotIssue(slot, acc.platform) === null
}

/**
 * Groups flat registry rows by canonical cross-platform identity (`groupName` when
 * set, otherwise normalized `username`) while preserving first-seen order.
 */
export function groupAccountsIntoVaultCards(accounts: readonly AccountView[]): AccountVaultGroup[] {
  const buckets = new Map<string, AccountView[]>()

  for (const acc of accounts) {
    const key = accountIdentityKey(acc) || acc.id
    const existing = buckets.get(key)
    if (existing) {
      existing.push(acc)
    } else {
      buckets.set(key, [acc])
    }
  }

  const groups: AccountVaultGroup[] = []
  for (const [identity, list] of buckets.entries()) {
    const byPlatform: Partial<Record<VaultCardPlatformKey, AccountView>> = {}
    for (const acc of list) {
      const pKey = acc.platform.toLowerCase() as VaultCardPlatformKey
      if (!VAULT_CARD_PLATFORMS.some((entry) => entry.key === pKey)) continue
      const current = byPlatform[pKey]
      if (!current || (Boolean(current.archivedAt) && !acc.archivedAt)) {
        byPlatform[pKey] = acc
      }
    }

    const tiktokRow = byPlatform.tiktok
    const instagramRow = byPlatform.instagram
    const canonicalSource =
      (tiktokRow && !tiktokRow.archivedAt ? tiktokRow : null) ??
      (instagramRow && !instagramRow.archivedAt ? instagramRow : null) ??
      list.find((item) => !item.archivedAt) ??
      list[0]

    const explicitGroupName =
      canonicalSource.groupName?.trim() ||
      list.find((item) => !item.archivedAt && item.groupName?.trim())?.groupName?.trim() ||
      list.find((item) => item.groupName?.trim())?.groupName?.trim() ||
      null

    const rawHandle = canonicalSource.username.trim()
    const stripped = rawHandle.replace(/^@+/, '')
    const displayHandle = explicitGroupName ?? (stripped ? `@${stripped}` : `@${identity}`)

    const primaryAccount =
      VAULT_CARD_PLATFORMS.map((entry) => byPlatform[entry.key]).find(
        (candidate): candidate is AccountView => Boolean(candidate && !candidate.archivedAt),
      ) ??
      VAULT_CARD_PLATFORMS.map((entry) => byPlatform[entry.key]).find(
        (candidate): candidate is AccountView => Boolean(candidate),
      ) ??
      list[0]

    const savedPasswordCount = list.filter((item) => item.hasPassword).length
    const allArchived = list.every((item) => Boolean(item.archivedAt))

    groups.push({
      identity,
      displayHandle,
      groupName: explicitGroupName,
      prefillUsername: rawHandle || stripped,
      accounts: list,
      byPlatform,
      primaryAccount,
      savedPasswordCount,
      allArchived,
    })
  }

  return groups
}

/**
 * Evaluates whether a Vault Card group matches the active search query and quick filter.
 */
export function matchesVaultCardFilters(
  group: AccountVaultGroup,
  options: {
    query: string
    quickFilter: VaultQuickFilter
    crossPostPrefs: AccountCrossPostPrefsMap
    deviceAliases: Record<string, string>
  },
): boolean {
  const { query, quickFilter, crossPostPrefs, deviceAliases } = options
  const pref = Object.hasOwn(crossPostPrefs, group.identity)
    ? crossPostPrefs[group.identity]
    : undefined

  if (quickFilter === 'auto_ig') {
    if (!pref?.instagramToFacebook && !pref?.instagramToThreads) return false
  } else if (quickFilter === 'cart_ready') {
    if (
      !group.accounts.some(
        (acc) =>
          CART_ENABLED_PLATFORMS.has(acc.platform.toLowerCase()) &&
          acc.tiktokCartStatus === 'ready',
      )
    ) {
      return false
    }
  } else if (quickFilter === 'upload_only') {
    if (
      !group.accounts.some(
        (acc) =>
          CART_ENABLED_PLATFORMS.has(acc.platform.toLowerCase()) &&
          acc.tiktokCartStatus !== 'ready',
      )
    ) {
      return false
    }
  } else if (quickFilter === 'offline') {
    if (!group.accounts.some((acc) => !isAccountDeviceHealthy(acc))) {
      return false
    }
  }

  const q = query.trim().toLowerCase()
  if (!q) return true

  if (group.displayHandle.toLowerCase().includes(q) || group.identity.includes(q)) {
    return true
  }

  return group.accounts.some((acc) => {
    const slot = acc.deviceSlot
    const deviceAlias = slot ? (deviceAliases[slot.deviceId]?.trim() ?? '') : ''
    const deviceName = slot?.deviceName ?? ''
    const haystack = [
      acc.username,
      `@${acc.username.replace(/^@+/, '')}`,
      acc.groupName ?? '',
      acc.persona ?? '',
      acc.pic ?? '',
      acc.ktpName ?? '',
      acc.platform,
      deviceName,
      deviceAlias,
    ]
      .join(' ')
      .toLowerCase()
    return haystack.includes(q)
  })
}

export interface AccountVaultCardsProps {
  groups: readonly AccountVaultGroup[]
  canEdit: boolean
  deviceAliases: Record<string, string>
  crossPostPrefs: AccountCrossPostPrefsMap
  onSelectAccount: (account: AccountView) => void
  onAddPlatform: (platform: string, username: string, groupName: string | null) => void
  onCrossPostUpdated: (identity: string, next: AccountCrossPostPref) => void
  onTikTokCartUpdated: (accountId: string, nextStatus: TikTokCartStatus) => void
}

/**
 * Per-identity Kartu Vault grid (`Per Akun` front view on `/accounts`):
 * - Ultra-clean `@username`-only extra-large card header.
 * - 4 independent rounded-full pill columns: `Platform`, `Komisi`, `Keranjang`, `Devices`.
 * - Instagram parent with indented curved L-tree connectors to Facebook & Threads,
 *   each carrying an inline clickable `Link2` auto-post toggle.
 */
export function AccountVaultCards({
  groups,
  canEdit,
  deviceAliases,
  crossPostPrefs,
  onSelectAccount,
  onAddPlatform,
  onCrossPostUpdated,
  onTikTokCartUpdated,
}: AccountVaultCardsProps) {
  const [savingCrossPostIdentities, setSavingCrossPostIdentities] = useState<ReadonlySet<string>>(
    () => new Set(),
  )
  const [savingCartIds, setSavingCartIds] = useState<ReadonlySet<string>>(() => new Set())

  const handleToggleCrossPost = async (
    group: AccountVaultGroup,
    target: 'facebook' | 'threads',
  ) => {
    if (!canEdit || savingCrossPostIdentities.has(group.identity)) return

    const currentPref = Object.hasOwn(crossPostPrefs, group.identity)
      ? (crossPostPrefs[group.identity] ?? EMPTY_CROSSPOST)
      : EMPTY_CROSSPOST

    const nextPref: AccountCrossPostPref =
      target === 'facebook'
        ? {
            instagramToFacebook: !currentPref.instagramToFacebook,
            instagramToThreads: currentPref.instagramToThreads,
          }
        : {
            instagramToFacebook: currentPref.instagramToFacebook,
            instagramToThreads: !currentPref.instagramToThreads,
          }

    setSavingCrossPostIdentities((prev) => {
      const next = new Set(prev)
      next.add(group.identity)
      return next
    })

    try {
      const res = await fetch('/api/accounts/cross-post', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identity: group.identity,
          instagramToFacebook: nextPref.instagramToFacebook,
          instagramToThreads: nextPref.instagramToThreads,
        }),
      })
      const data = (await res.json().catch(() => null)) as { error?: string } | null
      if (!res.ok) {
        toast.error(data?.error ?? 'Gagal menyimpan pengaturan cross-post')
        return
      }

      onCrossPostUpdated(group.identity, nextPref)
      const targetLabel = target === 'facebook' ? 'Facebook' : 'Threads'
      const nextEnabled =
        target === 'facebook' ? nextPref.instagramToFacebook : nextPref.instagramToThreads
      toast.success(
        nextEnabled
          ? `Auto-post IG ke ${targetLabel} aktif untuk ${group.displayHandle}.`
          : `Auto-post IG ke ${targetLabel} dinonaktifkan untuk ${group.displayHandle}.`,
      )
    } catch {
      toast.error('Gagal menyimpan pengaturan cross-post')
    } finally {
      setSavingCrossPostIdentities((prev) => {
        const next = new Set(prev)
        next.delete(group.identity)
        return next
      })
    }
  }

  const handleCycleTikTokCart = async (group: AccountVaultGroup, acc: AccountView) => {
    if (!canEdit || acc.archivedAt || savingCartIds.has(acc.id)) return

    const nextStatus = NEXT_TIKTOK_CART_STATUS[acc.tiktokCartStatus]

    setSavingCartIds((prev) => {
      const next = new Set(prev)
      next.add(acc.id)
      return next
    })

    try {
      const res = await fetch(`${ACCOUNTS_API}/${acc.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tiktokCartStatus: nextStatus }),
      })
      const data = (await res.json().catch(() => null)) as { error?: string } | null
      if (!res.ok) {
        toast.error(data?.error ?? 'Gagal mengubah status keranjang')
        return
      }

      const platformLabel = PLATFORM_LABELS_BY_KEY[acc.platform.toLowerCase()] ?? acc.platform
      onTikTokCartUpdated(acc.id, nextStatus)
      toast.success(
        `Keranjang ${platformLabel} ${group.displayHandle} diubah menjadi ${TIKTOK_CART_LABELS[nextStatus]}.`,
      )
    } catch {
      toast.error('Gagal mengubah status keranjang')
    } finally {
      setSavingCartIds((prev) => {
        const next = new Set(prev)
        next.delete(acc.id)
        return next
      })
    }
  }

  if (groups.length === 0) {
    return (
      <div className="flex items-center justify-center rounded-xl border border-dashed bg-card/50 py-10 text-xs leading-4 text-muted-foreground">
        Tidak ada akun yang cocok dengan pencarian atau filter ini.
      </div>
    )
  }

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      {groups.map((group) => {
        const pref = Object.hasOwn(crossPostPrefs, group.identity)
          ? (crossPostPrefs[group.identity] ?? EMPTY_CROSSPOST)
          : EMPTY_CROSSPOST
        const fbAutoActive = pref.instagramToFacebook
        const threadsAutoActive = pref.instagramToThreads
        const savingCrossPost = savingCrossPostIdentities.has(group.identity)
        const totalCount = group.accounts.length
        const savedCount = group.savedPasswordCount
        const passwordsIncomplete = savedCount < totalCount

        return (
          <Card
            key={group.identity}
            data-vault-card={group.identity}
            onClick={() => onSelectAccount(group.primaryAccount)}
            className={cn(
              'group min-w-0 cursor-pointer gap-0 rounded-2xl border border-border/80 bg-card py-0 ring-0 transition-[border-color,box-shadow] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:border-primary/40 hover:shadow-sm',
              group.allArchived && 'opacity-75',
            )}
          >
            {/* Ultra-clean header: ONLY extra-large bold @username */}
            <CardHeader className="px-5 pt-5 pb-3.5">
              <h3 className="truncate text-2xl leading-tight font-semibold tracking-tight text-foreground sm:text-[26px]">
                {group.displayHandle}
              </h3>
            </CardHeader>

            <CardContent className="flex flex-col gap-2 px-5 pb-4">
              {/* Desktop 4-column headers */}
              <div
                data-vault-columns=""
                className="hidden px-1 sm:grid sm:grid-cols-[164px_minmax(0,0.85fr)_minmax(0,1.05fr)_minmax(0,1.18fr)] sm:items-center sm:gap-2"
              >
                <span className="px-2 text-xs leading-4 font-medium text-muted-foreground">
                  Platform
                </span>
                <span className="px-2 text-xs leading-4 font-medium text-muted-foreground">
                  Komisi
                </span>
                <span className="px-2 text-xs leading-4 font-medium text-muted-foreground">
                  Keranjang
                </span>
                <span className="px-2 text-xs leading-4 font-medium text-muted-foreground">
                  Devices
                </span>
              </div>

              {VAULT_CARD_PLATFORMS.map((platform) => {
                const acc = group.byPlatform[platform.key] ?? null
                const isChildMiddle = platform.treeRole === 'child-middle'
                const isChildLast = platform.treeRole === 'child-last'
                const isCrossPostChild = isChildMiddle || isChildLast
                const isAutoActive = isChildMiddle
                  ? fbAutoActive
                  : isChildLast
                    ? threadsAutoActive
                    : false

                return (
                  <div
                    key={platform.key}
                    data-platform-row={platform.key}
                    onClick={
                      acc
                        ? (e) => {
                            e.stopPropagation()
                            onSelectAccount(acc)
                          }
                        : undefined
                    }
                    className={cn(
                      'grid grid-cols-1 gap-2 sm:grid-cols-[164px_minmax(0,0.85fr)_minmax(0,1.05fr)_minmax(0,1.18fr)] sm:items-center',
                      acc && 'cursor-pointer',
                      acc?.archivedAt && 'opacity-65',
                    )}
                  >
                    {/* Col 1: Platform (indented with curved L-tree connectors for Facebook & Threads) */}
                    <div className={cn('relative min-w-0', isCrossPostChild && 'pl-5')}>
                      {isChildMiddle && (
                        <>
                          {/* Vertical trunk from Instagram down to midpoint */}
                          <span
                            aria-hidden="true"
                            className={cn(
                              'pointer-events-none absolute -top-2 left-2 z-[1] h-[calc(50%+8px)] border-l-[1.5px] transition-colors duration-150',
                              fbAutoActive || threadsAutoActive
                                ? 'border-sky-500/60'
                                : 'border-border',
                            )}
                          />
                          {/* Vertical trunk continuation down to Threads */}
                          <span
                            aria-hidden="true"
                            className={cn(
                              'pointer-events-none absolute top-1/2 -bottom-2 left-2 z-[1] border-l-[1.5px] transition-colors duration-150',
                              threadsAutoActive ? 'border-sky-500/60' : 'border-border',
                            )}
                          />
                          {/* Curved elbow into Facebook pill */}
                          <span
                            aria-hidden="true"
                            className={cn(
                              'pointer-events-none absolute top-[calc(50%-8px)] left-2 h-2 w-3 rounded-bl-md border-b-[1.5px] border-l-[1.5px] transition-colors duration-150',
                              fbAutoActive
                                ? 'z-[2] border-sky-500/60'
                                : 'z-0 border-border',
                            )}
                          />
                        </>
                      )}

                      {isChildLast && (
                        /* Curved L-elbow from trunk into Threads pill */
                        <span
                          aria-hidden="true"
                          className={cn(
                            'pointer-events-none absolute -top-2 left-2 h-[calc(50%+8px)] w-3 rounded-bl-lg border-b-[1.5px] border-l-[1.5px] transition-colors duration-150',
                            threadsAutoActive ? 'border-sky-500/60' : 'border-border',
                          )}
                        />
                      )}

                      {acc ? (
                        <div
                          className={cn(
                            'flex min-h-9 min-w-0 items-center gap-1.5 rounded-full border px-3 py-1.5 transition-colors duration-150',
                            isCrossPostChild && isAutoActive
                              ? 'border-sky-500/35 bg-sky-500/10 hover:border-sky-500/55 dark:border-sky-400/35 dark:bg-sky-500/15'
                              : 'border-border/60 bg-muted/35 hover:border-primary/35 hover:bg-muted/50',
                          )}
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              onSelectAccount(acc)
                            }}
                            className="flex min-w-0 flex-1 items-center gap-2 text-left outline-none focus-visible:underline"
                          >
                            <PlatformLogoMark
                              platform={platform.key}
                              size="sm"
                              className="rounded-full"
                            />
                            <span className="flex min-w-0 flex-col">
                              <span className="truncate text-xs leading-4 font-medium text-foreground">
                                {platform.label}
                              </span>
                              {normalizeAccountIdentity(acc.username) !== group.identity && (
                                <span
                                  title={formatAccountHandle(acc.username, platform.key)}
                                  className="truncate text-[11px] leading-3 text-muted-foreground"
                                >
                                  {formatAccountHandle(acc.username, platform.key)}
                                </span>
                              )}
                            </span>
                          </button>

                          {isCrossPostChild && (
                            <button
                              type="button"
                              aria-label={
                                isChildMiddle
                                  ? fbAutoActive
                                    ? `Nonaktifkan auto-post IG ke Facebook untuk ${group.displayHandle}`
                                    : `Aktifkan auto-post IG ke Facebook untuk ${group.displayHandle}`
                                  : threadsAutoActive
                                    ? `Nonaktifkan auto-post IG ke Threads untuk ${group.displayHandle}`
                                    : `Aktifkan auto-post IG ke Threads untuk ${group.displayHandle}`
                              }
                              aria-pressed={isAutoActive}
                              title={
                                isAutoActive
                                  ? `Auto-post dari Instagram aktif (${platform.label}) — klik untuk matikan`
                                  : `Aktifkan auto-post dari Instagram ke ${platform.label}`
                              }
                              disabled={!canEdit || Boolean(acc.archivedAt) || savingCrossPost}
                              onClick={(e) => {
                                e.stopPropagation()
                                void handleToggleCrossPost(
                                  group,
                                  isChildMiddle ? 'facebook' : 'threads',
                                )
                              }}
                              className={cn(
                                'inline-flex size-6 shrink-0 items-center justify-center rounded-full transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-45',
                                isAutoActive
                                  ? 'bg-sky-500/15 text-sky-600 hover:bg-sky-500/25 dark:text-sky-400'
                                  : 'text-muted-foreground/70 hover:bg-muted hover:text-foreground',
                              )}
                            >
                              <Link2 className="size-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      ) : (
                        <div
                          className={cn(
                            'flex min-h-9 min-w-0 items-center gap-2 rounded-full border border-dashed px-3 py-1.5',
                            isCrossPostChild && isAutoActive
                              ? 'border-sky-500/35 bg-sky-500/5'
                              : 'border-border/70 bg-muted/15',
                          )}
                        >
                          <PlatformLogoMark
                            platform={platform.key}
                            size="sm"
                            className="rounded-full opacity-45 grayscale"
                          />
                          <span className="truncate text-xs leading-4 font-medium text-muted-foreground/75">
                            {platform.label}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Unregistered platform spans Col 2–4 */}
                    {!acc ? (
                      canEdit ? (
                        <button
                          type="button"
                          title={`Tambah akun ${platform.label} untuk ${group.displayHandle}`}
                          onClick={(e) => {
                            e.stopPropagation()
                            onAddPlatform(platform.key, group.prefillUsername, group.groupName)
                          }}
                          className={cn(
                            'flex min-h-9 w-full min-w-0 items-center justify-between gap-2 rounded-full border border-dashed px-3.5 py-1.5 text-left text-xs leading-4 transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring sm:col-span-3',
                            isCrossPostChild && isAutoActive
                              ? 'border-sky-500/35 bg-sky-500/5 text-sky-700 hover:border-sky-500/55 hover:bg-sky-500/10 dark:text-sky-300'
                              : 'border-border/70 bg-muted/15 text-muted-foreground hover:border-primary/40 hover:bg-muted/30',
                          )}
                        >
                          <span className="truncate">
                            {isCrossPostChild && isAutoActive
                              ? 'Auto dari IG · belum di vault'
                              : 'Belum terdaftar'}
                          </span>
                          <span className="shrink-0 font-medium text-foreground">+ Tambah</span>
                        </button>
                      ) : (
                        <div
                          className={cn(
                            'flex min-h-9 min-w-0 items-center rounded-full border border-dashed px-3.5 py-1.5 text-xs leading-4 sm:col-span-3',
                            isCrossPostChild && isAutoActive
                              ? 'border-sky-500/35 bg-sky-500/5 text-sky-700 dark:text-sky-300'
                              : 'border-border/70 bg-muted/15 text-muted-foreground',
                          )}
                        >
                          <span className="truncate">
                            {isCrossPostChild && isAutoActive
                              ? 'Auto dari IG · belum di vault'
                              : 'Belum terdaftar'}
                          </span>
                        </div>
                      )
                    ) : (
                      <>
                        {/* Col 2: Komisi */}
                        <KomisiCell account={acc} platformKey={platform.key} />

                        {/* Col 3: Keranjang */}
                        <KeranjangCell
                          account={acc}
                          platformKey={platform.key}
                          canEdit={canEdit}
                          saving={savingCartIds.has(acc.id)}
                          onCycle={() => void handleCycleTikTokCart(group, acc)}
                        />

                        {/* Col 4: Devices (rightmost) */}
                        <DevicesCell
                          account={acc}
                          platformKey={platform.key}
                          deviceAliases={deviceAliases}
                        />
                      </>
                    )}
                  </div>
                )
              })}
            </CardContent>

            {/* Clean minimal card footer */}
            <CardFooter className="flex items-center justify-between gap-3 rounded-b-2xl border-t border-border/60 bg-muted/20 px-5 py-3 text-xs leading-4">
              <div
                className={cn(
                  'flex min-w-0 items-center gap-1.5',
                  passwordsIncomplete
                    ? 'font-medium text-warning-foreground dark:text-warning'
                    : 'text-muted-foreground',
                )}
              >
                <Lock className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate tabular-nums">
                  {savedCount}/{totalCount} password tersimpan
                </span>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onSelectAccount(group.primaryAccount)
                }}
                className="shrink-0 font-medium text-muted-foreground transition-colors duration-150 outline-none group-hover:text-foreground hover:text-foreground focus-visible:underline"
              >
                Detail Vault →
              </button>
            </CardFooter>
          </Card>
        )
      })}
    </div>
  )
}

function KomisiCell({
  account,
  platformKey,
}: {
  account: AccountView
  platformKey: VaultCardPlatformKey
}) {
  const isAffiliatePlatform = platformKey === 'tiktok' || platformKey === 'shopee'
  if (!isAffiliatePlatform) {
    return (
      <div className="flex min-h-9 min-w-0 items-center justify-between gap-2 rounded-full border border-border/60 bg-muted/25 px-3 py-1.5 sm:justify-center">
        <span className="shrink-0 text-xs leading-4 font-medium text-muted-foreground/70 sm:hidden">
          Komisi
        </span>
        <span className="text-xs leading-4 text-muted-foreground">—</span>
      </div>
    )
  }

  const isVerified = account.commissionVerified === 'verified'
  const isUnverified = account.commissionVerified === 'unverified'

  return (
    <div
      className={cn(
        'flex min-h-9 min-w-0 items-center justify-between gap-2 rounded-full border px-3 py-1.5 sm:justify-center',
        isUnverified
          ? 'border-destructive/30 bg-destructive/10'
          : 'border-border/60 bg-muted/35',
      )}
    >
      <span className="shrink-0 text-xs leading-4 font-medium text-muted-foreground/70 sm:hidden">
        Komisi
      </span>
      <span
        className={cn(
          'truncate text-xs leading-4',
          isVerified
            ? 'font-medium text-success'
            : isUnverified
              ? 'font-medium text-destructive'
              : 'text-muted-foreground',
        )}
      >
        {isVerified ? 'Verified' : isUnverified ? 'Unverified' : 'Belum Cek'}
      </span>
    </div>
  )
}

function KeranjangCell({
  account,
  platformKey,
  canEdit,
  saving,
  onCycle,
}: {
  account: AccountView
  platformKey: VaultCardPlatformKey
  canEdit: boolean
  saving: boolean
  onCycle: () => void
}) {
  if (!CART_ENABLED_PLATFORMS.has(platformKey)) {
    return (
      <div className="flex min-h-9 min-w-0 items-center justify-between gap-2 rounded-full border border-border/60 bg-muted/25 px-3 py-1.5 sm:justify-center">
        <span className="shrink-0 text-xs leading-4 font-medium text-muted-foreground/70 sm:hidden">
          Keranjang
        </span>
        <span className="text-xs leading-4 text-muted-foreground">—</span>
      </div>
    )
  }

  const status = account.tiktokCartStatus
  const label = TIKTOK_CART_LABELS[status]
  const toneClass =
    status === 'ready'
      ? 'border-success/25 bg-success/10 text-success-foreground dark:border-success/30 dark:bg-success/15 dark:text-success'
      : 'border-border/60 bg-muted/35 text-muted-foreground'

  if (canEdit && !account.archivedAt) {
    return (
      <button
        type="button"
        disabled={saving}
        title={`Status keranjang: ${label} — klik untuk ubah ke ${TIKTOK_CART_LABELS[NEXT_TIKTOK_CART_STATUS[status]]}`}
        onClick={(e) => {
          e.stopPropagation()
          onCycle()
        }}
        className={cn(
          'flex min-h-9 w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-full border px-3 py-1.5 text-xs leading-4 font-medium transition-[background-color,border-color,transform] duration-150 outline-none hover:brightness-95 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-60 sm:justify-center',
          toneClass,
        )}
      >
        <span
          aria-hidden="true"
          className="shrink-0 text-xs leading-4 font-medium opacity-70 sm:hidden"
        >
          Keranjang
        </span>
        <span className="truncate">{label}</span>
      </button>
    )
  }

  return (
    <div
      className={cn(
        'flex min-h-9 min-w-0 items-center justify-between gap-2 rounded-full border px-3 py-1.5 text-xs leading-4 font-medium sm:justify-center',
        toneClass,
      )}
    >
      <span className="shrink-0 text-xs leading-4 font-medium opacity-70 sm:hidden">
        Keranjang
      </span>
      <span className="truncate">{label}</span>
    </div>
  )
}

function DevicesCell({
  account,
  platformKey,
  deviceAliases,
}: {
  account: AccountView
  platformKey: VaultCardPlatformKey
  deviceAliases: Record<string, string>
}) {
  const slot = account.deviceSlot ?? null

  if (platformKey === 'threads' && !slot) {
    return (
      <div className="flex min-h-9 min-w-0 items-center justify-between gap-2 rounded-full border border-border/60 bg-muted/35 px-3 py-1.5 text-xs leading-4">
        <span className="min-w-0 truncate text-foreground">Server Auto Comment</span>
        <span className="shrink-0 font-medium text-muted-foreground">Hermes</span>
      </div>
    )
  }

  if (!slot) {
    return (
      <div className="flex min-h-9 min-w-0 items-center justify-between gap-2 rounded-full border border-destructive/30 bg-destructive/10 px-3 py-1.5 text-xs leading-4 sm:justify-center">
        <span className="shrink-0 font-medium text-destructive/75 sm:hidden">Devices</span>
        <span className="truncate font-medium text-destructive">Not connected</span>
      </div>
    )
  }

  const healthy = isDeviceSlotLive(slot) && getBrokenDeviceSlotIssue(slot, account.platform) === null
  const displayName = deviceAliases[slot.deviceId]?.trim() || slot.deviceName

  return (
    <div
      className={cn(
        'flex min-h-9 min-w-0 items-center gap-2 rounded-full border px-3 py-1.5 text-xs leading-4',
        healthy ? 'border-border/60 bg-muted/35' : 'border-destructive/30 bg-destructive/10',
      )}
    >
      <span
        aria-hidden="true"
        className={cn('size-2 shrink-0 rounded-full', healthy ? 'bg-success' : 'bg-destructive')}
      />
      <span
        className={cn(
          'min-w-0 flex-1 truncate font-medium',
          healthy ? 'text-foreground' : 'text-destructive',
        )}
      >
        {displayName}
      </span>
      <span
        className={cn(
          'shrink-0 font-medium tabular-nums',
          healthy ? 'text-muted-foreground' : 'text-destructive/80',
        )}
      >
        C{slot.slotNumber}
      </span>
    </div>
  )
}
