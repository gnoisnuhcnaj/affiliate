'use client'

import { useEffect, useState } from 'react'
import { useTouchedField } from '@/hooks/use-touched-field'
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
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Checkbox } from '@/components/ui/checkbox'
import { PAGE_GROUPS } from '@/lib/pages'
import { SupabaseCredentialFields } from '@/components/account-credential-fields'
import { isValidAccountEmail, isValidAccountPassword, type AccountManagement, type AuthAccountState, type ManagedAccountAuth } from '@/components/account-management-types'

const TYPE_LABELS = { human: 'Human', agent: 'Agent' } as const
const ROLE_LABELS = { admin: 'Admin', editor: 'Editor', viewer: 'Viewer' } as const

export interface TeamMemberData {
  id: string
  name: string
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

/**
 * Controlled create/edit dialog for one Anggota Team. Auth credentials are
 * isolated from profile saves outside legacy mode; Supabase enrollment/reset
 * use their dedicated routes.
 */
export function TeamMemberDialog({
  member,
  open,
  onOpenChange,
  onChanged,
  onReadAccount,
  onReadMember,
  accountManagement,
}: {
  member: TeamMemberData | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onChanged?: () => void | Promise<void>
  onReadAccount?: (username: string) => Promise<TeamMemberData | undefined>
  onReadMember?: (id: string) => Promise<TeamMemberData | undefined>
  accountManagement: AccountManagement | null
}) {
  const [saving, setSaving] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [name, setName] = useState('')
  const [type, setType] = useState<string | null>(null)
  const [notes, setNotes] = useState('')
  const [username, setUsername] = useState('')
  const [role, setRole] = useState<string | null>(null)
  const [password, setPassword] = useState('')
  const [email, setEmail] = useState('')
  const [emailConfirmed, setEmailConfirmed] = useState(false)
  const [createLogin, setCreateLogin] = useState(false)
  const [enableLogin, setEnableLogin] = useState(false)
  const [enableUsername, setEnableUsername] = useState('')
  const [enableEmail, setEnableEmail] = useState('')
  const [enablePassword, setEnablePassword] = useState('')
  const [enableEmailConfirmed, setEnableEmailConfirmed] = useState(false)
  const [enableAttempted, setEnableAttempted] = useState(false)
  const [enableBlockedId, setEnableBlockedId] = useState<string | null>(null)
  const [enableReadbackPending, setEnableReadbackPending] = useState(false)
  const [enableSaving, setEnableSaving] = useState(false)
  const [blockedCreateUsername, setBlockedCreateUsername] = useState('')
  const [createBlockReason, setCreateBlockReason] = useState('')
  const [createReadbackPending, setCreateReadbackPending] = useState(false)
  const [allPages, setAllPages] = useState(true)
  const [pages, setPages] = useState<string[]>([])
  const [confirmArchive, setConfirmArchive] = useState(false)
  const [archiving, setArchiving] = useState(false)

  const nameField = useTouchedField(setName)
  const typeField = useTouchedField(() => {})
  const usernameField = useTouchedField(setUsername)
  const pagesField = useTouchedField(() => {})
  const passwordField = useTouchedField(setPassword)

  useEffect(() => {
    if (!open) {
      setPassword('')
      setEnablePassword('')
      return
    }
    if (member && enableBlockedId === member.id && onReadMember) {
      setEnableReadbackPending(true)
      void onReadMember(member.id).then((fresh) => {
        if (fresh?.username || (fresh?.auth && fresh.auth.state !== 'none')) {
          setEnableBlockedId(null)
          onOpenChange(false)
        }
      }).catch(() => {}).finally(() => setEnableReadbackPending(false))
    }
    setName(member?.name ?? '')
    setType(member?.type ?? (blockedCreateUsername ? 'human' : null))
    setNotes(member?.notes ?? '')
    setUsername(member?.username ?? (!member && blockedCreateUsername ? blockedCreateUsername : ''))
    setRole(member?.role ?? 'viewer')
    setPassword('')
    setEmail('')
    setEmailConfirmed(false)
    setCreateLogin(!member && Boolean(blockedCreateUsername))
    setEnableLogin(false)
    setEnableUsername('')
    setEnableEmail('')
    setEnablePassword('')
    setEnableEmailConfirmed(false)
    setEnableAttempted(false)
    setAllPages(!member?.allowedPages)
    setPages(member?.allowedPages ?? [])
    setAttempted(false)
    setConfirmArchive(false)
    setArchiving(false)
    nameField.reset()
    typeField.reset()
    usernameField.reset()
    pagesField.reset()
    passwordField.reset()
    if (!member && blockedCreateUsername && onReadAccount) {
      setCreateReadbackPending(true)
      void onReadAccount(blockedCreateUsername).then((existing) => {
        setCreateBlockReason(existing
          ? `Akun dengan username ini sudah tercatat (${existing.auth?.state ?? 'status belum diketahui'}). Jangan buat ulang.`
          : 'Belum ada akun terdaftar. Operasi sebelumnya masih dapat diselesaikan; jangan ulangi pembuatan akun.')
      }).catch(() => setCreateBlockReason('Status akun belum dapat dibaca kembali. Jangan ulangi pembuatan akun.')).finally(() => setCreateReadbackPending(false))
    }
    // Field controllers are stable and the blocked username must survive closing/reopening this dialog.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, member])

  const nameFilled = name.trim().length > 0
  const typeFilled = type !== null
  const isAgent = type === 'agent'
  const usernameRequired = !member && accountManagement?.provider === 'supabase' && createLogin && !isAgent
  const invalidUsername = (usernameRequired || username.trim() !== '') && !/^[a-z0-9._-]{3,20}$/.test(username.trim())
  const invalidPassword = password !== '' && password.length < 8
  const noPages = !isAgent && !allPages && pages.length === 0
  const missingName = nameField.show(!nameFilled, attempted)
  const missingType = typeField.show(!typeFilled, attempted)
  const badUsername = usernameField.show(invalidUsername, attempted)
  const missingPages = pagesField.show(noPages, attempted)
  const badPassword = passwordField.show(invalidPassword, attempted)

  const provider = accountManagement?.provider
  const legacyCredentials = provider === 'legacy' && !isAgent && (!member || !member.auth || member.auth.state === 'none')
  const canManageAuth = accountManagement?.canManage === true
  const supabaseCreate = !member && provider === 'supabase' && !isAgent && createLogin
  const emailInvalid = !isValidAccountEmail(email)
  const newPasswordInvalid = !isValidAccountPassword(password)
  const blockedCreate = Boolean(blockedCreateUsername && blockedCreateUsername === username.trim().toLowerCase())
  const supabaseEdit = !!member && (provider === 'supabase' || (provider === 'legacy' && member.auth && member.auth.state !== 'none')) && !isAgent
  const canEnableLogin = supabaseEdit && member?.auth?.state === 'none' && !member.username
  const mappedOrReserved = member?.auth && member.auth.state !== 'none'

  const refreshCreateStatus = async (rawUsername: string) => {
    const normalized = rawUsername.trim().toLowerCase()
    setBlockedCreateUsername(normalized)
    setCreateBlockReason('Pembuatan akun sedang diverifikasi. Jangan kirim ulang sebelum status dibaca kembali.')
    setCreateReadbackPending(true)
    if (!onReadAccount) {
      setCreateReadbackPending(false)
      setCreateBlockReason('Hasil pembuatan belum pasti. Segarkan daftar akun sebelum mencoba lagi.')
      return undefined
    }
    try {
      const existing = await onReadAccount(normalized)
      setCreateBlockReason(existing
        ? `Akun tercatat dengan status ${existing.auth?.state ?? 'belum diketahui'}. Jangan buat ulang.`
        : 'Belum ada akun terdaftar. Operasi sebelumnya masih dapat diselesaikan; jangan ulangi pembuatan akun.')
      return existing
    } catch {
      setCreateBlockReason('Status pembuatan belum dapat dibaca kembali. Jangan coba ulang.')
      return undefined
    } finally {
      setCreateReadbackPending(false)
    }
  }

  const handleSubmit = async () => {
    if (saving) return
    if (!nameFilled || !typeFilled || invalidUsername || (legacyCredentials && invalidPassword) || noPages || blockedCreate) {
      setAttempted(true)
      return
    }
    if (supabaseCreate && (emailInvalid || !emailConfirmed || newPasswordInvalid || !canManageAuth)) {
      setAttempted(true)
      return
    }
    if (legacyCredentials && username.trim() !== '' && !member && password !== '' && invalidPassword) {
      setAttempted(true)
      return
    }
    setSaving(true)
    try {
      const credentials = legacyCredentials
        ? {
            ...(member ? { username: username.trim() } : username.trim() ? { username: username.trim() } : {}),
            role: role ?? 'viewer',
            ...(username.trim() && (password !== '' || !member) ? { password: password || undefined } : {}),
            allowedPages: allPages ? null : pages,
          }
        : {
            ...(supabaseCreate ? {
              username: username.trim(),
              email: email.trim(),
              emailOwnershipConfirmed: emailConfirmed,
              password,
            } : {}),
            ...(!isAgent ? { role: role ?? 'viewer', allowedPages: allPages ? null : pages } : {}),
          }
      const response = await fetch(member ? `/api/team/${member.id}` : '/api/team', {
        method: member ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), type, notes: notes.trim(), ...credentials }),
      })
      const data = await response.json().catch(() => null) as { id?: string; state?: AuthAccountState; operationId?: string; identityId?: string; error?: string } | null
      setPassword('')
      if (!response.ok) {
        if (!member && supabaseCreate && response.status >= 500) {
          await refreshCreateStatus(username)
          setPassword('')
          await onChanged?.()
          toast.warning('Hasil pembuatan belum pasti. Status sudah diminta; jangan kirim ulang.')
          return
        }
        if (!member && supabaseCreate && data?.error?.toLowerCase().includes('username')) {
          toast.error(data.error)
          return
        }
        toast.error(data?.error ?? 'Gagal menyimpan anggota team')
        return
      }
      if (!member && supabaseCreate && (data?.state === 'uncertain' || data?.state === 'pending')) {
        await refreshCreateStatus(username)
        setPassword('')
        toast.warning(`Pembuatan login belum pasti. Jangan ulangi. Ref: ${data.operationId ?? data.identityId ?? data.id ?? 'tersimpan'}`)
        await onChanged?.()
        return
      }
      setPassword('')
      toast.success(member ? 'Anggota tim diperbarui' : 'Anggota tim ditambahkan')
      onOpenChange(false)
      await onChanged?.()
    } catch {
      if (!member && supabaseCreate) {
        await refreshCreateStatus(username)
        setPassword('')
        await onChanged?.()
        toast.warning('Hasil pembuatan belum pasti. Status sudah diminta; jangan kirim ulang.')
        return
      }
      toast.error('Gagal menyimpan anggota team')
    } finally {
      setPassword('')
      setSaving(false)
    }
  }

