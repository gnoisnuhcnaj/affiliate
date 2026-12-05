'use client'

import { useEffect, useState } from 'react'
import { useTouchedField } from '@/hooks/use-touched-field'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Textarea } from '@/components/ui/textarea'
import { type PicMemberOption } from './content-upload-sheet'
import { Autocomplete } from './autocomplete-combobox'
import { useCurrentUser } from '@/hooks/use-current-user'
import { hasPagePermission } from '@/lib/pages'
import type { AccountView } from '@/lib/api-accounts'
import { USERNAME_SOURCE_PLATFORM, usernamesForPlatform } from '@/lib/account-options'
import { ACCOUNTS_API } from '@/lib/api-paths'

/** Shown in this order; the stored value stays the lowercase key. */
const PLATFORM_SUGGESTIONS: ReadonlyArray<readonly [string, string]> = [
  ['tiktok', 'Tiktok'],
  ['shopee', 'Shopee'],
  ['threads', 'Threads'],
  ['facebook', 'Facebook'],
  ['instagram', 'Instagram'],
]

/**
 * Controlled create/edit dialog for one registry Akun. `account === null` =
 * create mode, which stays a pure identity form (platform, username, email,
 * password — all required). Persona/PIC/status are completed later through
 * Edit, so they only render in edit mode.
 */
