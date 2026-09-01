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
import { Switch } from '@/components/ui/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useCurrentUser } from '@/hooks/use-current-user'
import { TeamMemberDialog, type TeamMemberData } from './team-member-dialog'

const ROLE_LABEL: Record<string, string> = { admin: 'Admin', editor: 'Editor', viewer: 'Viewer' }

/** Client-side panel so the table refetches after add/edit/toggle/delete without a page reload. */
export function TeamPanel() {
  const { user, loading: userLoading } = useCurrentUser()
  const isAdmin = user?.role === 'admin'
  const [members, setMembers] = useState<TeamMemberData[] | null>(null)
  const [error, setError] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<TeamMemberData | null>(null)
  const [pendingDelete, setPendingDelete] = useState<TeamMemberData | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/team')
      const data = await res.json()
      setMembers(data.members as TeamMemberData[])
      setError(false)
    } catch {
      setError(true)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const toggleStatus = async (member: TeamMemberData) => {
    const next = member.status === 'active' ? 'inactive' : 'active'
    try {
      const res = await fetch(`/api/team/${member.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status: next }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        toast.error(data?.error ?? 'Gagal menyimpan')
        return
      }
      toast.success(next === 'active' ? 'Anggota diaktifkan' : 'Anggota dinonaktifkan')
      void load()
    } catch {
      toast.error('Gagal menyimpan')
    }
  }

  const toggleAffiliateAccess = async (member: TeamMemberData) => {
    const next = !member.canManageAffiliateLinks
    try {
      const res = await fetch(`/api/team/${member.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ canManageAffiliateLinks: next }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        toast.error(data?.error ?? 'Gagal menyimpan')
        return
      }
      toast.success(next ? 'Hak link affiliate diberikan' : 'Hak link affiliate dicabut')
      void load()
    } catch {
      toast.error('Gagal menyimpan')
    }
  }

  // "Hapus" = arsip: the row is kept (status → inactive) so data that still
  // references this member keeps resolving its name. Activating restores it.
  // Archiving also kills the member's login (ADR-0010).
  const confirmArchive = async () => {
    const target = pendingDelete
    setPendingDelete(null)
    if (!target) return
    try {
      const res = await fetch(`/api/team/${target.id}`, { method: 'DELETE' })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Gagal mengarsipkan anggota')
        return
      }
      toast.success('Anggota diarsipkan — data yang memakainya tetap menampilkan namanya')
      void load()
    } catch {
      toast.error('Gagal mengarsipkan anggota')
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">
          Pelaku operasional — human eksekutor konten dan identitas agent. PIC Content dipilih dari human aktif.
        </p>
        {isAdmin && (
          <Button
            onClick={() => {
              setEditing(null)
              setDialogOpen(true)
            }}
          >
            + Tambah Anggota
          </Button>
        )}
      </div>

      {!userLoading && !isAdmin && (
        <p className="text-sm text-muted-foreground">Hanya admin dapat mengelola anggota.</p>
      )}

      {error && <p className="text-sm text-destructive">Gagal memuat daftar anggota tim.</p>}
      {!error && members === null && (
        <div className="space-y-2">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      )}
      {members !== null && members.length === 0 && (
        <p className="text-sm text-muted-foreground">Belum ada anggota tim. Daftarkan human atau agent pertama.</p>
      )}
      {members !== null && members.length > 0 && (
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nama</TableHead>
                <TableHead>Username</TableHead>
                <TableHead>Tipe</TableHead>
                <TableHead>Peran</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Link affiliate</TableHead>
                <TableHead>Catatan</TableHead>
                {isAdmin && <TableHead className="text-right">Aksi</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="font-medium">{m.name}</TableCell>
                  <TableCell className="font-mono text-xs">{m.username ?? '—'}</TableCell>
                  <TableCell>
                    <Badge variant="outline">{m.type === 'agent' ? 'Agent' : 'Human'}</Badge>
                  </TableCell>
                  <TableCell>
                    {m.type === 'agent' ? <span className="text-muted-foreground">—</span> : <Badge variant="outline">{ROLE_LABEL[m.role ?? 'viewer'] ?? m.role}</Badge>}
                  </TableCell>
                  <TableCell>
                    <Badge variant={m.status === 'active' ? 'default' : 'secondary'}>
                      {m.status === 'active' ? 'Aktif' : 'Nonaktif'}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {m.type === 'agent' ? (
                      <span className="text-muted-foreground">—</span>
                    ) : m.role === 'admin' ? (
                      // Admins bypass the gate, so a switch here would lie:
                      // it would show off while they can still edit the links.
                      <Badge variant="outline">Selalu bisa</Badge>
                    ) : (
                      <div className="flex items-center gap-2">
                        <Switch
                          checked={Boolean(m.canManageAffiliateLinks)}
                          onCheckedChange={() => void toggleAffiliateAccess(m)}
                          disabled={!isAdmin}
                          aria-label={`Hak link affiliate untuk ${m.name}`}
                        />
                        <span className="text-xs text-muted-foreground">
                          {m.canManageAffiliateLinks ? 'Bisa' : 'Tidak'}
                        </span>
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="max-w-64 truncate text-muted-foreground">{m.notes ?? '—'}</TableCell>
                  {isAdmin && (
                    <TableCell className="text-right">
                      <div className="inline-flex justify-end gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setEditing(m)
                            setDialogOpen(true)
                          }}
                        >
                          Edit
                        </Button>
                        {m.status === 'active' ? (
                          <Button variant="destructive" size="sm" onClick={() => setPendingDelete(m)}>
                            Arsip
                          </Button>
                        ) : (
                          <Button variant="secondary" size="sm" onClick={() => void toggleStatus(m)}>
                            Aktifkan
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {isAdmin && (
        <>
          <TeamMemberDialog member={editing} open={dialogOpen} onOpenChange={setDialogOpen} onChanged={() => void load()} />

          <AlertDialog open={!!pendingDelete} onOpenChange={(open) => !open && setPendingDelete(null)}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Arsipkan Anggota Tim?</AlertDialogTitle>
                <AlertDialogDescription>
                  {pendingDelete?.name} diarsipkan (bukan dihapus) — datanya tetap terhubung: produk, konten, dan
                  akun yang memakainya sebagai PIC tetap menampilkan namanya sampai PIC-nya diganti. Login anggota
                  ini juga langsung mati. Bisa dikembalikan kapan saja lewat tombol Aktifkan.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Batal</AlertDialogCancel>
                <AlertDialogAction onClick={() => void confirmArchive()}>Arsipkan</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
    </div>
  )
}