  const reconcileEnableLogin = async (id: string) => {
    setEnableReadbackPending(true)
    try {
      const fresh = await onReadMember?.(id)
      if (!fresh?.username && (!fresh?.auth || fresh.auth.state === 'none')) return false
      setEnableBlockedId(null)
      setEnableLogin(false)
      onOpenChange(false)
      return true
    } catch {
      return false
    } finally {
      setEnableReadbackPending(false)
    }
  }

  const enableStaffLogin = async () => {
    setEnableAttempted(true)
    const badUser = !/^[a-z0-9._-]{3,20}$/.test(enableUsername.trim())
    const badEmail = !isValidAccountEmail(enableEmail)
    const badPass = !isValidAccountPassword(enablePassword)
    if (!member || !canManageAuth || badUser || badEmail || !enableEmailConfirmed || badPass || enableSaving || enableBlockedId === member.id) return
    setEnableSaving(true)
    let requestDispatched = false
    try {
      requestDispatched = true
      const response = await fetch(`/api/team/${member.id}/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          username: enableUsername.trim(),
          email: enableEmail.trim(),
          emailOwnershipConfirmed: enableEmailConfirmed,
          password: enablePassword,
        }),
      })
      const data = await response.json().catch(() => null) as { state?: AuthAccountState; operationId?: string; identityId?: string; error?: string } | null
      setEnablePassword('')
      if (!response.ok) {
        if (response.status >= 500) {
          setEnableBlockedId(member.id)
          setEnableLogin(false)
          await onChanged?.()
          await reconcileEnableLogin(member.id)
          toast.warning('Hasil pembuatan login belum pasti. Status sudah dibaca kembali; jangan ulangi.')
          return
        }
        toast.error(data?.error ?? 'Gagal membuat login')
        return
      }
      if (data?.state === 'uncertain' || data?.state === 'pending') {
        setEnableBlockedId(member.id)
        setEnableLogin(false)
        await onChanged?.()
        await reconcileEnableLogin(member.id)
        toast.warning(`Pembuatan login belum pasti. Jangan ulangi. Ref: ${data.operationId ?? data.identityId ?? 'tersimpan'}`)
        return
      }
      await onChanged?.()
      setEnableLogin(false)
      onOpenChange(false)
      toast.success('Login dibuat')
    } catch (error) {
      if (requestDispatched) {
        setEnableBlockedId(member.id)
        setEnableLogin(false)
        await onChanged?.()
        await reconcileEnableLogin(member.id)
        toast.warning(error instanceof Error ? `${error.message}; status login sudah dibaca kembali` : 'Hasil pembuatan login belum pasti; status sudah dibaca kembali')
      } else {
        toast.error(error instanceof Error ? error.message : 'Gagal membuat login')
      }
    } finally {
      setEnablePassword('')
      setEnableSaving(false)
    }
  }

  const handleArchive = async () => {
    if (!member) return
    setArchiving(true)
    try {
      const response = await fetch(`/api/team/${member.id}`, { method: 'DELETE' })
      const data = await response.json().catch(() => null)
      if (!response.ok) {
        toast.error(data?.error ?? 'Gagal mengarsipkan anggota')
        return
      }
      toast.success('Anggota diarsipkan — data yang memakainya tetap menampilkan namanya')
      setConfirmArchive(false)
      onOpenChange(false)
      await onChanged?.()
    } catch {
      toast.error('Gagal mengarsipkan anggota')
    } finally {
      setArchiving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!saving && !enableSaving && !archiving) { onOpenChange(next); if (!next) setPassword('') } }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{member ? 'Edit Anggota Team' : 'Anggota Team'}</DialogTitle>
          <DialogDescription>
            {member
              ? 'Perbarui data anggota. Mengarsipkan dilakukan lewat tombol Arsip di bawah.'
              : 'Daftarkan pelaku operasional — human eksekutor konten atau identitas agent.'}
          </DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <Field data-invalid={nameField.invalid(!nameFilled, attempted)}>
            <FieldLabel htmlFor="team-name">Nama</FieldLabel>
            <Input id="team-name" value={name} onChange={(event) => nameField.handlers.onChange(event.target.value)} onBlur={nameField.handlers.onBlur} placeholder="Rina" aria-invalid={nameField.invalid(!nameFilled, attempted)} />
            {missingName && <FieldError>Nama wajib diisi.</FieldError>}
          </Field>
          <Field data-invalid={typeField.invalid(!typeFilled, attempted)}>
            <FieldLabel>Tipe</FieldLabel>
            <Select value={type ?? undefined} onValueChange={(value) => { setType(value); typeField.markTouched() }}>
              <SelectTrigger className="w-full" aria-invalid={typeField.invalid(!typeFilled, attempted)}><SelectValue placeholder="Pilih tipe anggota" /></SelectTrigger>
              <SelectContent>
                {(Object.keys(TYPE_LABELS) as Array<keyof typeof TYPE_LABELS>).map((item) => <SelectItem key={item} value={item}>{TYPE_LABELS[item]}</SelectItem>)}
              </SelectContent>
            </Select>
            {missingType && <FieldError>Pilih tipe terlebih dahulu.</FieldError>}
          </Field>
          {!isAgent && (
            <>
              {legacyCredentials && <Field data-invalid={usernameField.invalid(invalidUsername, attempted)}>
                <FieldLabel htmlFor="team-username">Username (login)</FieldLabel>
                <Input id="team-username" value={username} onChange={(event) => usernameField.handlers.onChange(event.target.value)} onBlur={usernameField.handlers.onBlur} placeholder="rina" autoCapitalize="none" aria-invalid={usernameField.invalid(invalidUsername, attempted)} />
                {badUsername && <FieldError>Username 3-20 karakter: huruf kecil, angka, titik, garis bawah, atau strip.</FieldError>}
              </Field>}
              {provider === 'supabase' && !member && accountManagement && <div className="flex flex-col gap-2">
                {canManageAuth ? <label className="flex items-center gap-2 text-sm font-normal">
                  <Checkbox checked={createLogin} onCheckedChange={(value) => { setCreateLogin(value === true); setPassword(''); setEmail(''); setEmailConfirmed(false) }} />
                  Buat login untuk human
                </label> : <p className="text-sm text-muted-foreground">Hanya owner perusahaan yang juga admin aplikasi dapat membuat login. Profil human tetap dapat dibuat tanpa login.</p>}
              </div>}
              {supabaseCreate && <>
                <Field data-invalid={usernameField.invalid(invalidUsername, attempted)}>
                  <FieldLabel htmlFor="team-username">Username (login)</FieldLabel>
                  <Input id="team-username" value={username} onChange={(event) => usernameField.handlers.onChange(event.target.value)} onBlur={usernameField.handlers.onBlur} placeholder="rina" autoCapitalize="none" aria-invalid={usernameField.invalid(invalidUsername, attempted)} />
                  {badUsername && <FieldError>Username 3-20 karakter: huruf kecil, angka, titik, garis bawah, atau strip.</FieldError>}
                </Field>
                <SupabaseCredentialFields idPrefix="team-create" email={email} onEmailChange={setEmail} confirmed={emailConfirmed} onConfirmedChange={setEmailConfirmed} password={password} onPasswordChange={setPassword} attempted={attempted} />
                {blockedCreate && <p role="alert" className="text-sm text-warning-foreground">{createBlockReason || 'Status create belum dapat diverifikasi. Jangan coba ulang.'}</p>}
                {blockedCreate && createReadbackPending && <p className="text-xs text-muted-foreground">Membaca ulang status akun…</p>}
                {!canManageAuth && <p className="text-sm text-muted-foreground">Pembuatan login memerlukan owner perusahaan yang juga admin aplikasi.</p>}
              </>}
              {supabaseEdit && <>
                <Field>
                  <FieldLabel>Username (login)</FieldLabel>
                  <Input value={member?.username ?? 'Belum ada login'} readOnly aria-readonly="true" />
                  {mappedOrReserved && member?.auth?.state !== 'provisioned' && <FieldDescription>Operasi login masih {member?.auth?.state}; jangan ulangi sampai status terselesaikan.</FieldDescription>}
                  {member?.auth?.state === 'provisioned' && <FieldDescription>Username login dikelola bersama Auth dan tidak dapat diubah dari profil.</FieldDescription>}
                  {member?.username && member.auth?.state === 'none' && <FieldDescription>Kredensial lokal lama tidak diubah atau dipindahkan melalui formulir profil ini.</FieldDescription>}
                </Field>
                {canEnableLogin && <div className="flex flex-col gap-3">
                  <Button type="button" variant="outline" className="w-fit" disabled={!canManageAuth || enableBlockedId === member?.id} onClick={() => setEnableLogin((value) => !value)}>
                    {enableLogin ? 'Tutup akses login' : 'Beri akses login'}
                  </Button>
                  {!canManageAuth && <p className="text-sm text-muted-foreground">Hanya owner perusahaan yang juga admin aplikasi dapat membuat login.</p>}
                  {enableBlockedId === member?.id && <p role="alert" className="text-sm text-warning-foreground">Status login belum terselesaikan. Segarkan status sebelum mencoba membuat login lagi.</p>}
                {enableLogin && <div className="flex flex-col gap-4 rounded-md border p-3">
                    <Field data-invalid={enableAttempted && !/^[a-z0-9._-]{3,20}$/.test(enableUsername.trim())}>
                      <FieldLabel htmlFor="team-enable-username">Username</FieldLabel>
                      <Input id="team-enable-username" value={enableUsername} onChange={(event) => setEnableUsername(event.target.value)} autoCapitalize="none" aria-invalid={enableAttempted && !/^[a-z0-9._-]{3,20}$/.test(enableUsername.trim())} />
                      {enableAttempted && !/^[a-z0-9._-]{3,20}$/.test(enableUsername.trim()) && <FieldError>Username 3-20 karakter: huruf kecil, angka, titik, garis bawah, atau strip.</FieldError>}
                    </Field>
                    <SupabaseCredentialFields idPrefix="team-enable" email={enableEmail} onEmailChange={setEnableEmail} confirmed={enableEmailConfirmed} onConfirmedChange={setEnableEmailConfirmed} password={enablePassword} onPasswordChange={setEnablePassword} attempted={enableAttempted} />
                    <Button type="button" disabled={enableSaving || !canManageAuth} onClick={() => void enableStaffLogin()}>{enableSaving ? 'Memproses…' : 'Buat login'}</Button>
                  </div>}
                </div>}
                {member?.auth && <div className="flex flex-col gap-1 text-sm"><span>Status login: {member.auth.state}</span>{member.auth.state !== 'provisioned' && (member.auth.operationId || member.auth.identityId) && <span className="font-mono text-xs text-muted-foreground">Ref: {member.auth.operationId ?? member.auth.identityId}</span>}{(member.auth.state === 'pending' || member.auth.state === 'uncertain') && <p className="text-warning-foreground">Operasi sedang diverifikasi. Jangan ulangi pembuatan login.</p>}</div>}
              </>}
              <Field>
                <FieldLabel>Peran</FieldLabel>
                <Select value={role ?? undefined} onValueChange={setRole}>
                  <SelectTrigger className="w-full"><SelectValue placeholder="Pilih peran" /></SelectTrigger>
                  <SelectContent>{(Object.keys(ROLE_LABELS) as Array<keyof typeof ROLE_LABELS>).map((item) => <SelectItem key={item} value={item}>{ROLE_LABELS[item]}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
              <Field data-invalid={pagesField.invalid(noPages, attempted)}>
                <FieldLabel>Akses Halaman</FieldLabel>
                <label className="flex items-center gap-2 text-sm font-normal">
                  <Checkbox id="team-all-pages" checked={allPages} onCheckedChange={(value) => { setAllPages(value === true); pagesField.markTouched() }} />
                  Akses semua halaman
                </label>
                <p className="text-xs text-muted-foreground">Matikan untuk memilih halaman yang boleh dibuka anggota ini. Overview &amp; Documentation selalu terbuka.</p>
                {!allPages && <div className="grid gap-3 rounded-md border p-3">
                  {PAGE_GROUPS.map((group) => <div key={group.label} className="grid gap-1.5">
                    <span className="text-xs font-medium text-muted-foreground">{group.label}</span>
                    {group.pages.map((page) => {
                      const checked = pages.includes(page.key)
                      return <label key={page.key} className="flex items-center gap-2 text-sm font-normal">
                        <Checkbox checked={checked} onCheckedChange={(value) => { setPages((previous) => value === true ? [...previous, page.key] : previous.filter((key) => key !== page.key)); pagesField.markTouched() }} />
                        {page.label}
                      </label>
                    })}
                  </div>)}
                </div>}
                {missingPages && <FieldError>Pilih minimal satu halaman.</FieldError>}
              </Field>
              {legacyCredentials && <Field data-invalid={passwordField.invalid(invalidPassword, attempted)}>
                <FieldLabel htmlFor="team-password">Password {member ? '(kosongkan = tidak diubah)' : '(opsional)'}</FieldLabel>
                <Input id="team-password" type="password" value={password} onChange={(event) => passwordField.handlers.onChange(event.target.value)} onBlur={passwordField.handlers.onBlur} placeholder="Minimal 8 karakter" autoComplete="new-password" aria-invalid={passwordField.invalid(invalidPassword, attempted)} />
                {badPassword && <FieldError>Password minimal 8 karakter.</FieldError>}
              </Field>}
            </>
          )}
          <Field>
            <FieldLabel htmlFor="team-notes">Catatan (opsional)</FieldLabel>
            <Input id="team-notes" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Mis. handle yang dipegang" />
          </Field>
        </FieldGroup>
        <DialogFooter className="sm:justify-between">
          {member ? <Button variant="destructive" onClick={() => setConfirmArchive(true)} disabled={saving || archiving} className="sm:mr-auto">Arsip</Button> : <span className="hidden sm:block" />}
          <Button onClick={() => void handleSubmit()} disabled={saving || archiving}>{saving ? 'Menyimpan...' : 'Simpan'}</Button>
        </DialogFooter>

        <AlertDialog open={confirmArchive} onOpenChange={(next) => !next && setConfirmArchive(false)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Arsipkan Anggota Team?</AlertDialogTitle>
              <AlertDialogDescription>{member?.name} diarsipkan (bukan dihapus) — datanya tetap terhubung: produk, konten, dan akun yang memakainya sebagai PIC tetap menampilkan namanya sampai PIC-nya diganti. Login anggota ini juga langsung mati. Bisa dikembalikan kapan saja lewat tombol Aktifkan.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={archiving}>Batal</AlertDialogCancel>
              <AlertDialogAction onClick={() => void handleArchive()} disabled={archiving}>{archiving ? 'Mengarsipkan...' : 'Arsipkan'}</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  )
}
