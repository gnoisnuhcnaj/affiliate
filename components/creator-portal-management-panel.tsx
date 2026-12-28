'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { type ColumnDef, useTable } from '@tanstack/react-table'
import { DataGrid, DataGridContainer, dataGridFeatures, type DataGridFeatures } from '@/components/reui/data-grid/data-grid'
import { DataGridColumnHeader } from '@/components/reui/data-grid/data-grid-column-header'
import { DataGridScrollArea } from '@/components/reui/data-grid/data-grid-scroll-area'
import { DataGridTable } from '@/components/reui/data-grid/data-grid-table'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Badge } from '@/components/reui/badge'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { AlertDialog, AlertDialogAction, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel } from '@/components/ui/alert-dialog'
import { refreshCreatorRegistry } from '@/hooks/use-creator-registry'
import { AdminPasswordResetDialog } from './admin-password-reset-dialog'
import { AccountRowActions } from './account-row-actions'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { InvitationManagementPanel } from './invitation-management-panel'
import { type AccountManagement, type ManagedAccountAuth } from './account-management-types'
import { useCurrentUser } from '@/hooks/use-current-user'
import { hasPagePermission } from '@/lib/pages'

interface Profile {
  id: string
  creatorCode: string
  creatorId: string
  dateJoin: string | null
  name: string
  firstName?: string | null
  lastName?: string | null
  email?: string | null
  emailVerified?: boolean
  username: string
  archivedAt: string | null
  revision: number
  employmentStatus: string
  auth?: ManagedAccountAuth
}

function composedName(firstName: string, lastName: string): string {
  return `${firstName.trim()} ${lastName.trim()}`.trim()
}

