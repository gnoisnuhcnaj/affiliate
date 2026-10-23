'use client'
import { isValidAccountPassword } from '@/lib/auth/password-policy'

import { useEffect, useState } from 'react'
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
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Checkbox } from '@/components/ui/checkbox'
import { PAGE_GROUPS } from '@/lib/pages'
import { AdminPasswordField } from './admin-password-field'
import type { AccountManagement, ManagedAccountAuth } from '@/components/account-management-types'

const TYPE_LABELS = { human: 'Human', agent: 'Agent' } as const
const ROLE_LABELS = { admin: 'Admin', editor: 'Editor', viewer: 'Viewer' } as const

export interface TeamMemberData {
  id: string
  name: string
  firstName?: string | null
  lastName?: string | null
  email?: string | null
  emailVerified?: boolean
  type: string
  status: string
  notes: string | null
  username?: string | null
  role?: 'admin' | 'editor' | 'viewer'
  /** Governed pages (lib/pages.ts). Null/undefined = all pages. */
  allowedPages?: string[] | null
  /** May edit product affiliate links. Defaults to false server-side. */
  canManageAffiliateLinks?: boolean
  auth?: ManagedAccountAuth
}

function fullName(firstName: string, lastName: string): string {
  return `${firstName.trim()} ${lastName.trim()}`.trim()
}

