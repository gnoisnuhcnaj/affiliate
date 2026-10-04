'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { RefreshCw } from 'lucide-react'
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
import { Badge } from '@/components/ui/badge'
import { AccountAutomateToolBadge } from './account-automate-tool-badge'
import { AccountAutomateToolLinkDialog } from './account-automate-tool-link-dialog'
import { AutomateToolsKeysDialog } from './automate-tools-keys-dialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { AccountView } from '@/lib/api-accounts'
import { useCurrentUser } from '@/hooks/use-current-user'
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
  // Whether to show AND write the payout/KTP columns. Same fail-open as the
  // affiliate-link gate (`currentUser === null` while the session resolves), so
  // a local dev session with no identity still sees the whole form.
  const { user } = useCurrentUser()
  const isAdmin = user === null || user.role === 'admin'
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
    if (isAdmin) {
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
  }, [isAdmin])

  const checkConnections = async () => {
    setChecking(true)
    try {
      const res = await fetch(`${ACCOUNTS_API}/sync-postnify`, { method: 'POST' })
      const data = (await res.json().catch(() => null)) as
        | { connected?: number; broken?: number; error?: string }
        | null
      if (!res.ok) {
        // Not configured is a fact about the server, not about any Akun — so it
        // must not be rendered as a per-account status.
        toast.error(data?.error ?? 'Gagal memeriksa koneksi')
        return
      }
      const connected = data?.connected ?? 0
      const broken = data?.broken ?? 0
      if (connected === 0 && broken === 0) {
        toast.success('Belum ada akun yang disambungkan')
      } else {
        toast.success(`${connected} terhubung · ${broken} terputus`)
      }
      void load()
    } catch {
      toast.error('Gagal memeriksa koneksi')
    } finally {
      setChecking(false)
    }
  }

  const unlinkConfirmed = async () => {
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

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <Label className="flex cursor-pointer items-center gap-2 text-sm">
          <Checkbox checked={showArchived} onCheckedChange={(v) => setShowArchived(v === true)} />
          Tampilkan arsip
        </Label>
        <div className="flex items-center gap-2">
          {/* Admin-only, and the route enforces it too — the gate here just keeps
              the button out of an editor's way. Same fail-open shape as the KTP
              columns, so a dev session with no identity still sees everything. */}
          {isAdmin && <AutomateToolsKeysDialog />}
          {/* Manual on purpose: nothing in this app runs on a schedule yet, so
              a check only a cron could trigger would never run (ADR-0021). */}
          <Button variant="outline" onClick={() => void checkConnections()} disabled={checking}>
            <RefreshCw />
            {checking ? 'Memeriksa…' : 'Periksa Koneksi'}
          </Button>
          <Button
            onClick={() => {
              setEditing(null)
              setDialogOpen(true)
            }}
          >
            + Akun
          </Button>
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
          {showArchived ? 'Belum ada akun sama sekali.' : 'Belum ada akun aktif. Tambahkan lewat tombol + Akun.'}
        </p>
      )}
      {visible.length > 0 && (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Platform</TableHead>
                <TableHead>Username</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Password</TableHead>
                <TableHead>Persona</TableHead>
                <TableHead>PIC</TableHead>
                <TableHead>Verifikasi Komisi</TableHead>
                {isAdmin && (
                  <>
                    <TableHead>Nama KTP</TableHead>
                    <TableHead>No. KTP</TableHead>
                  </>
                )}
                <TableHead>Status</TableHead>
                <TableHead>Automate Tools</TableHead>
                <TableHead>Dibuat</TableHead>
                <TableHead className="text-right">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((a) => (
                <TableRow key={a.id}>
                  <TableCell className="font-medium capitalize">{a.platform}</TableCell>
                  <TableCell className="font-medium">{a.username}</TableCell>
                  <TableCell className="max-w-56 truncate text-muted-foreground">{a.email ?? '—'}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1">
                      <span className="font-mono text-xs tracking-widest">{a.hasPassword ? '••••••••' : '—'}</span>
                      {a.hasPassword && (
                        <>
                          {/* Copy copies WITHOUT ever displaying the value —
                              same typed-name audit trail as the eye. */}
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            onClick={() => {
                              setRevealMode('copy')
                              setRevealing(a)
                            }}
                            aria-label="Salin password tanpa membuka"
                          >
                            ⧉
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            onClick={() => {
                              setRevealMode('show')
                              setRevealing(a)
                            }}
                            aria-label="Buka password"
                          >
                            👁
                          </Button>
                        </>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="max-w-48 truncate text-muted-foreground">{a.persona ?? '—'}</TableCell>
                  <TableCell>{a.pic ?? '—'}</TableCell>
                  {/* Payout eligibility. Tri-state, and "Belum Dicek" is NOT the
                      same as "Tidak Terverifikasi" — one needs the platform's
                      KYC flow, the other only needs someone to look. */}
                  <TableCell>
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
                  </TableCell>
                  {isAdmin && (
                    <>
                      <TableCell className="max-w-48 truncate text-muted-foreground">{a.ktpName ?? '—'}</TableCell>
                      {/* Masked, and always so. An auditor needs to CONFIRM the
                          number is right, not to read a national ID off someone
                          else's screen — the same reasoning the Password column
                          above is masked behind a deliberate reveal. */}
                      <TableCell className="font-mono text-xs tracking-widest">
                        {a.ktpNumber ? maskKtpNumber(a.ktpNumber) : '—'}
                      </TableCell>
                    </>
                  )}
                  <TableCell>
                    <div className="flex flex-col gap-1">
                      {a.archivedAt ? (
                        <Badge variant="outline">Arsip</Badge>
                      ) : (
                        <Badge variant={a.status === 'active' ? 'default' : 'secondary'}>
                          {a.status === 'active' ? 'Aktif' : 'Paused'}
                        </Badge>
                      )}
                      {a.dailyLimit !== null && (
                        <span className="text-xs text-muted-foreground">limit {a.dailyLimit}/hari · agent</span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <AccountAutomateToolBadge
                      status={a.automateToolStatus}
                      integrationId={a.automateToolAccountId}
                      checkedAt={a.automateToolCheckedAt}
                      onClick={a.archivedAt ? undefined : () => setLinkingFor(a)}
                    />
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">
                    {dateFormat.format(new Date(a.createdAt))}
                  </TableCell>
                  <TableCell className="text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-xs" aria-label="Aksi akun">
                          ⋯
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {!a.archivedAt && (
                          <DropdownMenuItem
                            onClick={() => {
                              setEditing(a)
                              setDialogOpen(true)
                            }}
                          >
                            Edit
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem onClick={() => setHistoryFor(a)}>Riwayat</DropdownMenuItem>
                        {!a.archivedAt && (
                          <DropdownMenuItem onClick={() => setLimitFor(a)}>Set batas harian…</DropdownMenuItem>
                        )}
                        {!a.archivedAt &&
                          (a.automateToolAccountId ? (
                            <DropdownMenuItem variant="destructive" onClick={() => setPendingUnlink(a)}>
                              Lepas dari Automate Tools
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem onClick={() => setLinkingFor(a)}>
                              Sambungkan ke Automate Tools…
                            </DropdownMenuItem>
                          ))}
                        {!a.archivedAt ? (
                          <DropdownMenuItem variant="destructive" onClick={() => setPendingArchive(a)}>
                            Arsipkan
                          </DropdownMenuItem>
                        ) : (
                          <DropdownMenuItem onClick={() => void restore(a)}>Pulihkan</DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <AccountFormDialog
        account={editing}
        accounts={accounts ?? []}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onChanged={() => void load()}
      />
      <AccountHistoryDialog account={historyFor} open={historyFor !== null} onOpenChange={(o) => !o && setHistoryFor(null)} />
      <AccountLimitDialog account={limitFor} open={limitFor !== null} onOpenChange={(o) => !o && setLimitFor(null)} onChanged={() => void load()} />

      <RevealPasswordDialog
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
      />

      <AlertDialog open={!!pendingArchive} onOpenChange={(open) => !open && setPendingArchive(null)}>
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
      </AlertDialog>

      <AccountAutomateToolLinkDialog
        account={linkingFor}
        onClose={() => setLinkingFor(null)}
        onSaved={() => {
          setLinkingFor(null)
          void load()
        }}
      />

      <AlertDialog open={!!pendingUnlink} onOpenChange={(open) => !open && setPendingUnlink(null)}>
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
      </AlertDialog>
    </div>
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
