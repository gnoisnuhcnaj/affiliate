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
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Checkbox } from '@/components/ui/checkbox'
import { PAGE_GROUPS } from '@/lib/pages'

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
}

/**
 * Controlled create/edit dialog for one Anggota Team. `member === null` means
 * create mode; pass an existing member to edit it. Login credential fields
 * (username, role, password) ride along — admin-only per ADR-0010 (the server
 * rejects them from anyone else). Empty password in edit mode = keep current.
 */
export function TeamMemberDialog({
  member,
  open,
  onOpenChange,
  onChanged,
}: {
  member: TeamMemberData | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onChanged?: () => void
}) {
  const [saving, setSaving] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [name, setName] = useState('')
  const [type, setType] = useState<string | null>(null)
  const [notes, setNotes] = useState('')
  const [username, setUsername] = useState('')
  const [role, setRole] = useState<string | null>(null)
  const [password, setPassword] = useState('')
  const [allPages, setAllPages] = useState(true)
  const [pages, setPages] = useState<string[]>([])
  // Archive lives here (not as a row action): it is destructive, so it needs
  // the confirmation copy in front of the operator, not one click in a table.
  const [confirmArchive, setConfirmArchive] = useState(false)
  const [archiving, setArchiving] = useState(false)

  // Blur reveals the problem, submit still forces it (2026-09-24). Tipe and
  // Akses Halaman are picks/checkboxes with no typing phase, so they mark
  // themselves touched instead of waiting on a blur.
  const nameField = useTouchedField(setName)
  const typeField = useTouchedField(() => {})
  const usernameField = useTouchedField(setUsername)
  const pagesField = useTouchedField(() => {})
  const passwordField = useTouchedField(setPassword)

  // Reseed the form each time the dialog opens for a different target.
  useEffect(() => {
    if (!open) return
    setName(member?.name ?? '')
    setType(member?.type ?? null)
    setNotes(member?.notes ?? '')
    setUsername(member?.username ?? '')
    setRole(member?.role ?? 'viewer')
    setPassword('')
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
    // The field objects are stable, but listing them keeps the effect honest
    // about what it touches.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, member])

  const nameFilled = name.trim().length > 0
  const typeFilled = type !== null
  const isAgent = type === 'agent'
  const invalidUsername = username.trim() !== '' && !/^[a-z0-9._-]{3,20}$/.test(username.trim())
  const invalidPassword = password !== '' && password.length < 8
  const noPages = !isAgent && !allPages && pages.length === 0

  const missingName = nameField.show(!nameFilled, attempted)
  const missingType = typeField.show(!typeFilled, attempted)
  const badUsername = usernameField.show(invalidUsername, attempted)
  const missingPages = pagesField.show(noPages, attempted)
  const badPassword = passwordField.show(invalidPassword, attempted)

  const handleSubmit = async () => {
    if (!nameFilled || !typeFilled || invalidUsername || invalidPassword || noPages) {
      setAttempted(true)
      return
    }
    setSaving(true)
    try {
      // Credential fields: only send when meaningful (agents never get login).
      const credentials = isAgent
        ? {}
        : {
            username: username.trim(),
            role: role ?? 'viewer',
            // edit mode: empty password = unchanged; create mode: may be absent
            ...(password !== '' || !member ? { password: password || undefined } : {}),
            // Page access (ADR-0011): null = all pages; explicit list otherwise.
            allowedPages: allPages ? null : pages,
          }
      const res = member
        ? await fetch(`/api/team/${member.id}`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ name: name.trim(), type, notes: notes.trim(), ...credentials }),
          })
        : await fetch('/api/team', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ name: name.trim(), type, notes: notes.trim(), ...credentials }),
          })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Gagal menyimpan anggota team')
        return
      }
      toast.success(member ? 'Anggota tim diperbarui' : 'Anggota tim ditambahkan')
      onOpenChange(false)
      onChanged?.()
    } catch {
      toast.error('Gagal menyimpan anggota team')
    } finally {
      setSaving(false)
    }
  }

  // Archive = soft delete: the row stays so PIC references keep resolving.
  // It also kills the member's login (ADR-0010).
  const handleArchive = async () => {
    if (!member) return
    setArchiving(true)
    try {
      const res = await fetch(`/api/team/${member.id}`, { method: 'DELETE' })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        toast.error(data?.error ?? 'Gagal mengarsipkan anggota')
        return
      }
      toast.success('Anggota diarsipkan — data yang memakainya tetap menampilkan namanya')
      setConfirmArchive(false)
      onOpenChange(false)
      onChanged?.()
    } catch {
      toast.error('Gagal mengarsipkan anggota')
    } finally {
      setArchiving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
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
            <Input
              id="team-name"
              value={name}
              onChange={(e) => nameField.handlers.onChange(e.target.value)}
              onBlur={nameField.handlers.onBlur}
              placeholder="Rina"
              aria-invalid={nameField.invalid(!nameFilled, attempted)}
            />
            {missingName && <FieldError>Nama wajib diisi.</FieldError>}
          </Field>
          <Field data-invalid={typeField.invalid(!typeFilled, attempted)}>
            <FieldLabel>Tipe</FieldLabel>
            {/* A pick, not typing — it marks the field left itself. */}
            <Select
              value={type ?? undefined}
              onValueChange={(v) => {
                setType(v)
                typeField.markTouched()
              }}
            >
              <SelectTrigger className="w-full" aria-invalid={typeField.invalid(!typeFilled, attempted)}>
                <SelectValue placeholder="Pilih tipe anggota" />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(TYPE_LABELS) as Array<keyof typeof TYPE_LABELS>).map((t) => (
                  <SelectItem key={t} value={t}>
                    {TYPE_LABELS[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {missingType && <FieldError>Pilih tipe terlebih dahulu.</FieldError>}
          </Field>
          {!isAgent && (
            <>
              <Field data-invalid={usernameField.invalid(invalidUsername, attempted)}>
                <FieldLabel htmlFor="team-username">Username (login)</FieldLabel>
                <Input
                  id="team-username"
                  value={username}
                  onChange={(e) => usernameField.handlers.onChange(e.target.value)}
                  onBlur={usernameField.handlers.onBlur}
                  placeholder="rina"
                  autoCapitalize="none"
                  aria-invalid={usernameField.invalid(invalidUsername, attempted)}
                />
                {badUsername && (
                  <FieldError>Username 3-20 karakter: huruf kecil, angka, titik, garis bawah, atau strip.</FieldError>
                )}
              </Field>
              <Field>
                <FieldLabel>Peran</FieldLabel>
                <Select value={role ?? undefined} onValueChange={setRole}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Pilih peran" />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(ROLE_LABELS) as Array<keyof typeof ROLE_LABELS>).map((r) => (
                      <SelectItem key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field data-invalid={pagesField.invalid(noPages, attempted)}>
                <FieldLabel>Akses Halaman</FieldLabel>
                {/* Toggling "semua halaman" off is the deliberate act that
                    exposes the (empty) page list — mark it touched there, and
                    on every page checkbox too, since none of it is typed. */}
                <label className="flex items-center gap-2 text-sm font-normal">
                  <Checkbox
                    id="team-all-pages"
                    checked={allPages}
                    onCheckedChange={(v) => {
                      setAllPages(v === true)
                      pagesField.markTouched()
                    }}
                  />
                  Akses semua halaman
                </label>
                <p className="text-xs text-muted-foreground">
                  Matikan untuk memilih halaman yang boleh dibuka anggota ini. Overview &amp; Documentation selalu
                  terbuka.
                </p>
                {!allPages && (
                  <div className="grid gap-3 rounded-md border p-3">
                    {PAGE_GROUPS.map((group) => (
                      <div key={group.label} className="grid gap-1.5">
                        <span className="text-xs font-medium text-muted-foreground">{group.label}</span>
                        {group.pages.map((page) => {
                          const checked = pages.includes(page.key)
                          return (
                            <label key={page.key} className="flex items-center gap-2 text-sm font-normal">
                              <Checkbox
                                checked={checked}
                                onCheckedChange={(v) => {
                                  setPages((prev) =>
                                    v === true ? [...prev, page.key] : prev.filter((k) => k !== page.key),
                                  )
                                  pagesField.markTouched()
                                }}
                              />
                              {page.label}
                            </label>
                          )
                        })}
                      </div>
                    ))}
                  </div>
                )}
                {missingPages && <FieldError>Pilih minimal satu halaman.</FieldError>}
              </Field>
              <Field data-invalid={passwordField.invalid(invalidPassword, attempted)}>
                <FieldLabel htmlFor="team-password">Password {member ? '(kosongkan = tidak diubah)' : ''}</FieldLabel>
                <Input
                  id="team-password"
                  type="password"
                  value={password}
                  onChange={(e) => passwordField.handlers.onChange(e.target.value)}
                  onBlur={passwordField.handlers.onBlur}
                  placeholder="Minimal 8 karakter"
                  autoComplete="new-password"
                  aria-invalid={passwordField.invalid(invalidPassword, attempted)}
                />
                {badPassword && <FieldError>Password minimal 8 karakter.</FieldError>}
              </Field>
            </>
          )}
          <Field>
            <FieldLabel htmlFor="team-notes">Catatan (opsional)</FieldLabel>
            <Input
              id="team-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Mis. handle yang dipegang"
            />
          </Field>
        </FieldGroup>
        {/* sm:justify-between puts Archive on the LEFT, away from Simpan — a
            destructive action must never sit next to the primary one. On mobile
            the footer stacks, so order is reversed to keep Simpan on top. */}
        <DialogFooter className="sm:justify-between">
          {member ? (
            <Button
              variant="destructive"
              onClick={() => setConfirmArchive(true)}
              disabled={saving || archiving}
              className="sm:mr-auto"
            >
              Arsip
            </Button>
          ) : (
            <span className="hidden sm:block" />
          )}
          <Button onClick={handleSubmit} disabled={saving || archiving}>
            {saving ? 'Menyimpan...' : 'Simpan'}
          </Button>
        </DialogFooter>

        <AlertDialog open={confirmArchive} onOpenChange={(next) => !next && setConfirmArchive(false)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Arsipkan Anggota Team?</AlertDialogTitle>
              <AlertDialogDescription>
                {member?.name} diarsipkan (bukan dihapus) — datanya tetap terhubung: produk, konten, dan akun
                yang memakainya sebagai PIC tetap menampilkan namanya sampai PIC-nya diganti. Login anggota ini
                juga langsung mati. Bisa dikembalikan kapan saja lewat tombol Aktifkan.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={archiving}>Batal</AlertDialogCancel>
              <AlertDialogAction onClick={() => void handleArchive()} disabled={archiving}>
                {archiving ? 'Mengarsipkan...' : 'Arsipkan'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  )
}