export function CreatorPortalManagementPanel() {
  const { user } = useCurrentUser()
  const canViewTeam = user !== null && hasPagePermission(user, '/team', 'view')
  const canEditTeam = user !== null && hasPagePermission(user, '/team', 'edit')
  const canManageTeam = user !== null && hasPagePermission(user, '/team', 'manage')
  const [rows, setRows] = useState<Profile[]>([])
  const [accountManagement, setAccountManagement] = useState<AccountManagement | null>(null)
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Profile | null>(null)
  const [archive, setArchive] = useState<Profile | null>(null)
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [resetTarget, setResetTarget] = useState<Profile | null>(null)

  const load = useCallback(async () => {
    if (!canViewTeam) {
      setRows([])
      setAccountManagement(null)
      setEditing(null)
      setResetTarget(null)
      setOpen(false)
      setArchive(null)
      setError(false)
      setLoading(false)
      return undefined
    }
    try {
      const response = await fetch('/api/creator-space/profiles', { cache: 'no-store' })
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          setRows([])
          setAccountManagement(null)
          setEditing(null)
          setResetTarget(null)
          setOpen(false)
          setArchive(null)
        }
        throw new Error('failed')
      }
      const data = await response.json() as { creatorProfiles: Profile[]; accountManagement?: AccountManagement }
      setRows(data.creatorProfiles)
      setResetTarget((current) => current && canManageTeam && data.accountManagement?.canManage ? data.creatorProfiles.find((profile) => profile.id === current.id && profile.auth?.canReset === true) ?? null : null)
      setAccountManagement(data.accountManagement ?? { provider: 'unavailable', canManage: false, currentStaffId: '' })
      setError(false)
      return data
    } catch {
      setError(true)
      return undefined
    } finally {
      setLoading(false)
    }
  }, [canManageTeam, canViewTeam])

  useEffect(() => { queueMicrotask(() => { void load() }) }, [load])

  useEffect(() => {
    if (!canEditTeam) {
      setEditing(null)
      setOpen(false)
    }
    if (!canManageTeam) {
      setArchive(null)
      setResetTarget(null)
    }
  }, [canEditTeam, canManageTeam])

  const edit = useCallback((row: Profile) => {
    if (!canEditTeam) return
    setEditing(row)
    setFirstName(row.firstName ?? row.name)
    setLastName(row.lastName ?? '')
    setAttempted(false)
    setOpen(true)
  }, [canEditTeam])

  const save = async () => {
    if (!canEditTeam || !editing || saving) return
    setAttempted(true)
    if (!firstName.trim() || !lastName.trim() || composedName(firstName, lastName).length > 100) return

    setSaving(true)
    try {
      const name = composedName(firstName, lastName)
      const response = await fetch(`/api/creator-space/profiles/${editing.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name, firstName: firstName.trim(), lastName: lastName.trim(),
          expectedRevision: editing.revision,
        }),
      })
      await response.json().catch(() => null)
      if (!response.ok) {
        toast.error('Profil Creator belum dapat disimpan.')
        return
      }
      setOpen(false)
      await load()
      void refreshCreatorRegistry()
      toast.success('Profil Creator diperbarui')
    } catch {
      toast.error('Profil Creator belum dapat disimpan.')
    } finally {
      setSaving(false)
    }
  }

  const columns = useMemo<ColumnDef<DataGridFeatures, Profile>[]>(() => [
    { id: 'status', accessorFn: (profile) => profile.archivedAt ? 'Arsip' : profile.employmentStatus !== 'freelance' ? 'Status kerja bukan Freelance' : 'Aktif', size: 150, meta: { headerTitle: "Status" }, header: ({ column }) => <DataGridColumnHeader title="Status" column={column} visibility />, cell: ({ row }) => <Badge variant={row.original.archivedAt ? 'invert' : 'success-light'}>{row.original.archivedAt ? 'Arsip' : row.original.employmentStatus !== 'freelance' ? 'Status kerja bukan Freelance' : 'Aktif'}</Badge> },
    { id: 'code', accessorKey: 'creatorCode', size: 170, meta: { headerTitle: "Kode Creator" }, header: ({ column }) => <DataGridColumnHeader title="Kode Creator" column={column} visibility />, cell: ({ row }) => <span className="font-mono whitespace-nowrap">{row.original.creatorCode}</span> },
    { id: 'name', accessorKey: 'name', size: 220, meta: { headerTitle: "Nama" }, header: ({ column }) => <DataGridColumnHeader title="Nama" column={column} visibility /> },
    { id: 'username', accessorKey: 'username', size: 180, meta: { headerTitle: "Username" }, header: ({ column }) => <DataGridColumnHeader title="Username" column={column} visibility /> },
    { id: 'email', accessorFn: (profile) => profile.email ?? '', size: 240, meta: { headerTitle: "Email" }, header: ({ column }) => <DataGridColumnHeader title="Email" column={column} visibility />, cell: ({ row }) => <span className="block truncate" title={row.original.email ?? undefined}>{row.original.email || '—'}</span> },
    { id: 'actions', header: () => null, size: 48, minSize: 48, maxSize: 48, meta: { cellClassName: 'text-right px-2' }, enableResizing: false, enableSorting: false, enableHiding: false, cell: ({ row }) => {
      const canResetPassword = canManageTeam && accountManagement?.provider === 'supabase' && accountManagement.canManage && row.original.auth?.canReset === true
      if (!canEditTeam && !canManageTeam && !canResetPassword) return null
      return <AccountRowActions name={row.original.name}>
        {canEditTeam && <DropdownMenuItem onSelect={() => edit(row.original)}>Edit</DropdownMenuItem>}
        {canResetPassword && <DropdownMenuItem onSelect={() => setResetTarget(row.original)}>Reset password</DropdownMenuItem>}
        {canManageTeam && <>
          {(canEditTeam || canResetPassword) && <DropdownMenuSeparator />}
          <DropdownMenuItem variant={row.original.archivedAt ? 'default' : 'destructive'} onSelect={() => setArchive(row.original)}>{row.original.archivedAt ? 'Aktifkan' : 'Arsipkan'}</DropdownMenuItem>
        </>}
      </AccountRowActions>
    } },
  ], [accountManagement, canEditTeam, canManageTeam, edit])
  const data = useMemo(() => error ? [] : rows, [error, rows])
  const table = useTable({ features: dataGridFeatures, data, columns, defaultColumn: { meta: { skeleton: <Skeleton className="h-4 w-20" /> } }, manualPagination: true, autoResetPageIndex: false, getRowId: (row: Profile) => row.id })
  const invitationsEnabled = accountManagement?.provider === 'supabase' && accountManagement.invitationsEnabled === true
  const canManageCreatorIdentity = canManageTeam && accountManagement?.canManage === true

  return <div className="flex min-w-0 flex-col gap-4">
    {accountManagement && canManageCreatorIdentity && <InvitationManagementPanel realm="creator" enabled={invitationsEnabled} canManage={canManageCreatorIdentity} unavailableMessage={accountManagement.provider === 'legacy' ? 'Undangan belum tersedia pada mode lokal legacy.' : undefined} />}
    <DataGrid table={table} recordCount={data.length} isLoading={loading}
      emptyMessage={error ? <div className="flex items-center justify-center gap-3"><span>Gagal memuat Creator.</span><Button variant="outline" size="sm" onClick={() => void load()}>Coba lagi</Button></div> : 'Belum ada Creator.'}
      tableLayout={{ width: 'fixed', columnsResizable: true, columnsMovable: true, columnsVisibility: true }}>
      <Card className="min-w-0 w-full border border-border p-0"><DataGridContainer><DataGridScrollArea orientation="horizontal"><DataGridTable /></DataGridScrollArea></DataGridContainer></Card>
    </DataGrid>
    <AdminPasswordResetDialog target={canManageCreatorIdentity && resetTarget ? { id: resetTarget.id, name: resetTarget.name, endpoint: `/api/creator-space/profiles/${resetTarget.id}/password` } : null} onClose={() => setResetTarget(null)} onChanged={async () => { await load() }} />
    <Dialog open={canEditTeam && open} onOpenChange={(next) => { if (!saving && canEditTeam) { setOpen(next); if (!next) setAttempted(false) } }}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>Edit Creator</DialogTitle>
        </DialogHeader>
        <FieldGroup>
          <>
            <Field className="settings-required" data-invalid={attempted && (!firstName.trim() || composedName(firstName, lastName).length > 100)}><FieldLabel htmlFor="creator-first-name">Nama depan</FieldLabel><Input id="creator-first-name" placeholder="Isi nama depan" maxLength={100} value={firstName} readOnly={!canEditTeam} aria-readonly={!canEditTeam} onChange={(event) => setFirstName(event.target.value)} aria-invalid={attempted && (!firstName.trim() || composedName(firstName, lastName).length > 100)} />{attempted && !firstName.trim() && <FieldError>Nama depan wajib diisi.</FieldError>}</Field>
            <Field className="settings-required" data-invalid={attempted && (!lastName.trim() || composedName(firstName, lastName).length > 100)}><FieldLabel htmlFor="creator-last-name">Nama belakang</FieldLabel><Input id="creator-last-name" placeholder="Isi nama belakang" maxLength={100} value={lastName} readOnly={!canEditTeam} aria-readonly={!canEditTeam} onChange={(event) => setLastName(event.target.value)} aria-invalid={attempted && (!lastName.trim() || composedName(firstName, lastName).length > 100)} />{attempted && !lastName.trim() && <FieldError>Nama belakang wajib diisi.</FieldError>}{attempted && firstName.trim() && lastName.trim() && composedName(firstName, lastName).length > 100 && <FieldError>Gabungan nama maksimal 100 karakter.</FieldError>}</Field>
          </>
          {editing?.email && <Field><FieldLabel>Email {editing.emailVerified ? '(terverifikasi)' : '(belum terverifikasi)'}</FieldLabel><Input value={editing.email} readOnly aria-readonly="true" /></Field>}
          <Field><FieldLabel>Username</FieldLabel><Input value={editing?.username ?? ''} readOnly aria-readonly="true" /><FieldDescription>Username login tidak dapat diubah dari profil.</FieldDescription></Field>
        </FieldGroup>
        <DialogFooter>
          <Button variant="outline" disabled={saving} onClick={() => { setOpen(false); setAttempted(false) }}>Batal</Button>
          {canEditTeam && <Button disabled={saving} onClick={() => void save()}>{saving ? 'Menyimpan…' : 'Simpan'}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <AlertDialog
      open={canManageTeam && archive !== null}
      onOpenChange={(next) => {
        if (!next && !saving && canManageTeam) setArchive(null)
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{archive?.archivedAt ? 'Aktifkan' : 'Arsipkan'} Creator?</AlertDialogTitle>
          <AlertDialogDescription>Arsip memutus akses portal dan sesi lama tanpa menghapus kiriman/riwayat.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={saving}>Batal</AlertDialogCancel>
          <AlertDialogAction
            disabled={saving || !canManageTeam}
            onClick={async (event) => {
              event.preventDefault()
              if (!canManageTeam || !archive) return
              setSaving(true)
              try {
                const response = await fetch(`/api/creator-space/profiles/${archive.id}`, {
                  method: 'PATCH',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ archived: !archive.archivedAt, expectedRevision: archive.revision }),
                })
                if (!response.ok) throw new Error('failed')
                setArchive(null)
                await load()
                void refreshCreatorRegistry()
              } catch {
                toast.error('Gagal mengubah profil')
              } finally {
                setSaving(false)
              }
            }}
          >
            {saving ? 'Menyimpan…' : 'Konfirmasi'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
}
