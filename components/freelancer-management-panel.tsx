'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { type ColumnDef, useTable } from '@tanstack/react-table'
import { DataGrid, DataGridContainer, dataGridFeatures, type DataGridFeatures } from '@/components/reui/data-grid/data-grid'
import { DataGridTable } from '@/components/reui/data-grid/data-grid-table'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/reui/badge'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { businessDateToday } from '@/lib/day-window'
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel } from '@/components/ui/alert-dialog'
import { refreshCreatorRegistry } from '@/hooks/use-creator-registry'
import { AccountAuthStatus, AccountPasswordResetDialog } from './account-password-reset-dialog'
import { SupabaseCredentialFields } from './account-credential-fields'
import { isValidAccountEmail, isValidAccountPassword, type AccountManagement, type ManagedAccountAuth } from './account-management-types'

interface Profile {
  id: string
  freelancerCode: string
  creatorId: string
  dateJoin: string | null
  name: string
  username: string
  archivedAt: string | null
  revision: number
  employmentStatus: string
  auth?: ManagedAccountAuth
}

export function FreelancerManagementPanel() {
  const [rows, setRows] = useState<Profile[]>([])
  const [accountManagement, setAccountManagement] = useState<AccountManagement | null>(null)
  const [error, setError] = useState(false)
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Profile | null>(null)
  const [archive, setArchive] = useState<Profile | null>(null)
  const [name, setName] = useState('')
  const [dateJoin, setDateJoin] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [email, setEmail] = useState('')
  const [emailConfirmed, setEmailConfirmed] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [blockedCreateUsername, setBlockedCreateUsername] = useState('')
  const [createBlockReason, setCreateBlockReason] = useState('')
  const [createReadbackPending, setCreateReadbackPending] = useState(false)

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/freelancers', { cache: 'no-store' })
      if (!response.ok) throw new Error('failed')
      const data = await response.json() as { freelancers: Profile[]; accountManagement?: AccountManagement }
      setRows(data.freelancers)
      setAccountManagement(data.accountManagement ?? { provider: 'unavailable', canManage: false, currentStaffId: '' })
      setError(false)
      return data
    } catch {
      setError(true)
      return undefined
    }
  }, [])

  useEffect(() => { void load() }, [load])
  useEffect(() => {
    const refresh = () => void load()
    window.addEventListener('team-creator-linked', refresh)
    return () => window.removeEventListener('team-creator-linked', refresh)
  }, [load])

  const clearForm = () => {
    setName('')
    setDateJoin(businessDateToday())
    setUsername('')
    setPassword('')
    setEmail('')
    setEmailConfirmed(false)
    setAttempted(false)
  }

  const edit = useCallback((row: Profile) => {
    setEditing(row)
    setName(row.name)
    setDateJoin(row.dateJoin ?? '')
    setUsername(row.username)
    setPassword('')
    setEmail('')
    setEmailConfirmed(false)
    setAttempted(false)
    setOpen(true)
  }, [])

  const openCreate = () => {
    setEditing(null)
    clearForm()
    if (blockedCreateUsername) setUsername(blockedCreateUsername)
    setOpen(true)
  }

  const findByUsername = useCallback(async (rawUsername: string) => {
    const response = await fetch('/api/freelancers', { cache: 'no-store' })
    if (!response.ok) throw new Error('Failed to read Creator status')
    const data = await response.json() as { freelancers: Profile[] }
    setRows(data.freelancers)
    return data.freelancers.find((profile) => profile.username.toLowerCase() === rawUsername.toLowerCase())
  }, [])

  const refreshCreateStatus = async (rawUsername: string) => {
    const normalized = rawUsername.trim().toLowerCase()
    setBlockedCreateUsername(normalized)
    setCreateBlockReason('Pembuatan akun sedang diverifikasi. Jangan kirim ulang sebelum status dibaca kembali.')
    setCreateReadbackPending(true)
    try {
      const existing = await findByUsername(normalized)
      if (existing) {
        setCreateBlockReason(`Akun tercatat dengan status ${existing.auth?.state ?? 'belum diketahui'}. Jangan buat ulang.`)
      } else {
        setCreateBlockReason('Belum ada akun tercatat. Operasi sebelumnya masih dapat selesai; jangan ulangi pembuatan akun.')
      }
    } catch {
      setCreateBlockReason('Status pembuatan belum dapat dibaca kembali. Jangan coba ulang.')
    } finally {
      setCreateReadbackPending(false)
    }
  }

  const resetOpen = (next: boolean) => {
    if (saving) return
    setOpen(next)
    if (!next) setPassword('')
    else if (!editing && blockedCreateUsername) {
      setUsername(blockedCreateUsername)
      void refreshCreateStatus(blockedCreateUsername)
    }
  }

  const save = async () => {
    if (saving) return
    setAttempted(true)
    if (!accountManagement || accountManagement.provider === 'unavailable') {
      toast.error('Status pengelolaan akun belum tersedia. Muat ulang daftar sebelum menyimpan.')
      return
    }
    const supabaseCreate = !editing && accountManagement.provider === 'supabase'
    const legacy = accountManagement.provider === 'legacy'
    const legacyCredentials = legacy && (!editing || !editing.auth || editing.auth.state === 'none')
    if (supabaseCreate && !accountManagement.canManage) return
    const usernameInvalid = (supabaseCreate ? !username.trim() : false) || (!editing && legacy ? !username.trim() : false) || (username.trim() !== '' && !/^[a-z0-9._-]{3,20}$/.test(username.trim()))
    const passwordInvalid = supabaseCreate ? !isValidAccountPassword(password) : legacyCredentials && (!editing ? password.length < 8 || password.length > 256 : !!password && (password.length < 8 || password.length > 256))
    const emailInvalid = supabaseCreate && !isValidAccountEmail(email)
    const blocked = !editing && blockedCreateUsername !== '' && blockedCreateUsername === username.trim().toLowerCase()
    if (!name.trim() || !dateJoin || usernameInvalid || passwordInvalid || emailInvalid || (supabaseCreate && !emailConfirmed) || blocked) return

    setSaving(true)
    let createRequestDispatched = false
    try {
      const duplicate = !editing && !!(await findByUsername(username.trim()))
      if (duplicate) {
        toast.error('ID Login sudah dipakai')
        return
      }

      const profileOnly = !!editing && (accountManagement.provider === 'supabase' || !legacyCredentials)
      const payload = editing
        ? {
            name,
            dateJoin,
            ...(profileOnly ? {} : { username, ...(password ? { password } : {}) }),
            expectedRevision: editing.revision,
          }
        : {
            name,
            dateJoin,
            username,
            ...(supabaseCreate ? { email, emailOwnershipConfirmed: emailConfirmed, password } : { password }),
          }
      if (supabaseCreate) createRequestDispatched = true
      const response = await fetch(editing ? `/api/freelancers/${editing.id}` : '/api/freelancers', {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await response.json().catch(() => null) as { state?: string; id?: string; operationId?: string; identityId?: string; error?: string } | null
      if (!response.ok) {
        if (!editing && supabaseCreate && response.status >= 500) {
          await refreshCreateStatus(username)
          await load()
          toast.warning('Hasil pembuatan belum pasti. Status sudah diminta; jangan kirim ulang.')
          return
        }
        toast.error(data?.error ?? 'Gagal menyimpan profil')
        return
      }
      if (!editing && supabaseCreate && (data?.state === 'uncertain' || data?.state === 'pending')) {
        await refreshCreateStatus(username)
        toast.warning(`Pembuatan login belum pasti. Jangan ulangi. Ref: ${data.operationId ?? data.identityId ?? data.id ?? 'tersimpan'}`)
        await load()
        return
      }
      setOpen(false)
      await load()
      void refreshCreatorRegistry()
      toast.success(editing ? 'Profil tersimpan' : 'Creator ditambahkan')
    } catch (error) {
      if (!editing && supabaseCreate && createRequestDispatched) {
        await refreshCreateStatus(username)
        await load()
        toast.warning('Hasil pembuatan belum pasti. Status sudah diminta; jangan kirim ulang.')
      } else {
        toast.error(error instanceof Error ? error.message : 'Gagal menyimpan')
      }
    } finally {
      setPassword('')
      setSaving(false)
    }
  }

  const columns = useMemo<ColumnDef<DataGridFeatures, Profile>[]>(() => [
    { id: 'code', accessorKey: 'freelancerCode', header: 'Kode Creator', cell: ({ row }) => <span className="font-mono whitespace-nowrap">{row.original.freelancerCode}</span> },
    { id: 'name', accessorKey: 'name', header: 'Nama' },
    { id: 'username', accessorKey: 'username', header: 'ID Login' },
    { id: 'status', header: 'Status', cell: ({ row }) => <Badge variant={row.original.archivedAt ? 'invert' : 'success-light'}>{row.original.archivedAt ? 'Arsip' : row.original.employmentStatus !== 'freelance' ? 'Status kerja bukan Freelance' : 'Aktif'}</Badge> },
    { id: 'auth', header: 'Login', cell: ({ row }) => accountManagement?.provider === 'supabase' ? <AccountAuthStatus auth={row.original.auth} /> : null },
    { id: 'actions', header: 'Aksi', cell: ({ row }) => <div className="flex gap-2">
      <Button variant="ghost" size="sm" onClick={() => edit(row.original)}>Edit</Button>
      {accountManagement?.provider === 'supabase' && <AccountPasswordResetDialog
        endpoint={`/api/freelancers/${row.original.id}/password`}
        name={row.original.name}
        auth={row.original.auth}
        canManage={accountManagement.canManage}
        onChanged={async () => { await load() }}
        onReadStatus={async () => (await findByUsername(row.original.username))?.auth}
      />}
      <Button variant="ghost" size="sm" onClick={() => setArchive(row.original)}>{row.original.archivedAt ? 'Aktifkan' : 'Arsipkan'}</Button>
    </div> },
  ], [accountManagement, edit, findByUsername, load])
  const table = useTable({ features: dataGridFeatures, data: rows, columns, manualPagination: true, getRowId: (row: Profile) => row.id })
  const legacyFields = accountManagement?.provider === 'legacy'
  const supabaseFields = accountManagement?.provider === 'supabase' && !editing
  const blockedCreate = !editing && blockedCreateUsername !== '' && blockedCreateUsername === username.trim().toLowerCase()

  return <div className="flex flex-col gap-4">
    <div className="flex items-center gap-3"><Button className="ml-auto" onClick={openCreate}>+ New Creator</Button></div>
    {error && <FieldError>Gagal memuat Creator.</FieldError>}
    <DataGrid table={table} recordCount={rows.length}><Card className="p-0"><DataGridContainer><DataGridTable /></DataGridContainer></Card></DataGrid>
    <Dialog open={open} onOpenChange={resetOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editing ? 'Edit Creator' : 'New Creator'}</DialogTitle>
          {editing && accountManagement?.provider === 'supabase' && <DialogDescription>Perubahan profil tidak mengubah username maupun password login.</DialogDescription>}
        </DialogHeader>
        <FieldGroup>
          <Field data-invalid={attempted && !name.trim()}><FieldLabel htmlFor="freelancer-name">Nama</FieldLabel><Input id="freelancer-name" value={name} onChange={(event) => setName(event.target.value)} aria-invalid={attempted && !name.trim()} />{attempted && !name.trim() && <FieldError>Nama wajib diisi.</FieldError>}</Field>
          <Field data-invalid={attempted && !dateJoin}><FieldLabel htmlFor="freelancer-date-join">Tanggal Bergabung</FieldLabel><Input id="freelancer-date-join" type="date" value={dateJoin} onChange={(event) => setDateJoin(event.target.value)} aria-invalid={attempted && !dateJoin} />{attempted && !dateJoin && <FieldError>Tanggal bergabung wajib diisi.</FieldError>}</Field>
          {legacyFields && (!editing || !editing.auth || editing.auth.state === 'none') && <>
            <Field data-invalid={attempted && (!username.trim() || !/^[a-z0-9._-]{3,20}$/.test(username.trim()))}>
              <FieldLabel htmlFor="freelancer-profile-username">ID Login</FieldLabel>
              <Input id="freelancer-profile-username" value={username} autoComplete="off" onChange={(event) => setUsername(event.target.value)} aria-invalid={attempted && (!username.trim() || !/^[a-z0-9._-]{3,20}$/.test(username.trim()))} />
              {attempted && (!username.trim() || !/^[a-z0-9._-]{3,20}$/.test(username.trim())) && <FieldError>ID Login 3-20 karakter dengan huruf kecil, angka, titik, garis bawah, atau strip.</FieldError>}
            </Field>
            <Field data-invalid={attempted && ((!editing && password.length < 8) || (!!password && password.length < 8))}>
              <FieldLabel htmlFor="freelancer-profile-password">{editing ? 'Password baru (opsional)' : 'Password'}</FieldLabel>
              <Input id="freelancer-profile-password" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} aria-invalid={attempted && ((!editing && password.length < 8) || (!!password && password.length < 8))} />
              {attempted && ((!editing && password.length < 8) || (!!password && password.length < 8)) && <FieldError>Password minimal 8 karakter.</FieldError>}
            </Field>
          </>}
          {supabaseFields && <>
            <Field data-invalid={attempted && (!username.trim() || !/^[a-z0-9._-]{3,20}$/.test(username.trim()))}>
              <FieldLabel htmlFor="freelancer-profile-username">ID Login</FieldLabel>
              <Input id="freelancer-profile-username" value={username} autoComplete="off" onChange={(event) => setUsername(event.target.value)} aria-invalid={attempted && (!username.trim() || !/^[a-z0-9._-]{3,20}$/.test(username.trim()))} />
              {attempted && (!username.trim() || !/^[a-z0-9._-]{3,20}$/.test(username.trim())) && <FieldError>ID Login 3-20 karakter dengan huruf kecil, angka, titik, garis bawah, atau strip.</FieldError>}
            </Field>
            <SupabaseCredentialFields idPrefix="freelancer-create" email={email} onEmailChange={setEmail} confirmed={emailConfirmed} onConfirmedChange={setEmailConfirmed} password={password} onPasswordChange={setPassword} attempted={attempted} />
            {attempted && !emailConfirmed && <FieldError>Konfirmasi kepemilikan email diperlukan.</FieldError>}
            {blockedCreate && <p role="alert" className="text-sm text-warning-foreground">{createBlockReason || 'Status create belum dapat diverifikasi. Jangan coba ulang.'}</p>}
            {blockedCreate && createReadbackPending && <p className="text-xs text-muted-foreground">Membaca ulang status akun…</p>}
            {!accountManagement?.canManage && <p className="text-sm text-muted-foreground">Hanya owner perusahaan yang juga admin aplikasi dapat membuat login Creator.</p>}
          </>}
          {editing && (accountManagement?.provider === 'supabase' || (editing.auth && editing.auth.state !== 'none')) && <Field>
            <FieldLabel>ID Login</FieldLabel>
            <Input value={editing.username} readOnly aria-readonly="true" />
            <FieldDescription>{editing.auth?.state === 'provisioned' ? 'Username login dikelola bersama Auth dan tidak dapat diubah dari profil.' : `Status login ${editing.auth?.state ?? 'belum diketahui'}. Kredensial lokal tidak dipindah melalui profil.`}</FieldDescription>
          </Field>}
        </FieldGroup>
        <DialogFooter>
          <Button variant="outline" disabled={saving} onClick={() => resetOpen(false)}>Batal</Button>
          <Button disabled={saving} onClick={() => void save()}>{saving ? 'Menyimpan...' : 'Simpan'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <AlertDialog open={archive !== null} onOpenChange={(next) => { if (!next && !saving) setArchive(null) }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{archive?.archivedAt ? 'Aktifkan' : 'Arsipkan'} Creator?</AlertDialogTitle><AlertDialogDescription>Arsip memutus akses portal dan sesi lama tanpa menghapus kiriman/riwayat.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={saving}>Batal</AlertDialogCancel><Button disabled={saving} onClick={async () => { if (!archive) return; setSaving(true); try { const response = await fetch(`/api/freelancers/${archive.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ archived: !archive.archivedAt, expectedRevision: archive.revision }) }); if (!response.ok) throw new Error('failed'); setArchive(null); await load(); void refreshCreatorRegistry() } catch { toast.error('Gagal mengubah profil') } finally { setSaving(false) } }}>Konfirmasi</Button></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </div>
}
