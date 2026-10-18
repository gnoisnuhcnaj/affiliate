'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { type ColumnDef, useTable } from '@tanstack/react-table'
import { DataGrid, DataGridContainer, dataGridFeatures, type DataGridFeatures } from '@/components/reui/data-grid/data-grid'
import { DataGridTable } from '@/components/reui/data-grid/data-grid-table'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/reui/badge'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldGroup, FieldLabel, FieldError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { businessDateToday } from '@/lib/day-window'
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel } from '@/components/ui/alert-dialog'
import { refreshCreatorRegistry } from '@/hooks/use-creator-registry'
import { AuthMigrationDialog } from './auth-migration-dialog'
interface Profile { id: string; freelancerCode: string; creatorId: string; dateJoin: string | null; name: string; username: string; archivedAt: string | null; revision: number; employmentStatus: string }
export function FreelancerManagementPanel() {
  const [rows, setRows] = useState<Profile[]>([]), [error, setError] = useState(false)
  const [open, setOpen] = useState(false), [editing, setEditing] = useState<Profile | null>(null), [archive, setArchive] = useState<Profile | null>(null)
  const [name, setName] = useState(''), [dateJoin, setDateJoin] = useState(''), [username, setUsername] = useState(''), [password, setPassword] = useState('')
  const [attempted, setAttempted] = useState(false), [saving, setSaving] = useState(false)
  const load = useCallback(async () => { try { const response = await fetch('/api/freelancers'); if (!response.ok) throw new Error('failed'); const data: { freelancers: Profile[] } = await response.json(); setRows(data.freelancers); setError(false) } catch { setError(true) } }, [])
  useEffect(() => { void load() }, [load])
  useEffect(() => { const refresh = () => void load(); window.addEventListener('team-creator-linked', refresh); return () => window.removeEventListener('team-creator-linked', refresh) }, [load])
  const edit = useCallback((row: Profile) => { setEditing(row); setName(row.name); setDateJoin(row.dateJoin ?? ''); setUsername(row.username); setPassword(''); setAttempted(false); setOpen(true) }, [])
  const columns = useMemo<ColumnDef<DataGridFeatures, Profile>[]>(() => [
    { id: 'code', accessorKey: 'freelancerCode', header: 'Kode Creator', cell: ({ row }) => <span className="font-mono whitespace-nowrap">{row.original.freelancerCode}</span> },
    { id: 'name', accessorKey: 'name', header: 'Nama' },
    { id: 'username', accessorKey: 'username', header: 'ID Login' },
    { id: 'status', header: 'Status', cell: ({ row }) => <Badge variant={row.original.archivedAt ? 'invert' : 'success-light'}>{row.original.archivedAt ? 'Arsip' : row.original.employmentStatus !== 'freelance' ? 'Status kerja bukan Freelance' : 'Aktif'}</Badge> },
    { id: 'actions', header: 'Aksi', cell: ({ row }) => <div className="flex gap-2"><Button variant="ghost" size="sm" onClick={() => edit(row.original)}>Edit / Reset password</Button><Button variant="ghost" size="sm" onClick={() => setArchive(row.original)}>{row.original.archivedAt ? 'Aktifkan' : 'Arsipkan'}</Button>{!row.original.archivedAt && <AuthMigrationDialog realm="creator" principalId={row.original.id} name={row.original.name} />}</div> },
  ], [edit])
  const table = useTable({ features: dataGridFeatures, data: rows, columns, manualPagination: true, getRowId: (row: Profile) => row.id })
  return <div className="flex flex-col gap-4"><div className="flex items-center gap-3"><Button className="ml-auto" onClick={() => { setEditing(null); setName(''); setDateJoin(businessDateToday()); setUsername(''); setPassword(''); setAttempted(false); setOpen(true) }}>+ New Creator</Button></div>{error && <FieldError>Gagal memuat Creator.</FieldError>}<DataGrid table={table} recordCount={rows.length}><Card className="p-0"><DataGridContainer><DataGridTable /></DataGridContainer></Card></DataGrid>
    <Dialog open={open} onOpenChange={(next) => { if (!saving) { setOpen(next); if (!next) setPassword('') } }}><DialogContent><DialogHeader><DialogTitle>{editing ? 'Edit Creator' : 'New Creator'}</DialogTitle></DialogHeader><FieldGroup>
      <Field data-invalid={attempted && !name.trim()}><FieldLabel htmlFor="freelancer-name">Nama</FieldLabel><Input id="freelancer-name" value={name} onChange={(event) => setName(event.target.value)} aria-invalid={attempted && !name.trim()} />{attempted && !name.trim() && <FieldError>Nama wajib diisi.</FieldError>}</Field>
      <Field data-invalid={attempted && !username.trim()}><FieldLabel htmlFor="freelancer-profile-username">ID Login</FieldLabel><Input id="freelancer-profile-username" value={username} autoComplete="off" onChange={(event) => setUsername(event.target.value)} aria-invalid={attempted && !username.trim()} /></Field><Field data-invalid={attempted && ((!editing && password.length < 8) || (!!password && password.length < 8))}><FieldLabel htmlFor="freelancer-profile-password">{editing ? 'Password baru (kosongkan jika tidak diganti)' : 'Password'}</FieldLabel><Input id="freelancer-profile-password" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} aria-invalid={attempted && ((!editing && password.length < 8) || (!!password && password.length < 8))} />{attempted && ((!editing && password.length < 8) || (!!password && password.length < 8)) && <FieldError>Password minimal 8 karakter.</FieldError>}</Field>
      <Field data-invalid={attempted && !dateJoin}><FieldLabel htmlFor="freelancer-date-join">Tanggal Bergabung</FieldLabel><Input id="freelancer-date-join" type="date" value={dateJoin} onChange={(event) => setDateJoin(event.target.value)} aria-invalid={attempted && !dateJoin} />{attempted && !dateJoin && <FieldError>Tanggal bergabung wajib diisi.</FieldError>}</Field>
      <div className="flex justify-end gap-2"><Button variant="outline" disabled={saving} onClick={() => { setOpen(false); setPassword('') }}>Batal</Button><Button disabled={saving} onClick={async () => { setAttempted(true); if (!name.trim() || !dateJoin || !username.trim() || (!editing && password.length < 8) || (!!password && password.length < 8)) return; setSaving(true); try { const response = await fetch(editing ? `/api/freelancers/${editing.id}` : '/api/freelancers', { method: editing ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, dateJoin, username, ...(password ? { password } : {}), ...(editing ? { expectedRevision: editing.revision } : {}) }) }); if (!response.ok) { const data: { error?: string } = await response.json(); throw new Error(data.error) } setOpen(false); setPassword(''); await load(); void refreshCreatorRegistry(); toast.success('Profil tersimpan; sesi lama dicabut jika diubah') } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan') } finally { setSaving(false) } }}>Simpan</Button></div>
    </FieldGroup></DialogContent></Dialog>
    <AlertDialog open={archive !== null} onOpenChange={(next) => { if (!next && !saving) setArchive(null) }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{archive?.archivedAt ? 'Aktifkan' : 'Arsipkan'} Creator?</AlertDialogTitle><AlertDialogDescription>Arsip memutus akses portal dan sesi lama tanpa menghapus kiriman/riwayat.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={saving}>Batal</AlertDialogCancel><Button disabled={saving} onClick={async () => { if (!archive) return; setSaving(true); try { const response = await fetch(`/api/freelancers/${archive.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ archived: !archive.archivedAt, expectedRevision: archive.revision }) }); if (!response.ok) throw new Error('failed'); setArchive(null); await load(); void refreshCreatorRegistry() } catch { toast.error('Gagal mengubah profil') } finally { setSaving(false) } }}>Konfirmasi</Button></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </div>
}
