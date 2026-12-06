'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { RefreshCw, MoreVertical, Smartphone } from 'lucide-react'
import { toast } from 'sonner'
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
import { Badge } from '@/components/reui/badge'
import { AccountAutomateToolBadge } from './account-automate-tool-badge'
import { AccountAutomateToolLinkDialog } from './account-automate-tool-link-dialog'
import { AutomateToolsPanel } from './automate-tools-panel'
import { Button } from '@/components/ui/button'
import { NewActionButton } from '@/components/new-action-button'
import { Card } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { TruncatedCell } from './truncated-cell'
import { type ColumnDef, type SortingState, useTable } from '@tanstack/react-table'
import {
  DataGrid,
  DataGridContainer,
  dataGridFeatures,
  type DataGridFeatures,
} from '@/components/reui/data-grid/data-grid'
import { DataGridColumnHeader } from '@/components/reui/data-grid/data-grid-column-header'
import { DataGridScrollArea } from '@/components/reui/data-grid/data-grid-scroll-area'
import { DataGridTableVirtual } from '@/components/reui/data-grid/data-grid-table-virtual'
import type { AccountView, TikTokCartStatus } from '@/lib/api-accounts'
import { resolveAccountDeviceHealth } from '@/lib/device-slot-types'
import { MobileNavigationAvatar } from '@/components/mobile-navigation'
import { useCurrentUser } from '@/hooks/use-current-user'
import { canManageDeviceConnections, hasPagePermission } from '@/lib/pages'
import { InternalInventoryConnections } from './internal-inventory-connections'
import { ACCOUNTS_API, AUTOMATE_TOOLS_API } from '@/lib/api-paths'
import { AccountFormDialog } from './account-form-dialog'
import { AccountHistoryDialog } from './account-history-dialog'
import { AccountLimitDialog } from './account-limit-dialog'
import { RevealPasswordDialog } from './reveal-password-dialog'

const dateFormat = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' })

/**
 * Registry Akun (ADR-0009) — one flat table replacing the three legacy tabs.
 * Archived rows hide behind the "Tampilkan arsip" toggle; every destructive
 * or sensitive action goes through a confirmation dialog.
 */
