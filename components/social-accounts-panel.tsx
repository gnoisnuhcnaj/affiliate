'use client'

import { useCallback, useEffect, useState } from 'react'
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
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { PLATFORM_LABELS, SocialAccountDialog, type SocialAccountData } from './social-account-dialog'

/** Client-side panel so the tab refetches after add/edit/pause/delete without a page reload. */
export function SocialAccountsPanel() {
  const [accounts, setAccounts] = useState<SocialAccountData[] | null>(null)
  const [error, setError] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<SocialAccountData | null>(null)
  const [pendingDelete, setPendingDelete] = useState<SocialAccountData | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/social-accounts')
      const data = await res.json()
      setAccounts(data.accounts as SocialAccountData[])
      setError(false)
    } catch {
      setError(true)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const toggleStatus = async (account: SocialAccountData) => {
    const next = account.status === 'active' ? 'paused' : 'active'
    try {
      const res = await fetch(`/api/social-accounts/${account.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status: next }),
      })
      if (!res.ok) {
        toast.error('Gagal menyimpan')
        return
      }
      toast.success(next === 'active' ? 'Akun diaktifkan' : 'Akun di-pause')
      void load()
    } catch {
      toast.error('Gagal menyimpan')
    }
  }

  const confirmDelete = async () => {
    const target = pendingDelete
    setPendingDelete(null)
    if (!target) return
    try {
      const res = await fetch(`/api/social-accounts/${target.id}`, { method: 'DELETE' })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Gagal menghapus akun')
        return
      }
      toast.success('Akun sosmed dihapus')
      void load()
    } catch {
      toast.error('Gagal menghapus akun')
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">
          Akun platform untuk publikasi konten organik — penanganannya ditandai agent atau staff.
        </p>
        <Button
          onClick={() => {
            setEditing(null)
            setDialogOpen(true)
          }}
        >
          + Tambah Akun Sosmed
        </Button>
      </div>

      {error && <p className="text-sm text-destructive">Gagal memuat daftar akun sosmed.</p>}
      {!error && accounts === null && (
        <div className="space-y-2">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      )}
      {accounts !== null && accounts.length === 0 && (
        <p className="text-sm text-muted-foreground">Belum ada akun sosmed. Daftarkan handle IG/TikTok/FB/Threads/Shopee.</p>
      )}
      {accounts !== null && accounts.length > 0 && (
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nama / Handle</TableHead>
                <TableHead>Platform</TableHead>
                <TableHead>Ditangani</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Catatan</TableHead>
                <TableHead className="text-right">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {accounts.map((a) => (
                <TableRow key={a.id}>
                  <TableCell className="font-medium">{a.name}</TableCell>
                  <TableCell>
                    <Badge variant="outline">{PLATFORM_LABELS[a.platform] ?? a.platform}</Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant={a.handledBy === 'agent' ? 'default' : 'secondary'}>
                      {a.handledBy === 'agent' ? 'Agent' : 'Staff'}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant={a.status === 'active' ? 'default' : 'secondary'}>
                      {a.status === 'active' ? 'Aktif' : 'Paused'}
                    </Badge>
                  </TableCell>
                  <TableCell className="max-w-56 truncate text-muted-foreground">{a.notes ?? '—'}</TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex justify-end gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setEditing(a)
                          setDialogOpen(true)
                        }}
                      >
                        Edit
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => void toggleStatus(a)}>
                        {a.status === 'active' ? 'Pause' : 'Aktifkan'}
                      </Button>
                      <Button variant="destructive" size="sm" onClick={() => setPendingDelete(a)}>
                        Hapus
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <SocialAccountDialog
        account={editing}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onChanged={() => void load()}
      />

      <AlertDialog open={!!pendingDelete} onOpenChange={(open) => !open && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus Akun Sosmed?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete?.name} akan dihapus permanen. Kalau akun ini nanti sudah dipakai unggahan, penghapusan
              akan ditolak sampai unggahannya dipindah atau dihapus.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmDelete()}>Hapus</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
