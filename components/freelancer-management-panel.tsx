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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel } from '@/components/ui/alert-dialog'
import { refreshCreatorRegistry } from '@/hooks/use-creator-registry'
import { AccountAuthStatus, AccountPasswordResetDialog } from './account-password-reset-dialog'
import { AccountRowActions } from './account-row-actions'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { InvitationManagementPanel } from './invitation-management-panel'
import { type AccountManagement, type ManagedAccountAuth } from './account-management-types'

interface Profile {
  id: string
  freelancerCode: string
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

export function FreelancerManagementPanel() {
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

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/freelancers', { cache: 'no-store' })
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          setRows([])
          setAccountManagement(null)
          setEditing(null)
          setOpen(false)
          setArchive(null)
        }
        throw new Error('failed')
      }
      const data = await response.json() as { freelancers: Profile[]; accountManagement?: AccountManagement }
      setRows(data.freelancers)
      setAccountManagement(data.accountManagement ?? { provider: 'unavailable', canManage: false, currentStaffId: '' })
      setError(false)
      return data
    } catch {
      setError(true)
      return undefined
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { queueMicrotask(() => { void load() }) }, [load])

  const edit = useCallback((row: Profile) => {
    setEditing(row)
    setFirstName(row.firstName ?? row.name)
    setLastName(row.lastName ?? '')
    setAttempted(false)
    setOpen(true)
  }, [])

  const save = async () => {
    if (!editing || saving) return
    setAttempted(true)
    if (!firstName.trim() || !lastName.trim() || composedName(firstName, lastName).length > 100) return

    setSaving(true)
    try {
      const name = composedName(firstName, lastName)
      const response = await fetch(`/api/freelancers/${editing.id}`, {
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
    { id: 'code', accessorKey: 'freelancerCode', size: 170, meta: { headerTitle: "Kode Creator" }, header: ({ column }) => <DataGridColumnHeader title="Kode Creator" column={column} visibility />, cell: ({ row }) => <span className="font-mono whitespace-nowrap">{row.original.freelancerCode}</span> },
    { id: 'name', accessorKey: 'name', size: 220, meta: { headerTitle: "Nama" }, header: ({ column }) => <DataGridColumnHeader title="Nama" column={column} visibility /> },
    { id: 'username', accessorKey: 'username', size: 180, meta: { headerTitle: "Username" }, header: ({ column }) => <DataGridColumnHeader title="Username" column={column} visibility /> },
    { id: 'auth', accessorFn: (profile) => profile.auth?.state ?? '', size: 180, meta: { headerTitle: "Login" }, header: ({ column }) => <DataGridColumnHeader title="Login" column={column} visibility />, cell: ({ row }) => accountManagement?.provider === 'supabase' ? <AccountAuthStatus auth={row.original.auth} /> : null },
    { id: 'actions', header: 'Aksi', size: 60, enableSorting: false, enableHiding: false, cell: ({ row }) => <>
      {accountManagement?.provider === 'supabase' && accountManagement.selfServiceEnabled === true && <AccountPasswordResetDialog
        endpoint={`/api/freelancers/${row.original.id}/password`}
        name={row.original.name}
        auth={row.original.auth}
        canManage={accountManagement.canManage}
        selfServiceEnabled={accountManagement.selfServiceEnabled === true}
        onChanged={async () => { await load() }}
        onReadStatus={async () => (await load())?.freelancers.find((profile) => profile.id === row.original.id)?.auth}
        menuActions={(resetItem) => <AccountRowActions name={row.original.name}>
          <DropdownMenuItem onSelect={() => edit(row.original)}>Edit</DropdownMenuItem>
          {resetItem}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant={row.original.archivedAt ? 'default' : 'destructive'} onSelect={() => setArchive(row.original)}>{row.original.archivedAt ? 'Aktifkan' : 'Arsipkan'}</DropdownMenuItem>
        </AccountRowActions>}
      />}
      {(accountManagement?.provider !== 'supabase' || accountManagement.selfServiceEnabled !== true) && <AccountRowActions name={row.original.name}>
        <DropdownMenuItem onSelect={() => edit(row.original)}>Edit</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant={row.original.archivedAt ? 'default' : 'destructive'} onSelect={() => setArchive(row.original)}>{row.original.archivedAt ? 'Aktifkan' : 'Arsipkan'}</DropdownMenuItem>
      </AccountRowActions>}
    </> },
  ], [accountManagement, edit, load])
  const data = useMemo(() => error ? [] : rows, [error, rows])
  const table = useTable({ features: dataGridFeatures, data, columns, defaultColumn: { meta: { skeleton: <Skeleton className="h-4 w-20" /> } }, manualPagination: true, autoResetPageIndex: false, getRowId: (row: Profile) => row.id })
  const invitationsEnabled = accountManagement?.provider === 'supabase' && accountManagement.invitationsEnabled === true

  return <div className="flex min-w-0 flex-col gap-4">
    {accountManagement && <InvitationManagementPanel realm="creator" enabled={invitationsEnabled} canManage={accountManagement.canManage} unavailableMessage={accountManagement.provider === 'legacy' ? 'Undangan belum tersedia pada mode lokal legacy.' : undefined} />}
    <DataGrid table={table} recordCount={data.length} isLoading={loading}
      emptyMessage={error ? <div className="flex items-center justify-center gap-3"><span>Gagal memuat Creator.</span><Button variant="outline" size="sm" onClick={() => void load()}>Coba lagi</Button></div> : 'Belum ada Creator.'}
      tableLayout={{ width: 'fixed', columnsResizable: true, columnsMovable: true, columnsVisibility: true }}>
      <Card className="min-w-0 w-full border border-border p-0"><DataGridContainer><DataGridScrollArea orientation="horizontal"><DataGridTable /></DataGridScrollArea></DataGridContainer></Card>
    </DataGrid>
    <Dialog open={open} onOpenChange={(next) => { if (!saving) { setOpen(next); if (!next) setAttempted(false) } }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit Creator</DialogTitle>
          <DialogDescription>Username dan tanggal bergabung dikelola sistem dan tidak dapat diubah dari profil ini.</DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <>
            <Field data-invalid={attempted && (!firstName.trim() || composedName(firstName, lastName).length > 100)}><FieldLabel htmlFor="creator-first-name">Nama depan</FieldLabel><Input id="creator-first-name" maxLength={100} value={firstName} onChange={(event) => setFirstName(event.target.value)} aria-invalid={attempted && (!firstName.trim() || composedName(firstName, lastName).length > 100)} />{attempted && !firstName.trim() && <FieldError>Nama depan wajib diisi.</FieldError>}</Field>
            <Field data-invalid={attempted && (!lastName.trim() || composedName(firstName, lastName).length > 100)}><FieldLabel htmlFor="creator-last-name">Nama belakang</FieldLabel><Input id="creator-last-name" maxLength={100} value={lastName} onChange={(event) => setLastName(event.target.value)} aria-invalid={attempted && (!lastName.trim() || composedName(firstName, lastName).length > 100)} />{attempted && !lastName.trim() && <FieldError>Nama belakang wajib diisi.</FieldError>}{attempted && firstName.trim() && lastName.trim() && composedName(firstName, lastName).length > 100 && <FieldError>Gabungan nama maksimal 100 karakter.</FieldError>}</Field>
          </>
          {editing?.email && <Field><FieldLabel>Email {editing.emailVerified ? '(terverifikasi)' : '(belum terverifikasi)'}</FieldLabel><Input value={editing.email} readOnly aria-readonly="true" /></Field>}
          <Field><FieldLabel>Username</FieldLabel><Input value={editing?.username ?? ''} readOnly aria-readonly="true" /><FieldDescription>Username login tidak dapat diubah dari profil.</FieldDescription></Field>
        </FieldGroup>
        <DialogFooter>
          <Button variant="outline" disabled={saving} onClick={() => setOpen(false)}>Batal</Button>
          <Button disabled={saving} onClick={() => void save()}>{saving ? 'Menyimpan…' : 'Simpan'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <AlertDialog open={archive !== null} onOpenChange={(next) => { if (!next && !saving) setArchive(null) }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{archive?.archivedAt ? 'Aktifkan' : 'Arsipkan'} Creator?</AlertDialogTitle><AlertDialogDescription>Arsip memutus akses portal dan sesi lama tanpa menghapus kiriman/riwayat.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={saving}>Batal</AlertDialogCancel><Button disabled={saving} onClick={async () => { if (!archive) return; setSaving(true); try { const response = await fetch(`/api/freelancers/${archive.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ archived: !archive.archivedAt, expectedRevision: archive.revision }) }); if (!response.ok) throw new Error('failed'); setArchive(null); await load(); void refreshCreatorRegistry() } catch { toast.error('Gagal mengubah profil') } finally { setSaving(false) } }}>Konfirmasi</Button></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </div>
}