export function AccountFormDialog({
  account,
  accounts = [],
  open,
  onOpenChange,
  onChanged,
}: {
  account: AccountView | null
  /** The registry, so a new Akun can reuse a username that already exists on another platform. */
  accounts?: AccountView[]
  open: boolean
  onOpenChange: (open: boolean) => void
  onChanged?: () => void
}) {
  const [saving, setSaving] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [platform, setPlatform] = useState('')
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [persona, setPersona] = useState('')
  // PIC = a team member ('' = none, the field is optional on accounts).
  const [picMemberId, setPicMemberId] = useState('')
  const [status, setStatus] = useState('active')
  const [tiktokCartStatus, setTiktokCartStatus] = useState('unreviewed')
  // Payout eligibility + KTP identity (2026-09-30). Manage-only.
  const [commissionVerified, setCommissionVerified] = useState('unknown')
  const [ktpName, setKtpName] = useState('')
  const [ktpNumber, setKtpNumber] = useState('')
  const { user: currentUser } = useCurrentUser()
  const canManage = currentUser !== null && hasPagePermission(currentUser, '/accounts', 'manage')
  // Active human members are the PIC pick pool — same contract as the
  // other PIC selects (listHumanMembers on the server).
  const [picMembers, setPicMembers] = useState<PicMemberOption[]>([])

  // Blur reveals the problem, submit still forces it (2026-09-24). Platform is
  // a ToggleGroup and the create-mode username an Autocomplete — both commit by
  // picking, with no typing phase to blur out of — so they use `markTouched` on
  // the commit. `reset` is destructured because the hook returns a fresh object
  // every render, so depending on the object itself would re-run the reset
  // effect below on every keystroke.
  const platformField = useTouchedField(setPlatform)
  const usernameField = useTouchedField(setUsername)
  const emailField = useTouchedField(setEmail)
  const passwordField = useTouchedField(setPassword)
  const { reset: resetPlatformField } = platformField
  const { reset: resetUsernameField } = usernameField
  const { reset: resetEmailField } = emailField
  const { reset: resetPasswordField } = passwordField

  // Fetch the member pool once while the dialog is open.
  useEffect(() => {
    if (!open) return
    let cancelled = false
    fetch('/api/options?scope=accounts')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data?.members) return
        setPicMembers(
          (data.members as Array<{ id: string; name: string }>)
            .map((member) => ({ id: member.id, name: member.name })),
        )
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    setPlatform(account?.platform ?? '')
    setUsername(account?.username ?? '')
    setEmail(account?.email ?? '')
    setPassword('') // edit: blank = keep the stored password (never echoed back)
    setPersona(account?.persona ?? '')
    // A legacy row (no FK) starts unselected — picking a member links it.
    setPicMemberId(account?.picMemberId ?? '')
    setStatus(account?.status ?? 'active')
    setTiktokCartStatus(account?.tiktokCartStatus ?? 'unreviewed')
    setCommissionVerified(account?.commissionVerified ?? 'unknown')
    // Blank rather than the stored value for a NON-admin: the server withholds
    // these fields from them entirely (they arrive null), so seeding the field
    // with anything would invite them to type a replacement and be refused.
    setKtpName(canManage ? (account?.ktpName ?? '') : '')
    setKtpNumber(canManage ? (account?.ktpNumber ?? '') : '')
    setAttempted(false)
    resetPlatformField()
    resetUsernameField()
    resetEmailField()
    resetPasswordField()
  // `canManage` is deliberately NOT a dependency. The server only sends KTP
    // fields to authorized users, so the values seeded here are the source of
    // truth and a late identity fetch must not wipe a half-typed form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, account, resetPlatformField, resetUsernameField, resetEmailField, resetPasswordField])

  // The five known platforms, plus the account's own when it was saved as
  // something else — otherwise editing it would show a selection that matches
  // nothing and saving would silently change its platform.
  const platformOptions: ReadonlyArray<readonly [string, string]> =
    account && !PLATFORM_SUGGESTIONS.some(([value]) => value === account.platform)
      ? [...PLATFORM_SUGGESTIONS, [account.platform, account.platform]]
      : PLATFORM_SUGGESTIONS

  // Only while creating: editing an existing Akun must keep its own username.
  // TikTok is where a username is born, so it offers nothing to pick and the
  // name is typed fresh. Every other platform only extends a username TikTok
  // already holds.
  const usernameSuggestions = account ? [] : usernamesForPlatform(accounts, platform)
  const canCreateUsername = platform.trim().toLowerCase() === USERNAME_SOURCE_PLATFORM
  const takenOnTiktok = accounts
    .filter((row) => !row.archivedAt && row.platform.trim().toLowerCase() === USERNAME_SOURCE_PLATFORM)
    .map((row) => row.username.trim().toLowerCase())

  const platformFilled = platform.trim().length > 0
  const usernameFilled = username.trim().length > 0
  const emailFilled = email.trim().length > 0
  // Create requires a password; editing keeps blank = unchanged.
  const passwordRequired = !account
  // A non-TikTok platform may only reuse a TikTok username, and TikTok itself
  // may only take one it does not already hold. Compared loosely, the same
  // way the queue matches identities, so "SliceOfLivou" still counts.
  const typed = username.trim().toLowerCase()
  const usernameAllowed =
    !!account ||
    (canCreateUsername
      ? !takenOnTiktok.includes(typed)
      : usernameSuggestions.some((option) => option.toLowerCase() === typed))
  const missingRequired =
    !platformFilled || !usernameFilled || !usernameAllowed || !emailFilled || (passwordRequired && password.length === 0)

  const handleSubmit = async () => {
    if (missingRequired) {
      setAttempted(true)
      return
    }
    setSaving(true)
    try {
      const payload: Record<string, unknown> = {
        platform: platform.trim(),
        username: username.trim(),
        email: email.trim() || null,
      }
      if (password) payload.password = password
      if (account) {
        payload.persona = persona.trim() || null
        // '' clears the PIC; the server snapshots the member name into `pic`.
        payload.picMemberId = picMemberId || null
        payload.status = status
        if (platform.trim().toLowerCase() === 'tiktok') {
          payload.tiktokCartStatus = tiktokCartStatus
        }
        // Sent only with Manage (2026-09-30). Omitted for everyone else so
        // these sensitive fields never accompany ordinary account edits.
        if (canManage) {
          payload.commissionVerified = commissionVerified
          payload.ktpName = ktpName.trim() || null
          payload.ktpNumber = ktpNumber.trim() || null
        }
      }

      const res = account
        ? await fetch(`${ACCOUNTS_API}/${account.id}`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          })
        : await fetch(ACCOUNTS_API, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Gagal menyimpan akun')
        return
      }
      toast.success(account ? 'Akun diperbarui — perubahan tercatat di riwayat' : 'Akun ditambahkan')
      onOpenChange(false)
      onChanged?.()
    } catch {
      toast.error('Gagal menyimpan akun')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined} className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{account ? 'Edit Akun' : 'Tambah Akun'}</DialogTitle>
        </DialogHeader>
        <FieldGroup>
          <Field data-invalid={platformField.invalid(!platformFilled, attempted)}>
            <FieldLabel id="account-platform-label">Platform</FieldLabel>
            {/* Picking only — a typed platform could be spelled any way, and the
                queue matches the five known ones exactly. An Akun saved before
                this list existed keeps its own value rather than being forced
                onto one of the five. */}
            {/* The shared toggle paints its selected state the same muted fill
                as its hover, so the choice disappeared into the row. Its text
                color is also locked with !important, which inline style and
                plain utilities both lose to — hence a stylesheet keyed on our
                own attribute rather than another utility class. */}
            <style>{`
              @layer utilities {
                [data-slot="toggle-group-item"][data-picked],
                [data-slot="toggle-group-item"][data-picked]:hover {
                  background-color: #2563eb !important;
                  color: #ffffff !important;
                }
              }
            `}</style>
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              spacing={2}
              className="flex-wrap"
              value={platform}
              onValueChange={(value) => {
                if (!value) return
                platformField.handlers.onChange(value)
                // A toggle has no typing phase, so the pick itself is what
                // marks the field touched.
                platformField.markTouched()
                // Switching platform changes what a legal username IS: TikTok
                // takes a typed name, every other platform only accepts one
                // TikTok already holds. Carrying the old value over showed a
                // name the new platform could not have — validation caught it
                // on submit, but the field looked filled and answerable while
                // it was not. Editing keeps its own username: that one is
                // already stored, so the new platform's rule does not apply.
                if (!account) {
                  setUsername('')
                  // The old name is gone, so any message earned for it is too.
                  usernameField.reset()
                }
              }}
              aria-labelledby="account-platform-label"
              aria-invalid={platformField.invalid(!platformFilled, attempted)}
            >
              {platformOptions.map(([value, label]) => (
                <ToggleGroupItem
                  key={value}
                  value={value}
                  data-picked={platform === value ? '' : undefined}
                >
                  {label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            {platformField.show(!platformFilled, attempted) && <FieldError>Platform wajib dipilih.</FieldError>}
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field data-invalid={usernameField.invalid(!usernameFilled || !usernameAllowed, attempted)}>
              <FieldLabel htmlFor="account-username">Username</FieldLabel>
              {account ? (
                <Input
                  id="account-username"
                  value={username}
                  onChange={(e) => usernameField.handlers.onChange(e.target.value)}
                  onBlur={usernameField.handlers.onBlur}
                  placeholder="@livougroup"
                  aria-invalid={usernameField.invalid(!usernameFilled, attempted)}
                />
              ) : (
                // TikTok has no list: a username is born there, so it is typed, and
                // one it already holds is refused below. Everywhere else the
                // list is the active TikTok usernames and nothing can be typed,
                // because a username born anywhere else can never be a source.
                <Autocomplete
                  options={usernameSuggestions}
                  value={username || null}
                  onChange={(value) => {
                    usernameField.handlers.onChange(value ?? '')
                    // The combobox commits on pick/Enter and has no onBlur of
                    // its own to hand us, so the commit marks it touched.
                    usernameField.markTouched()
                  }}
                  placeholder={
                    !platform.trim()
                      ? 'Pilih platform dulu'
                      : canCreateUsername
                        ? 'Ketik username baru'
                        : 'Pilih username dari TikTok'
                  }
                  allowCreate={canCreateUsername}
                  invalid={usernameField.show(!usernameFilled || !usernameAllowed, attempted)}
                />
              )}
              {usernameField.show(!usernameFilled, attempted) && <FieldError>Username wajib diisi.</FieldError>}
              {usernameField.show(usernameFilled && !usernameAllowed, attempted) && (
                <FieldError>
                  {canCreateUsername
                    ? 'Username ini sudah terdaftar di TikTok.'
                    : 'Username harus sudah terdaftar di TikTok.'}
                </FieldError>
              )}
            </Field>
            <Field data-invalid={emailField.invalid(!emailFilled, attempted)}>
              <FieldLabel htmlFor="account-email">Email</FieldLabel>
              <Input
                id="account-email"
                type="email"
                value={email}
                onChange={(e) => emailField.handlers.onChange(e.target.value)}
                onBlur={emailField.handlers.onBlur}
                placeholder="akun@email.com"
                aria-invalid={emailField.invalid(!emailFilled, attempted)}
              />
              {emailField.show(!emailFilled, attempted) && <FieldError>Email wajib diisi.</FieldError>}
            </Field>
          </div>
          <Field data-invalid={passwordField.invalid(passwordRequired && password.length === 0, attempted)}>
            <FieldLabel htmlFor="account-password">Password {account ? '(biarkan kosong untuk tetap)' : ''}</FieldLabel>
            <Input
              id="account-password"
              type="password"
              value={password}
              onChange={(e) => passwordField.handlers.onChange(e.target.value)}
              onBlur={passwordField.handlers.onBlur}
              placeholder={account ? '••••••••' : ''}
              autoComplete="new-password"
              aria-invalid={passwordField.invalid(passwordRequired && password.length === 0, attempted)}
            />
            {passwordField.show(passwordRequired && password.length === 0, attempted) && (
              <FieldError>Password wajib diisi.</FieldError>
            )}
            {account && hasPasswordNote(account.hasPassword)}
          </Field>
          {account && (
            <>
              <Field>
                <FieldLabel htmlFor="account-persona">Persona (opsional)</FieldLabel>
                <Textarea
                  id="account-persona"
                  rows={2}
                  value={persona}
                  onChange={(e) => setPersona(e.target.value)}
                  placeholder="Mis. ibu muda 30-an, suka promo & review jujur"
                />
              </Field>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Field>
                  <FieldLabel>PIC (opsional)</FieldLabel>
                  <Select value={picMemberId || undefined} onValueChange={setPicMemberId}>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Pilih anggota team" />
                    </SelectTrigger>
                    <SelectContent>
                      {picMembers.map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>Status</FieldLabel>
                  <Select value={status} onValueChange={setStatus}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="active">Aktif</SelectItem>
                      <SelectItem value="paused">Paused</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                {platform.trim().toLowerCase() === 'tiktok' && (
                  <Field>
                    <FieldLabel>Keranjang TikTok</FieldLabel>
                    <Select value={tiktokCartStatus} onValueChange={setTiktokCartStatus}>
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="unreviewed">Belum Direview</SelectItem>
                        <SelectItem value="not_ready">Belum Siap Keranjang</SelectItem>
                        <SelectItem value="ready">Siap Keranjang</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                )}
              </div>
              {/* Payout eligibility and the KTP identity behind it (2026-09-30).
                  Admin-only, and gated on BOTH ends: the server refuses these
                  fields from anyone else, so hiding them here is convenience,
                  not the control.

                  Its own block rather than another column in the row above —
                  these three answer a different question ("can this account pay
                  out?") from PIC and Status ("who runs it, is it running?"), and
                  the KTP number needs the width a 3-column grid would deny it.

                  "Belum dicek" is deliberately distinct from "Tidak
                  terverifikasi": the first needs someone to look, the second
                  needs the platform's own KYC flow. Collapsing them would make
                  an unchecked account look like a rejected one. */}
              {canManage && (
                <>
                  <Field>
                    <FieldLabel>Verifikasi komisi</FieldLabel>
                    <Select value={commissionVerified} onValueChange={setCommissionVerified}>
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="verified">Terverifikasi — bisa cair</SelectItem>
                        <SelectItem value="unverified">Tidak terverifikasi</SelectItem>
                        <SelectItem value="unknown">Belum dicek</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Field>
                      <FieldLabel htmlFor="account-ktp-name">Nama pemilik KTP</FieldLabel>
                      <Input
                        id="account-ktp-name"
                        value={ktpName}
                        onChange={(e) => setKtpName(e.target.value)}
                        placeholder="Nama sesuai KTP"
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="account-ktp-number">No. KTP</FieldLabel>
                      <Input
                        id="account-ktp-number"
                        value={ktpNumber}
                        onChange={(e) => setKtpNumber(e.target.value)}
                        placeholder="16 digit"
                        inputMode="numeric"
                      />
                    </Field>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Data KTP hanya terlihat oleh admin, dan tidak masuk Riwayat Akun.
                  </p>
                </>
              )}
            </>
          )}
        </FieldGroup>
        <DialogFooter>
          <Button onClick={handleSubmit} disabled={saving}>
            {saving ? 'Menyimpan...' : 'Simpan'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function hasPasswordNote(hasPassword: boolean) {
  if (!hasPassword) {
    return <p className="text-xs text-muted-foreground">Belum ada password tersimpan.</p>
  }
  return <p className="text-xs text-muted-foreground">Password tersimpan terenkripsi — kosongkan berarti tidak diubah.</p>
}
