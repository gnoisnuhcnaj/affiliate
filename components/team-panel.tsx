'use client'

import { refreshCreatorRegistry } from '@/hooks/use-creator-registry'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/reui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { type ColumnDef, useTable } from '@tanstack/react-table'
import { DataGrid, DataGridContainer, dataGridFeatures, type DataGridFeatures } from '@/components/reui/data-grid/data-grid'
import { DataGridColumnHeader } from '@/components/reui/data-grid/data-grid-column-header'
import { DataGridScrollArea } from '@/components/reui/data-grid/data-grid-scroll-area'
import { DataGridTable } from '@/components/reui/data-grid/data-grid-table'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useCurrentUser } from '@/hooks/use-current-user'
import { TeamMemberDialog, type TeamMemberData } from './team-member-dialog'
import type { AccountManagement } from './account-management-types'
import { AdminPasswordResetDialog } from './admin-password-reset-dialog'
import { AccountRowActions } from './account-row-actions'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { InvitationManagementPanel } from './invitation-management-panel'
import { TeamAccessDialog } from './team-access-dialog'
import { hasPagePermission } from '@/lib/pages'

/** Client-side panel so the table refetches after add/edit/toggle/delete without a page reload. */
export function TeamPanel({ title = 'Team' }: { title?: string }) {
  const { user, loading: userLoading } = useCurrentUser()
  const isFounder = user?.accountLevel === 'founder'
  const canEdit = !!user && hasPagePermission(user, '/team', 'edit')
  const canManage = !!user && hasPagePermission(user, '/team', 'manage')
  const [members, setMembers] = useState<TeamMemberData[] | null>(null)
  const [accountManagement, setAccountManagement] = useState<AccountManagement | null>(null)
  const [error, setError] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<TeamMemberData | null>(null)
  const [resetTarget, setResetTarget] = useState<TeamMemberData | null>(null)
  const [accessTarget, setAccessTarget] = useState<TeamMemberData | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/team', { cache: 'no-store' })
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          setMembers([])
          setAccountManagement(null)
          setEditing(null)
          setResetTarget(null)
          setDialogOpen(false)
        }
        throw new Error('Failed to fetch team')
      }
      const data = await res.json() as { members: TeamMemberData[]; accountManagement?: AccountManagement }
      setMembers(data.members)
      setResetTarget((current) => current && data.accountManagement?.canManage ? data.members.find((member) => member.id === current.id && member.auth?.canReset === true) ?? null : null)
      setEditing((current) => current ? data.members.find((member) => member.id === current.id) ?? current : null)
      setAccountManagement(data.accountManagement ?? { provider: 'unavailable', canManage: false, currentStaffId: '' })
      setError(false)
      return data
    } catch {
      setError(true)
      return undefined
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const toggleStatus = useCallback(async (member: TeamMemberData) => {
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
  }, [load])

  const toggleAffiliateAccess = useCallback(async (member: TeamMemberData) => {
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
  }, [load])


  const columns = useMemo<ColumnDef<DataGridFeatures, TeamMemberData>[]>(() => [
    { id: 'status', accessorFn: (m) => m.status === 'active' ? 'Aktif' : 'Nonaktif', size: 130,
      meta: { headerTitle: "Status" }, header: ({ column }) => <DataGridColumnHeader title="Status" column={column} visibility />,
      cell: ({ row }) => <Badge variant={row.original.status === 'active' ? 'success-light' : 'outline'}>{row.getValue('status')}</Badge> },
    { id: 'name', accessorKey: 'name', size: 200,
      meta: { headerTitle: "Nama" }, header: ({ column }) => <DataGridColumnHeader title="Nama" column={column} visibility />,
      cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
    { id: 'username', accessorFn: (m) => m.username ?? '', size: 170,
      meta: { headerTitle: "Username" }, header: ({ column }) => <DataGridColumnHeader title="Username" column={column} visibility />,
      cell: ({ row }) => <span className="font-mono text-xs">{row.original.username ?? '—'}</span> },
    { id: 'email', accessorFn: (m) => m.email ?? '', size: 240,
      meta: { headerTitle: "Email" }, header: ({ column }) => <DataGridColumnHeader title="Email" column={column} visibility />,
      cell: ({ row }) => <span className="block truncate" title={row.original.email ?? undefined}>{row.original.email || '—'}</span> },
    { id: 'type', accessorFn: (m) => m.type === 'agent' ? 'Agent' : 'Human', size: 120,
      meta: { headerTitle: "Tipe" }, header: ({ column }) => <DataGridColumnHeader title="Tipe" column={column} visibility />,
      cell: ({ row }) => <Badge variant="outline">{row.getValue('type')}</Badge> },
    { id: 'role', accessorFn: (m) => m.type === 'agent' ? '—' : m.accountLevel === 'founder' ? 'Founder' : m.accountLevel === 'admin' ? 'Admin' : 'User', size: 120,
      meta: { headerTitle: "Level akun" }, header: ({ column }) => <DataGridColumnHeader title="Level akun" column={column} visibility />,
      cell: ({ row }) => row.original.type === 'agent' ? <span className="text-muted-foreground">—</span> : <Badge variant="outline">{row.getValue('role')}</Badge> },
    { id: 'affiliate', accessorFn: (m) => m.type === 'agent' ? '—' : m.accountLevel === 'founder' || (m.pagePermissions == null && m.role === 'admin') ? 'Selalu bisa' : m.canManageAffiliateLinks ? 'Bisa' : 'Tidak', size: 170,
      meta: { headerTitle: "Link affiliate" }, header: ({ column }) => <DataGridColumnHeader title="Link affiliate" column={column} visibility />,
      cell: ({ row }) => {
        const m = row.original
        return m.type === 'agent' ? (
          <span className="text-muted-foreground">—</span>
        ) : m.accountLevel === 'founder' || (m.pagePermissions == null && m.role === 'admin') ? (
          <Badge variant="outline">Selalu bisa</Badge>
        ) : (
          <div className="flex items-center gap-2">
            <Switch checked={Boolean(m.canManageAffiliateLinks)} onCheckedChange={() => void toggleAffiliateAccess(m)} disabled={!isFounder} aria-label={`Hak link affiliate untuk ${m.name}`} />
            <span className="text-xs text-muted-foreground">{m.canManageAffiliateLinks ? 'Bisa' : 'Tidak'}</span>
          </div>
        )
      } },
    { id: 'notes', accessorFn: (m) => m.notes ?? '', size: 220,
      meta: { headerTitle: "Catatan" }, header: ({ column }) => <DataGridColumnHeader title="Catatan" column={column} visibility />,
      cell: ({ row }) => <span className="block truncate text-muted-foreground" title={row.original.notes ?? undefined}>{row.original.notes ?? '—'}</span> },
    ...(canEdit || isFounder ? [{ id: 'actions', header: () => null, size: 48, minSize: 48, maxSize: 48, meta: { cellClassName: 'text-right px-2' }, enableResizing: false, enableSorting: false, enableHiding: false,
      cell: ({ row }) => {
        const m = row.original
        return <div className="flex items-center justify-end gap-2">
          <AccountRowActions name={m.name}>
            {canEdit && m.accountLevel !== 'founder' && <DropdownMenuItem onSelect={() => { setEditing(m); setDialogOpen(true) }}>Edit</DropdownMenuItem>}
            {isFounder && m.type === 'human' && <DropdownMenuItem onSelect={() => setAccessTarget(m)}>Akses</DropdownMenuItem>}
            {accountManagement?.provider === 'supabase' && accountManagement.canManage && m.auth?.canReset === true && <DropdownMenuItem onSelect={() => setResetTarget(m)}>Reset password</DropdownMenuItem>}
            {canManage && m.accountLevel !== 'founder' && m.status === 'inactive' && <DropdownMenuItem onSelect={() => void toggleStatus(m)}>Aktifkan</DropdownMenuItem>}
          </AccountRowActions>
        </div>
      } } satisfies ColumnDef<DataGridFeatures, TeamMemberData>] : []),
  ], [accountManagement, canEdit, canManage, isFounder, toggleAffiliateAccess, toggleStatus])
  const data = useMemo(() => error ? [] : members ?? [], [error, members])
  const table = useTable({ features: dataGridFeatures, data, columns, defaultColumn: { meta: { skeleton: <Skeleton className="h-4 w-20" /> } }, manualPagination: true, autoResetPageIndex: false, getRowId: (m: TeamMemberData) => m.id })

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {title && <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>}
      {!userLoading && !canEdit && <p className="text-sm text-muted-foreground">Akses Team Anda hanya untuk melihat.</p>}
      {canManage && accountManagement && <InvitationManagementPanel realm="staff" enabled={accountManagement.provider === 'supabase' && accountManagement.invitationsEnabled === true} canManage={accountManagement.canManage} unavailableMessage={accountManagement.provider === 'legacy' ? 'Undangan belum tersedia pada mode lokal legacy.' : undefined} />}
      <DataGrid table={table} recordCount={data.length} isLoading={members === null && !error}
        emptyMessage={error ? <div className="flex items-center justify-center gap-3"><span>Gagal memuat daftar anggota team.</span><Button variant="outline" size="sm" onClick={() => void load()}>Coba lagi</Button></div> : 'Belum ada anggota.'}
        tableLayout={{ width: 'fixed', columnsResizable: true, columnsMovable: true, columnsVisibility: true }}>
        <Card className="min-w-0 w-full border border-border p-0">
          <DataGridContainer><DataGridScrollArea orientation="horizontal"><DataGridTable /></DataGridScrollArea></DataGridContainer>
        </Card>
      </DataGrid>
      <AdminPasswordResetDialog target={resetTarget ? { id: resetTarget.id, name: resetTarget.name, endpoint: `/api/team/${resetTarget.id}/password` } : null} onClose={() => setResetTarget(null)} onChanged={async () => { await load() }} />
      {isFounder && <TeamAccessDialog member={accessTarget} onClose={() => setAccessTarget(null)} onChanged={load} />}
      {canEdit && accountManagement && <TeamMemberDialog canManage={canManage} member={editing} open={dialogOpen} onOpenChange={setDialogOpen} onChanged={async () => { await load(); await refreshCreatorRegistry() }} accountManagement={accountManagement} />}
    </div>
  )
}
