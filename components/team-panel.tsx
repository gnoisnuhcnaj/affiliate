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
import { TeamMemberDialog, type TeamMemberData } from './team-member-dialog'

/** Client-side panel so the table refetches after add/edit/toggle/delete without a page reload. */
export function TeamPanel() {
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
      if (!res.ok) {
        toast.error('Gagal menyimpan')
        return
      }
      toast.success(next === 'active' ? 'Anggota diaktifkan' : 'Anggota dinonaktifkan')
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
      const res = await fetch(`/api/team/${target.id}`, { method: 'DELETE' })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Gagal menghapus anggota')
        return
      }
      toast.success('Anggota tim dihapus')
      void load()
    } catch {
      toast.error('Gagal menghapus anggota')
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">
          Pelaku operasional — human eksekutor konten dan identitas agent. PIC Content dipilih dari human aktif.
        </p>
        <Button
          onClick={() => {
            setEditing(null)
            setDialogOpen(true)
          }}
        >
          + Tambah Anggota
        </Button>
      </div>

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
                <TableHead>Tipe</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Catatan</TableHead>
                <TableHead className="text-right">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="font-medium">{m.name}</TableCell>
                  <TableCell>
                    <Badge variant="outline">{m.type === 'agent' ? 'Agent' : 'Human'}</Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant={m.status === 'active' ? 'default' : 'secondary'}>
                      {m.status === 'active' ? 'Aktif' : 'Nonaktif'}
                    </Badge>
                  </TableCell>
                  <TableCell className="max-w-64 truncate text-muted-foreground">{m.notes ?? '—'}</TableCell>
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
                      <Button variant="secondary" size="sm" onClick={() => void toggleStatus(m)}>
                        {m.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}
                      </Button>
                      <Button variant="destructive" size="sm" onClick={() => setPendingDelete(m)}>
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

      <TeamMemberDialog member={editing} open={dialogOpen} onOpenChange={setDialogOpen} onChanged={() => void load()} />

      <AlertDialog open={!!pendingDelete} onOpenChange={(open) => !open && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus Anggota Tim?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete?.name} akan dihapus permanen. Kalau anggota ini pernah dipakai sebagai atribusi
              (PIC/penangan), lebih aman menonaktifkan saja supaya riwayat tetap bisa dibaca.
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