export function AccountRegistryPanel() {
  const { user } = useCurrentUser()
  const canEdit = user !== null && hasPagePermission(user, '/accounts', 'edit')
  const canManage = user !== null && hasPagePermission(user, '/accounts', 'manage')
  const [accounts, setAccounts] = useState<AccountView[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<AccountView | null>(null)
  const [historyFor, setHistoryFor] = useState<AccountView | null>(null)
  const [limitFor, setLimitFor] = useState<AccountView | null>(null)
  const [pendingArchive, setPendingArchive] = useState<AccountView | null>(null)
  const [revealing, setRevealing] = useState<AccountView | null>(null)
  const [linkingFor, setLinkingFor] = useState<AccountView | null>(null)
  const [pendingUnlink, setPendingUnlink] = useState<AccountView | null>(null)
  const [revealMode, setRevealMode] = useState<'show' | 'copy'>('show')

  const load = useCallback(async () => {
    try {
      const res = await fetch(ACCOUNTS_API)
      if (!res.ok) throw new Error()
      const data = await res.json()
      setAccounts(data.accounts as AccountView[])
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const visible = useMemo(() => (accounts ?? []).filter((a) => showArchived || !a.archivedAt), [accounts, showArchived])

  const archiveConfirmed = async () => {
    if (!canManage) return
    const target = pendingArchive
    setPendingArchive(null)
    if (!target) return
    try {
      const res = await fetch(`${ACCOUNTS_API}/${target.id}/archive`, { method: 'POST' })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Gagal mengarsipkan akun')
        return
      }
      toast.success('Akun diarsipkan — riwayatnya tetap bisa dilihat')
      void load()
    } catch {
      toast.error('Gagal mengarsipkan akun')
    }
  }

  const restore = async (account: AccountView) => {
    if (!canManage) return
    try {
      const res = await fetch(`${ACCOUNTS_API}/${account.id}/restore`, { method: 'POST' })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Gagal memulihkan akun')
        return
      }
      toast.success('Akun dipulihkan')
      void load()
    } catch {
      toast.error('Gagal memulihkan akun')
    }
  }

  const [checking, setChecking] = useState(false)
  // Why the picker will come up empty, for someone who cannot fix it. An editor
  // who cannot replace the key still needs to know who can (ADR-0035).
  const [engineNotice, setEngineNotice] = useState<string | null>(null)

  useEffect(() => {
    if (canManage) {
      setEngineNotice(null)
      return
    }
    let cancelled = false
    fetch(AUTOMATE_TOOLS_API)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled) return
        const unconfigured = (data?.engines ?? []).filter((e: { source: string | null }) => e.source === null)
        setEngineNotice(
          unconfigured.length > 0
            ? `Automate Tools belum dikonfigurasi — minta admin mengisi kunci (${unconfigured
                .map((e: { label: string }) => e.label)
                .join(', ')}).`
            : null,
        )
      })
      .catch(() => setEngineNotice(null))
    return () => {
      cancelled = true
    }
  }, [canManage])

  const checkConnections = async () => {
    if (!canManage) return
    setChecking(true)
    try {
      const res = await fetch(`${ACCOUNTS_API}/sync-postnify`, { method: 'POST' })
      const data = (await res.json().catch(() => null)) as
        | { connected?: number; broken?: number; mismatch?: number; error?: string }
        | null
      if (!res.ok) {
        // Not configured is a fact about the server, not about any Akun — so it
        // must not be rendered as a per-account status.
        toast.error(data?.error ?? 'Gagal memeriksa koneksi')
        return
      }
      const connected = data?.connected ?? 0
      const broken = data?.broken ?? 0
      const mismatch = data?.mismatch ?? 0
      if (connected === 0 && broken === 0 && mismatch === 0) {
        toast.success('Belum ada akun yang disambungkan')
      } else {
        // Mismatch is counted and named separately (ADR-0037): it is a different
        // problem with a different fix, and folding it into "terputus" would
        // tell the reader to reconnect a tool that is working perfectly well.
        const parts = [`${connected} terhubung`, broken > 0 ? `${broken} terputus` : null]
        if (mismatch > 0) parts.push(`${mismatch} salah akun`)
        toast.success(parts.filter(Boolean).join(' · '))
      }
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
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Gagal melepaskan akun')
        return
      }
      toast.success('Akun dilepas dari mesin')
      void load()
    } catch {
      toast.error('Gagal melepaskan akun')
    }
  }

  /**
   * Every row action the grid can trigger, as one stable object.
   *
   * The column defs are memoized, so an inline closure per render would rebuild
   * all 13 columns on every keystroke elsewhere in the panel. The setters from
   * `useState` never change identity, so this object never does either.
   */
  const tableActions = useMemo(
    () => ({
      reveal: (account: AccountView, mode: 'show' | 'copy') => {
        if (!canManage) return
        setRevealMode(mode)
        setRevealing(account)
      },
      link: (account: AccountView) => { if (canManage) setLinkingFor(account) },
      edit: (account: AccountView) => {
        if (!canEdit) return
        setEditing(account)
        setDialogOpen(true)
      },
      history: (account: AccountView) => setHistoryFor(account),
      limit: (account: AccountView) => { if (canManage) setLimitFor(account) },
      unlink: (account: AccountView) => { if (canManage) setPendingUnlink(account) },
      archive: (account: AccountView) => { if (canManage) setPendingArchive(account) },
      restore: (account: AccountView) => { if (canManage) void restore(account) },
      reviewTikTokCart: (account: AccountView, nextStatus: TikTokCartStatus) => {
        if (!canEdit) return
        void (async () => {
          try {
            const res = await fetch(`${ACCOUNTS_API}/${account.id}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ tiktokCartStatus: nextStatus }),
            })
            if (!res.ok) {
              const data = (await res.json().catch(() => null)) as { error?: string } | null
              toast.error(data?.error ?? 'Gagal memperbarui status keranjang TikTok')
              return
            }
            const label =
              nextStatus === 'ready'
                ? 'Siap Keranjang'
                : nextStatus === 'not_ready'
                  ? 'Belum Siap Keranjang'
                  : 'Belum Direview'
            toast.success(`Status keranjang @${account.username.replace(/^@+/, '')} → ${label}`)
            void load()
          } catch {
            toast.error('Gagal memperbarui status keranjang TikTok')
          }
        })()
      },
    }),
    [canEdit, canManage],
  )

  return (
    <Tabs
      defaultValue="akun"
      onValueChange={(value) => {
        if (value === 'akun') void load()
      }}
      className="flex flex-col gap-4"
    >
      {/* The page title sits ABOVE the tabs so it stays put when the reader
          switches tabs — a heading that vanished with its tab would read as a
          different page.

          The controls stay DOWN inside each tab, because they belong to that
          tab's content: "Periksa Koneksi" and "+ Account" act on the account
          list, and each tab brings its own actions. Hoisting them above the
          strip would claim they apply to every tab. */}
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-2xl font-semibold tracking-tight">Account</h2>
        <MobileNavigationAvatar />
      </div>

      <TabsList variant="line">
        <TabsTrigger value="akun">Account</TabsTrigger>
        <TabsTrigger value="tools">Automate Tools</TabsTrigger>
        {user && canManageDeviceConnections(user) && <TabsTrigger value="devices">Koneksi perangkat</TabsTrigger>}
      </TabsList>

      <TabsContent value="akun" className="flex flex-col gap-4">
      {/* ONE control row inside this tab: the archive toggle beside the actions
          at the page's real right edge — the arrangement /content,
          /brand-product and /team use. */}
      <div className="flex items-center gap-4">
        {canManage && <Label className="flex cursor-pointer items-center gap-2 text-sm">
          <Checkbox checked={showArchived} onCheckedChange={(v) => setShowArchived(v === true)} />
          Tampilkan arsip
        </Label>}
        <div className="ml-auto flex items-center gap-2">
          {/* Manual on purpose: nothing in this app runs on a schedule yet, so
              a check only a cron could trigger would never run (ADR-0021). */}
          {canManage && <Button variant="outline" onClick={() => void checkConnections()} disabled={checking}>
            <RefreshCw />
            {checking ? 'Memeriksa…' : 'Periksa Koneksi'}
          </Button>}
          {canEdit && <NewActionButton
            onClick={() => {
              setEditing(null)
              setDialogOpen(true)
            }}
          >
            + Account
          </NewActionButton>}
        </div>
      </div>

      {engineNotice && (
        <p className="text-sm text-muted-foreground">{engineNotice}</p>
      )}
      {failed && <p className="text-sm text-destructive">Gagal memuat daftar akun.</p>}
      {!failed && accounts === null && (
        <div className="space-y-2">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      )}
      {accounts !== null && visible.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {showArchived ? 'Belum ada akun sama sekali.' : 'Belum ada akun aktif. Tambahkan lewat tombol + Account.'}
        </p>
      )}
      {visible.length > 0 && <AccountTable accounts={visible} canEdit={canEdit} canManage={canManage} actions={tableActions} />}
      </TabsContent>

      {/* Tool management lives on its own tab (ADR-0036). The per-Akun "Tools"
          column stays in the table above — linking an Akun to a tool account is
          a different job from configuring the tool itself, and they read
          differently: one is a row status, the other is a deployment setting.

          No heading of its own: the active tab already says "Automate Tools" in
          the tab strip right above, and the page title sits above that. A third
          line repeating the same two words pushed the cards down for nothing. */}
      {user && canManageDeviceConnections(user) && <TabsContent value="devices"><InternalInventoryConnections /></TabsContent>}
      <TabsContent value="tools" className="flex flex-col gap-4">
        <AutomateToolsPanel canManage={canManage} />
      </TabsContent>

      {canEdit && <AccountFormDialog
        account={editing}
        accounts={accounts ?? []}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onChanged={() => void load()}
      />}
      <AccountHistoryDialog account={historyFor} open={historyFor !== null} onOpenChange={(o) => !o && setHistoryFor(null)} />
      {canManage && <AccountLimitDialog account={limitFor} open={limitFor !== null} onOpenChange={(o) => !o && setLimitFor(null)} onChanged={() => void load()} />}

      {canManage && <RevealPasswordDialog
        open={revealing !== null}
        onOpenChange={(o) => !o && setRevealing(null)}
        mode={revealMode}
        title={revealMode === 'copy' ? `Salin password ${revealing?.username ?? ''}` : `Buka password ${revealing?.username ?? ''}`}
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
            const data = await res.json()
            if (!res.ok) return { error: data.error ?? 'Gagal membuka password' }
            return { value: data.password as string }
          } catch {
            return { error: 'Gagal membuka password' }
          }
        }}
      />}

      {canManage && <AlertDialog open={!!pendingArchive} onOpenChange={(open) => !open && setPendingArchive(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Arsipkan akun ini?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingArchive?.username} disembunyikan dari daftar tapi Riwayat Akunnya tetap bisa dibuka. Akun arsip
              tidak dipakai agent maupun publikasi.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction onClick={() => void archiveConfirmed()}>Arsipkan</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>}

      {canManage && <AccountAutomateToolLinkDialog
        account={linkingFor}
        onClose={() => setLinkingFor(null)}
        onSaved={() => {
          setLinkingFor(null)
          void load()
        }}
      />}

      {canManage && <AlertDialog open={!!pendingUnlink} onOpenChange={(open) => !open && setPendingUnlink(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Lepas akun dari mesin?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingUnlink?.username} tidak lagi bisa dipakai Auto Schedule. Baris antrean yang
              sudah ada tidak dihapus — hanya yang belum diproses yang akan ditolak saat disetujui.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction onClick={() => void unlinkConfirmed()}>Lepas</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>}
    </Tabs>
  )
}

/**
 * Every row action the table can trigger, passed down as one object.
 *
 * A single object rather than eight props because the column defs are memoized
 * on it: spreading the callbacks would put eight dependencies on that memo, and
 * one of them (`restore`) is re-created every render.
 */
interface AccountTableActions {
  reveal: (account: AccountView, mode: 'show' | 'copy') => void
  link: (account: AccountView) => void
  edit: (account: AccountView) => void
  history: (account: AccountView) => void
  limit: (account: AccountView) => void
  unlink: (account: AccountView) => void
  archive: (account: AccountView) => void
  restore: (account: AccountView) => void
  reviewTikTokCart: (account: AccountView, status: TikTokCartStatus) => void
}

/**
 * The account registry as a DataGrid (2026-10-06).
 *
 * Same grid the Content, Brand Product and Uploaded pages use: sortable,
 * resizable, movable and hideable columns over a virtualised body with a
 * sticky header. The previous plain `<Table>` could do none of that, and with
 * thirteen columns — two of them admin-only — a reader on a narrow window had
 * no way to get the ones they care about next to each other.
 *
 * The column order answers one question first: Password, Status and Automate
 * Tools sit together because together they say "can this account work right
 * now". Persona/PIC/KTP past them are profile facts, read at a different time.
 */
function AccountTable({
  accounts,
  canEdit,
  canManage,
  actions,
}: {
  accounts: AccountView[]
  canEdit: boolean
  canManage: boolean
  actions: AccountTableActions
}) {
  const [sorting, setSorting] = useState<SortingState>([])

  const columns = useMemo<ColumnDef<DataGridFeatures, AccountView>[]>(() => {
    const base: ColumnDef<DataGridFeatures, AccountView>[] = [
      {
        accessorKey: 'platform',
        id: 'platform',
        header: ({ column }) => <DataGridColumnHeader title="Platform" column={column} visibility />,
        cell: ({ row }) => <span className="font-medium capitalize">{row.original.platform}</span>,
        sortFn: 'text',
        size: 110,
        minSize: 90,
      },
      {
        accessorKey: 'username',
        id: 'username',
        header: ({ column }) => <DataGridColumnHeader title="Username" column={column} visibility />,
        cell: ({ row }) => <span className="font-medium">{row.original.username}</span>,
        sortFn: 'text',
        size: 170,
        minSize: 120,
      },
      {
        accessorKey: 'email',
        id: 'email',
        header: ({ column }) => <DataGridColumnHeader title="Email" column={column} visibility />,
        cell: ({ row }) =>
          row.original.email ? (
            <TruncatedCell value={row.original.email} className="text-muted-foreground">
              {row.original.email}
            </TruncatedCell>
          ) : (
            <span className="text-muted-foreground">—</span>
          ),
        accessorFn: (a) => a.email ?? '',
        sortFn: 'text',
        size: 200,
        minSize: 140,
      },
      {
        id: 'password',
        header: ({ column }) => <DataGridColumnHeader title="Password" column={column} visibility />,
        cell: ({ row }) => {
          const a = row.original
          return (
            <div className="flex items-center gap-1">
              <span className="font-mono text-xs tracking-widest">{a.hasPassword ? '••••••••' : '—'}</span>
              {canManage && a.hasPassword && (
                <>
                  {/* Copy copies WITHOUT ever displaying the value — same
                      typed-name audit trail as the eye. */}
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    onClick={(e) => {
                      e.stopPropagation()
                      actions.reveal(a, 'copy')
                    }}
                    aria-label="Salin password tanpa membuka"
                  >
                    ⧉
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    onClick={(e) => {
                      e.stopPropagation()
                      actions.reveal(a, 'show')
                    }}
                    aria-label="Buka password"
                  >
                    👁
                  </Button>
                </>
              )}
            </div>
          )
        },
        enableSorting: false,
        size: 140,
        minSize: 120,
      },
      {
        id: 'status',
        header: ({ column }) => <DataGridColumnHeader title="Status" column={column} visibility />,
        cell: ({ row }) => {
          const a = row.original
          return (
            <div className="flex flex-col gap-1">
              {a.archivedAt ? (
                <Badge variant="outline">Arsip</Badge>
              ) : (
                <Badge variant={a.status === 'active' ? 'success-light' : 'secondary'}>
                  {a.status === 'active' ? 'Aktif' : 'Paused'}
                </Badge>
              )}
              {a.dailyLimit !== null && (
                <span className="text-xs text-muted-foreground">limit {a.dailyLimit}/hari · agent</span>
              )}
            </div>
          )
        },
        // Sorts on the ARCHIVED flag, not the raw status: that is the state the
        // badge actually shows, and sorting on `status` would put every archived
        // active row among the live ones.
        accessorFn: (a) => (a.archivedAt ? 'arsip' : a.status),
        sortFn: 'text',
        size: 140,
        minSize: 110,
      },
      {
        id: 'automateTool',
        header: ({ column }) => <DataGridColumnHeader title="Automate Tools" column={column} visibility />,
        cell: ({ row }) => {
          const a = row.original
          return (
            <div className="flex min-w-0 flex-col gap-1">
              <AccountAutomateToolBadge
                status={a.automateToolStatus}
                integrationId={a.automateToolAccountId}
                checkedAt={a.automateToolCheckedAt}
                connectionName={a.automateTool === 'buffer' ? `Buffer${a.bufferOrganizationName ? ` - ${a.bufferOrganizationName}` : ''}` : 'PostNify'}
                onClick={!canManage || a.archivedAt ? undefined : () => actions.link(a)}
              />
            </div>
          )
        },
        enableSorting: false,
        size: 160,
        minSize: 130,
      },
      {
        id: 'deviceSlot',
        header: ({ column }) => <DataGridColumnHeader title="Perangkat HP" column={column} visibility />,
        cell: ({ row }) => {
          const slot = row.original.deviceSlot
          if (!slot) return <span className="text-muted-foreground">—</span>
          const health = resolveAccountDeviceHealth(slot)
          return (
            <Badge
              variant={health.variant}
              className="max-w-full gap-1"
              title={health.detail ? `${health.label} — ${health.detail}` : health.label}
            >
              <Smartphone className="size-3 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {slot.deviceName} · Slot {slot.slotNumber}/2 · {health.shortLabel}
              </span>
            </Badge>
          )
        },
        accessorFn: (a) => (a.deviceSlot ? `${a.deviceSlot.deviceName} ${a.deviceSlot.slotNumber}` : ''),
        sortFn: 'text',
        size: 220,
        minSize: 170,
      },
      {
        accessorKey: 'persona',
        id: 'persona',
        header: ({ column }) => <DataGridColumnHeader title="Persona" column={column} visibility />,
        cell: ({ row }) =>
          row.original.persona ? (
            <TruncatedCell value={row.original.persona} className="text-muted-foreground">
              {row.original.persona}
            </TruncatedCell>
          ) : (
            <span className="text-muted-foreground">—</span>
          ),
        accessorFn: (a) => a.persona ?? '',
        sortFn: 'text',
        size: 180,
        minSize: 120,
      },
      {
        accessorKey: 'pic',
        id: 'pic',
        header: ({ column }) => <DataGridColumnHeader title="PIC" column={column} visibility />,
        cell: ({ row }) =>
          row.original.pic ? (
            <Badge variant="outline">{row.original.pic}</Badge>
          ) : (
            <span className="text-muted-foreground">—</span>
          ),
        accessorFn: (a) => a.pic ?? '',
        sortFn: 'text',
        size: 130,
        minSize: 100,
      },
      {
        id: 'commissionVerified',
        header: ({ column }) => <DataGridColumnHeader title="Verifikasi Komisi" column={column} visibility />,
        // Payout eligibility. Tri-state, and "Belum Dicek" is NOT the same as
        // "Tidak Terverifikasi" — one needs the platform's KYC flow, the other
        // only needs someone to look.
        cell: ({ row }) => {
          const a = row.original
          if (a.platform !== 'tiktok' && a.platform !== 'shopee') return <Badge variant="destructive-light">Skip</Badge>
          return (
            <Badge
              variant={
                a.commissionVerified === 'verified'
                  ? 'default'
                  : a.commissionVerified === 'unverified'
                    ? 'destructive'
                    : 'secondary'
              }
            >
              {a.commissionVerified === 'verified'
                ? 'Terverifikasi'
                : a.commissionVerified === 'unverified'
                  ? 'Tidak Terverifikasi'
                  : 'Belum Dicek'}
            </Badge>
          )
        },
        accessorFn: (a) => a.platform === 'tiktok' || a.platform === 'shopee' ? a.commissionVerified : 'skip',
        sortFn: 'text',
        size: 170,
        minSize: 140,
      },
      {
        id: 'tiktokCartStatus',
        header: ({ column }) => <DataGridColumnHeader title="Keranjang TikTok" column={column} visibility />,
        cell: ({ row }) => {
          const a = row.original
          if (a.platform !== 'tiktok') return <span className="text-muted-foreground">—</span>
          const variant =
            a.tiktokCartStatus === 'ready'
              ? ('success-light' as const)
              : a.tiktokCartStatus === 'not_ready'
                ? ('warning-light' as const)
                : ('secondary' as const)
          const label =
            a.tiktokCartStatus === 'ready'
              ? 'Siap Keranjang'
              : a.tiktokCartStatus === 'not_ready'
                ? 'Belum Siap'
                : 'Belum Direview'
          if (!canEdit || a.archivedAt) {
            return <Badge variant={variant}>{label}</Badge>
          }
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="inline-flex cursor-pointer items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  title="Review kesiapan keranjang kuning akun TikTok"
                >
                  <Badge variant={variant}>{label}</Badge>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuItem onClick={() => actions.reviewTikTokCart(a, 'ready')}>
                  Siap Keranjang
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => actions.reviewTikTokCart(a, 'not_ready')}>
                  Belum Siap Keranjang
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => actions.reviewTikTokCart(a, 'unreviewed')}>
                  Belum Direview
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )
        },
        accessorFn: (a) => (a.platform === 'tiktok' ? a.tiktokCartStatus : ''),
        sortFn: 'text',
        size: 165,
        minSize: 140,
      },
    ]

    // Admin-only, and appended rather than interleaved: the KTP pair is the one
    // part of the table an editor must not see, so keeping it in one block makes
    // the gate visible at a glance — and the grid never has to hide a column
    // that a viewer could still reveal from the visibility menu.
    if (canManage) {
      base.push(
        {
          id: 'ktpName',
          header: ({ column }) => <DataGridColumnHeader title="Nama KTP" column={column} visibility />,
          cell: ({ row }) =>
            row.original.ktpName ? (
              <TruncatedCell value={row.original.ktpName} className="text-muted-foreground">
                {row.original.ktpName}
              </TruncatedCell>
            ) : (
              <span className="text-muted-foreground">—</span>
            ),
          accessorFn: (a) => a.ktpName ?? '',
          sortFn: 'text',
          size: 170,
          minSize: 120,
        },
        {
          id: 'ktpNumber',
          header: ({ column }) => <DataGridColumnHeader title="No. KTP" column={column} visibility />,
          // Masked, and always so. An auditor needs to CONFIRM the number is
          // right, not to read a national ID off someone else's screen — the
          // same reasoning the Password column is masked behind a reveal.
          cell: ({ row }) => (
            <span className="font-mono text-xs tracking-widest">
              {row.original.ktpNumber ? maskKtpNumber(row.original.ktpNumber) : '—'}
            </span>
          ),
          accessorFn: (a) => a.ktpNumber ?? '',
          sortFn: 'text',
          size: 160,
          minSize: 130,
        },
      )
    }

    base.push(
      {
        accessorKey: 'createdAt',
        id: 'createdAt',
        header: ({ column }) => <DataGridColumnHeader title="Dibuat" column={column} visibility />,
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-sm text-muted-foreground">
            {dateFormat.format(new Date(row.original.createdAt))}
          </span>
        ),
        sortFn: 'datetime',
        size: 150,
        minSize: 120,
      },
      {
        id: 'actions',
        header: () => null,
        cell: ({ row }) => <AccountRowActions account={row.original} canEdit={canEdit} canManage={canManage} actions={actions} />,
        size: 48,
        minSize: 48,
        maxSize: 48,
        meta: { cellClassName: 'text-right px-2' },
        enableResizing: false,
        enableSorting: false,
        enableHiding: false,
      },
    )

    return base
  }, [canEdit, canManage, actions])

  const table = useTable({
    features: dataGridFeatures,
    data: accounts,
    // The whole filtered set, unsliced. `manualPagination` is what stops v9's
    // paginated row model (the bundle registers one) from cutting it to the
    // default page size of 10.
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
      emptyMessage="Tidak ada akun yang cocok."
      tableLayout={{
        // 'fixed', not 'auto': under `auto` the browser ignores the grid's width
        // variables and sizes columns from cell content, so a drag commits but
        // never shows. See products-list.tsx.
        width: 'fixed',
        columnsResizable: true,
        columnsMovable: true,
        columnsVisibility: true,
        headerSticky: true,
      }}
    >
      <div className="w-full">
        <Card className="p-0">
          <DataGridContainer>
            {/* `h-`, NOT `max-h-` — see content-table-view.tsx for the full
                reasoning: the Viewport inside renders `h-full`, and a percentage
                height only resolves against a parent with a DEFINITE height.

                `208px` is this page's chrome, measured in the browser: the
                layout's `py-6` (48), the sidebar inset (8+8), the page title
                (~32), the tab strip (~40), the control row (~40), the Tabs
                gaps (~16), and 16px of slack. /content and /brand-product use
                120px because they have no page title above their tab strip;
                this page measured 196px of chrome, and 196 left the page 12px
                taller than the viewport — the sidebar inset plus the layout
                padding the grid does not account for. 208 pulls the bottom
                edge back above the fold, so the GRID scrolls and the page
                does not. */}
            <DataGridScrollArea
              className="h-[calc(100dvh-208px)] w-full"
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

/**
 * One row's action menu.
 *
 * Its own component, not inline in the column def, for the reason
 * content-table-view.tsx documents: holding the open-menu state up in the panel
 * would rebuild every column when a menu opens, and holding it here keeps the
 * rebuild to this row.
 */
function AccountRowActions({
  account,
  canEdit,
  canManage,
  actions,
}: {
  account: AccountView
  canEdit: boolean
  canManage: boolean
  actions: AccountTableActions
}) {
  const a = account
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="ml-auto"
          aria-label={`Aksi untuk ${a.username}`}
          // The grid has no onRowClick here, but the trigger still stops the
          // event: a row click handler added later must not fire from this menu.
          onClick={(e) => e.stopPropagation()}
        >
          <MoreVertical />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
        {canEdit && !a.archivedAt && (
          <DropdownMenuItem onClick={() => actions.edit(a)}>Edit</DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={() => actions.history(a)}>Riwayat</DropdownMenuItem>
        {canManage && !a.archivedAt && (
          <DropdownMenuItem onClick={() => actions.limit(a)}>Set batas harian…</DropdownMenuItem>
        )}
        {canManage && !a.archivedAt &&
          (a.automateToolAccountId ? (
            <DropdownMenuItem variant="destructive" onClick={() => actions.unlink(a)}>
              Lepas dari Automate Tools
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onClick={() => actions.link(a)}>Sambungkan ke Automate Tools…</DropdownMenuItem>
          ))}
        {canManage && (!a.archivedAt ? (
          <DropdownMenuItem variant="destructive" onClick={() => actions.archive(a)}>
            Arsipkan
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem onClick={() => actions.restore(a)}>Pulihkan</DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * A KTP number with only its first and last few digits visible.
 *
 * Masked because the column is readable over someone's shoulder, and the whole
 * point of an admin-only field is that being an admin is what makes it visible
 * at all. The leading and trailing digits stay because those are what staff
 * actually check: "is this the 1471 one or the 3209 one?".
 *
 * The value is still returned by the API for admins (the edit form has to show
 * it), so this is presentation, not the control — the control is the server's
 * admin gate.
 */
function maskKtpNumber(value: string): string {
  const digits = value.replace(/\s/g, '')
  if (digits.length <= 8) return '•'.repeat(digits.length)
  return `${digits.slice(0, 4)}${'•'.repeat(digits.length - 8)}${digits.slice(-4)}`
}
