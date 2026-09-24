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
import { AccountEngineBadge } from './account-engine-badge'
import { AccountEngineLinkDialog } from './account-engine-link-dialog'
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
import { ACCOUNTS_API } from '@/lib/api-paths'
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
                <TableHead>Status</TableHead>
                <TableHead>Mesin</TableHead>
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
                    <AccountEngineBadge
                      status={a.engineStatus}
                      integrationId={a.engineIntegrationId}
                      checkedAt={a.engineCheckedAt}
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
                          (a.engineIntegrationId ? (
                            <DropdownMenuItem variant="destructive" onClick={() => setPendingUnlink(a)}>
                              Lepas dari Mesin
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem onClick={() => setLinkingFor(a)}>
                              Sambungkan ke Mesin…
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

      <AccountEngineLinkDialog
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