/** Operational profiles remain separate from invitation-based human login creation. */
export function TeamMemberDialog({
  member,
  open,
  onOpenChange,
  onChanged,
  accountManagement,
}: {
  member: TeamMemberData | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onChanged?: () => void | Promise<void>
  accountManagement: AccountManagement | null
}) {
  const [saving, setSaving] = useState(false)
  const [passwordSaving, setPasswordSaving] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [name, setName] = useState('')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [type, setType] = useState<string | null>(null)
  const [notes, setNotes] = useState('')
  const [role, setRole] = useState<string | null>(null)
  const [password, setPassword] = useState('')
  const [allPages, setAllPages] = useState(true)
  const [pages, setPages] = useState<string[]>([])
  const [confirmArchive, setConfirmArchive] = useState(false)
  const [archiving, setArchiving] = useState(false)

  useEffect(() => {
    if (!open) {
      setPassword('')
      return
    }
    setName(member?.name ?? '')
    setFirstName(member?.firstName ?? member?.name ?? '')
    setLastName(member?.lastName ?? '')
    setType(member?.type ?? null)
    setNotes(member?.notes ?? '')
    setRole(member?.role ?? 'viewer')
    setPassword('')
    setAllPages(!member?.allowedPages)
    setPages(member?.allowedPages ?? [])
    setAttempted(false)
    setConfirmArchive(false)
    setArchiving(false)
  }, [open, member])

  const isAgent = type === 'agent'
  const legacyMemberEdit = !isAgent && accountManagement?.provider === 'legacy' && Boolean(member) && (!member?.auth || member.auth.state === 'none')
  const invalidType = type === null
  const invalidName = !member && !name.trim()
  const invalidStructuredName = Boolean(member && !isAgent && (!firstName.trim() || !lastName.trim()))
  const invalidCombinedName = Boolean(member && !isAgent && `${firstName.trim()} ${lastName.trim()}`.trim().length > 100)
  const invalidAgentName = Boolean(member && isAgent && !name.trim())
  const invalidPassword = legacyMemberEdit && password !== '' && !isValidAccountPassword(password)
  const noPages = !isAgent && !allPages && pages.length === 0

  const submit = async () => {
    if (saving || archiving) return
    setAttempted(true)
    if (invalidType || invalidName || invalidStructuredName || invalidCombinedName || invalidAgentName || invalidPassword || noPages) return
    setSaving(true)
    try {
      const profile = member
        ? member.type === 'agent'
          ? { name: name.trim() }
          : { name: fullName(firstName, lastName), firstName: firstName.trim(), lastName: lastName.trim() }
        : { name: name.trim() }
      const legacy = legacyMemberEdit && password ? { password } : {}
      const payload = {
        ...profile,
        ...legacy,
        ...(!isAgent ? { role: role ?? 'viewer', allowedPages: allPages ? null : pages } : {}),
        ...(!member ? { type, notes: notes.trim() } : { type, notes: notes.trim() }),
      }
      const response = await fetch(member ? `/api/team/${member.id}` : '/api/team', {
        method: member ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!response.ok) {
        toast.error(member ? 'Anggota tim belum dapat disimpan.' : 'Profil operasional belum dapat dibuat.')
        return
      }
      toast.success(member ? 'Anggota tim diperbarui' : 'Profil operasional ditambahkan')
      setPassword('')
      onOpenChange(false)
      await onChanged?.()
    } catch {
      toast.error(member ? 'Anggota tim belum dapat disimpan.' : 'Profil operasional belum dapat dibuat.')
    } finally {
      setPassword('')
      setSaving(false)
    }
  }

  const archive = async () => {
    if (!member || archiving) return
    setArchiving(true)
    try {
      const response = await fetch(`/api/team/${member.id}`, { method: 'DELETE' })
      if (!response.ok) {
        toast.error('Anggota tim belum dapat diarsipkan.')
        return
      }
      toast.success('Anggota diarsipkan — data yang memakainya tetap menampilkan namanya')
      setConfirmArchive(false)
      onOpenChange(false)
      await onChanged?.()
    } catch {
      toast.error('Anggota tim belum dapat diarsipkan.')
    } finally {
      setArchiving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!saving && !passwordSaving && !archiving) { onOpenChange(next); if (!next) setPassword('') } }}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{member ? 'Edit Anggota Team' : 'Tambah Profil Operasional'}</DialogTitle>
        </DialogHeader>
        <FieldGroup>
          {!member && <>
            <Field data-invalid={attempted && !name.trim()}>
              <FieldLabel htmlFor="team-name">Nama</FieldLabel>
              <Input id="team-name" required value={name} onChange={(event) => setName(event.target.value)} aria-invalid={attempted && !name.trim()} />
              {attempted && !name.trim() && <FieldError>Nama wajib diisi.</FieldError>}
            </Field>
            <Field data-invalid={attempted && invalidType}>
              <FieldLabel>Tipe</FieldLabel>
              <Select value={type ?? undefined} onValueChange={setType}>
                <SelectTrigger className="w-full" aria-invalid={attempted && invalidType}><SelectValue placeholder="Pilih tipe anggota" /></SelectTrigger>
                <SelectContent>{(Object.keys(TYPE_LABELS) as Array<keyof typeof TYPE_LABELS>).map((item) => <SelectItem key={item} value={item}>{TYPE_LABELS[item]}</SelectItem>)}</SelectContent>
              </Select>
              {attempted && invalidType && <FieldError>Pilih tipe terlebih dahulu.</FieldError>}
            </Field>
          </>}
          {member && <>
            {member.type === 'agent' ? <Field><FieldLabel htmlFor="team-agent-name">Nama</FieldLabel><Input id="team-agent-name" value={name} onChange={(event) => setName(event.target.value)} /></Field> : <>
              <Field data-invalid={attempted && (!firstName.trim() || invalidCombinedName)}><FieldLabel htmlFor="team-first-name">Nama depan</FieldLabel><Input id="team-first-name" maxLength={100} value={firstName} onChange={(event) => setFirstName(event.target.value)} aria-invalid={attempted && (!firstName.trim() || invalidCombinedName)} />{attempted && !firstName.trim() && <FieldError>Nama depan wajib diisi.</FieldError>}</Field>
              <Field data-invalid={attempted && (!lastName.trim() || invalidCombinedName)}><FieldLabel htmlFor="team-last-name">Nama belakang</FieldLabel><Input id="team-last-name" maxLength={100} value={lastName} onChange={(event) => setLastName(event.target.value)} aria-invalid={attempted && (!lastName.trim() || invalidCombinedName)} />{attempted && !lastName.trim() && <FieldError>Nama belakang wajib diisi.</FieldError>}{attempted && !invalidStructuredName && invalidCombinedName && <FieldError>Gabungan nama maksimal 100 karakter.</FieldError>}</Field>
            </>}
            {member.email && <Field><FieldLabel>Email {member.emailVerified ? '(terverifikasi)' : '(belum terverifikasi)'}</FieldLabel><Input value={member.email} readOnly aria-readonly="true" /></Field>}
            {member.username && !legacyMemberEdit && <Field><FieldLabel>Username</FieldLabel><Input value={member.username} readOnly aria-readonly="true" /><FieldDescription>Username login tidak dapat diubah dari profil.</FieldDescription></Field>}
          </>}
          {accountManagement?.provider === 'legacy' && !member && !isAgent && <p className="text-sm text-muted-foreground">Undangan login belum tersedia pada mode legacy. Buat profil operasional tanpa login, atau pertahankan login legacy yang sudah ada.</p>}
          {legacyMemberEdit && <>
            {member?.username && <Field><FieldLabel>Username</FieldLabel><Input value={member.username} readOnly aria-readonly="true" /><FieldDescription>Login legacy yang sudah ada dipertahankan.</FieldDescription></Field>}
            {member?.username && <Field data-invalid={attempted && invalidPassword}>
              <FieldLabel htmlFor="team-password">Password baru (opsional)</FieldLabel>
              <Input id="team-password" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} aria-invalid={attempted && invalidPassword} />
              {attempted && invalidPassword && <FieldError>Password minimal 6 karakter.</FieldError>}
            </Field>}
          </>}
          {member && <Field>
            <FieldLabel>Tipe</FieldLabel>
            <Select value={type ?? undefined} onValueChange={setType}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{(Object.keys(TYPE_LABELS) as Array<keyof typeof TYPE_LABELS>).map((item) => <SelectItem key={item} value={item}>{TYPE_LABELS[item]}</SelectItem>)}</SelectContent>
            </Select>
          </Field>}
          {!isAgent && <>
            <Field>
              <FieldLabel>Peran</FieldLabel>
              <Select value={role ?? undefined} onValueChange={setRole}>
                <SelectTrigger className="w-full"><SelectValue placeholder="Pilih peran" /></SelectTrigger>
                <SelectContent>{(Object.keys(ROLE_LABELS) as Array<keyof typeof ROLE_LABELS>).map((item) => <SelectItem key={item} value={item}>{ROLE_LABELS[item]}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field data-invalid={attempted && noPages}>
              <FieldLabel>Akses Halaman</FieldLabel>
              <label className="flex items-center gap-2 text-sm font-normal"><Checkbox checked={allPages} onCheckedChange={(value) => setAllPages(value === true)} />Akses semua halaman</label>
              <p className="text-xs text-muted-foreground">Matikan untuk memilih halaman yang boleh dibuka anggota ini. Overview &amp; Documentation selalu terbuka.</p>
              {!allPages && <div className="grid gap-3 rounded-md border p-3">
                {PAGE_GROUPS.map((group) => <div key={group.label} className="grid gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground">{group.label}</span>
                  {group.pages.map((page) => <label key={page.key} className="flex items-center gap-2 text-sm font-normal"><Checkbox checked={pages.includes(page.key)} onCheckedChange={(value) => setPages((previous) => value === true ? [...previous, page.key] : previous.filter((key) => key !== page.key))} />{page.label}</label>)}
                </div>)}
              </div>}
              {attempted && noPages && <FieldError>Pilih minimal satu halaman.</FieldError>}
            </Field>
          </>}
          {!member && <Field><FieldLabel htmlFor="team-notes">Catatan (opsional)</FieldLabel><Input id="team-notes" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Mis. handle yang dipegang" /></Field>}
          {open && member && accountManagement?.provider === 'supabase' && accountManagement.canManage && member.auth?.canReset === true && <AdminPasswordField key={member.id} endpoint={`/api/team/${member.id}/password`} onChanged={async () => { await onChanged?.() }} onSavingChange={setPasswordSaving} disabled={saving || archiving} />}
        </FieldGroup>
        <DialogFooter className="sm:justify-between">
          {member ? <Button variant="destructive" onClick={() => setConfirmArchive(true)} disabled={saving || passwordSaving || archiving} className="sm:mr-auto">Arsip</Button> : <span className="hidden sm:block" />}
          <Button onClick={() => void submit()} disabled={saving || passwordSaving || archiving}>{saving ? 'Menyimpan…' : 'Simpan'}</Button>
        </DialogFooter>
        <AlertDialog open={confirmArchive} onOpenChange={(next) => !next && setConfirmArchive(false)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Arsipkan Anggota Team?</AlertDialogTitle>
              <AlertDialogDescription>{member?.name} diarsipkan (bukan dihapus) — datanya tetap terhubung: produk, konten, dan akun yang memakainya sebagai PIC tetap menampilkan namanya sampai PIC-nya diganti. Login anggota ini juga langsung mati. Bisa dikembalikan kapan saja lewat tombol Aktifkan.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={archiving}>Batal</AlertDialogCancel>
              <AlertDialogAction onClick={() => void archive()} disabled={archiving}>{archiving ? 'Mengarsipkan…' : 'Arsipkan'}</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  )
}
