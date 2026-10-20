'use client'

import { refreshCreatorRegistry } from '@/hooks/use-creator-registry'
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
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
import { AccountAuthStatus, AccountPasswordResetDialog } from './account-password-reset-dialog'
import type { AccountManagement } from './account-management-types'

const ROLE_LABEL: Record<string, string> = { admin: 'Admin', editor: 'Editor', viewer: 'Viewer' }
const RESET_OWNER_MESSAGE = 'Pengelola owner yang sedang login tidak dapat mereset password-nya sendiri.'

/** Client-side panel so the table refetches after add/edit/toggle/delete without a page reload. */
export function TeamPanel({ title = 'Team' }: { title?: string }) {
  const { user, loading: userLoading } = useCurrentUser()
  const isAdmin = user?.role === 'admin'
  const [members, setMembers] = useState<TeamMemberData[] | null>(null)
  const [accountManagement, setAccountManagement] = useState<AccountManagement | null>(null)
  const [error, setError] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<TeamMemberData | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/team', { cache: 'no-store' })
      if (!res.ok) throw new Error('Failed to fetch team')
      const data = await res.json() as { members: TeamMemberData[]; accountManagement?: AccountManagement }
      setMembers(data.members)
      setEditing((current) => current ? data.members.find((member) => member.id === current.id) ?? current : null)
      setAccountManagement(data.accountManagement ?? { provider: 'unavailable', canManage: false, currentStaffId: '' })
      setError(false)
      return data
    } catch {
      setError(true)
      return undefined
    }
  }, [])

  const findByUsername = useCallback(async (username: string) => {
    const response = await fetch('/api/team', { cache: 'no-store' })
    if (!response.ok) throw new Error('Failed to read team status')
    const data = await response.json() as { members: TeamMemberData[] }
    setMembers(data.members)
    return data.members.find((member) => member.username?.toLowerCase() === username.toLowerCase())
  }, [])

  useEffect(() => { void load() }, [load])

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
      void load(); void refreshCreatorRegistry()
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
      void load(); void refreshCreatorRegistry()
    } catch {
      toast.error('Gagal menyimpan')
    }
  }

  const readAccount = useCallback(async (id: string) => {
    const response = await fetch('/api/team', { cache: 'no-store' })
    if (!response.ok) throw new Error('Failed to read team status')
    const data = await response.json() as { members: TeamMemberData[] }
    setMembers(data.members)
    const fresh = data.members.find((member) => member.id === id)
    setEditing((current) => current?.id === id ? fresh ?? current : current)
    return fresh
  }, [])

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-4">
        {title && <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>}
        {isAdmin && <Button className="ml-auto" onClick={() => { setEditing(null); setDialogOpen(true) }}>+ New Team</Button>}
      </div>

      {!userLoading && !isAdmin && <p className="text-sm text-muted-foreground">Hanya admin dapat mengelola anggota.</p>}
      {error && <p className="text-sm text-destructive">Gagal memuat daftar anggota team.</p>}
      {!error && members === null && <div className="space-y-2"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>}
      {members !== null && members.length === 0 && <p className="text-sm text-muted-foreground">Belum ada anggota. Daftarkan human atau agent pertama.</p>}
      {members !== null && members.length > 0 && <div className="overflow-hidden rounded-lg border">
        <Table>
          <TableHeader><TableRow>
            <TableHead>Status</TableHead><TableHead>Nama</TableHead><TableHead>Username</TableHead><TableHead>Tipe</TableHead><TableHead>Peran</TableHead><TableHead>Link affiliate</TableHead><TableHead>Catatan</TableHead>
            {isAdmin && <TableHead className="text-right">Aksi</TableHead>}
          </TableRow></TableHeader>
          <TableBody>{members.map((m) => <TableRow key={m.id}>
            <TableCell><Badge variant={m.status === 'active' ? 'default' : 'secondary'}>{m.status === 'active' ? 'Aktif' : 'Nonaktif'}</Badge></TableCell>
            <TableCell className="font-medium">{m.name}</TableCell>
            <TableCell className="font-mono text-xs">{m.username ?? '—'}</TableCell>
            <TableCell><Badge variant="outline">{m.type === 'agent' ? 'Agent' : 'Human'}</Badge></TableCell>
            <TableCell>{m.type === 'agent' ? <span className="text-muted-foreground">—</span> : <Badge variant="outline">{ROLE_LABEL[m.role ?? 'viewer'] ?? m.role}</Badge>}</TableCell>
            <TableCell>
              {m.type === 'agent' ? (
                <span className="text-muted-foreground">—</span>
              ) : m.role === 'admin' ? (
                <Badge variant="outline">Selalu bisa</Badge>
              ) : (
                <div className="flex items-center gap-2">
                  <Switch checked={Boolean(m.canManageAffiliateLinks)} onCheckedChange={() => void toggleAffiliateAccess(m)} disabled={!isAdmin} aria-label={`Hak link affiliate untuk ${m.name}`} />
                  <span className="text-xs text-muted-foreground">{m.canManageAffiliateLinks ? 'Bisa' : 'Tidak'}</span>
                </div>
              )}
            </TableCell>
            <TableCell className="max-w-64 truncate text-muted-foreground">{m.notes ?? '—'}</TableCell>
            {isAdmin && <TableCell className="text-right"><div className="inline-flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => { setEditing(m); setDialogOpen(true) }}>Edit</Button>
              {accountManagement?.provider === 'supabase' && m.type === 'human' && <>
                <AccountAuthStatus auth={m.auth} />
                <AccountPasswordResetDialog
                  endpoint={`/api/team/${m.id}/password`}
                  name={m.name}
                  auth={m.auth}
                  canManage={accountManagement.canManage}
                  selfOwner={accountManagement.currentStaffId === m.id}
                  onChanged={async () => { await load() }}
                  onReadStatus={async () => (await readAccount(m.id))?.auth}
                />
                {accountManagement.currentStaffId === m.id && m.auth?.state === 'provisioned' && <span className="sr-only" title={RESET_OWNER_MESSAGE}>{RESET_OWNER_MESSAGE}</span>}
              </>}
              {m.status === 'inactive' && <Button variant="secondary" size="sm" onClick={() => void toggleStatus(m)}>Aktifkan</Button>}
            </div></TableCell>}
          </TableRow>)}</TableBody>
        </Table>
      </div>}
      {isAdmin && accountManagement && <TeamMemberDialog member={editing} open={dialogOpen} onOpenChange={setDialogOpen} onChanged={async () => { await load(); await refreshCreatorRegistry() }} onReadAccount={findByUsername} onReadMember={readAccount} accountManagement={accountManagement} />}
    </div>
  )
}
