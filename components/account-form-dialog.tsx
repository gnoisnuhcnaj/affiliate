'use client'

import { useEffect, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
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
import { useCurrentUser } from '@/hooks/use-current-user'
import { hasPagePermission } from '@/lib/pages'
import type { AccountView } from '@/lib/api-accounts'
import { ACCOUNTS_API } from '@/lib/api-paths'
import { cn } from '@/lib/utils'
import { PlatformLogoMark } from './accounts-shared-ui'

const CART_FORM_PLATFORMS = new Set(['tiktok', 'shopee', 'instagram', 'facebook'])

/** Shown in this order in create mode (matching Kartu Vault) and edit mode; stored value stays lowercase. */
const PLATFORM_SUGGESTIONS: ReadonlyArray<readonly [string, string]> = [
  ['instagram', 'Instagram'],
  ['facebook', 'Facebook'],
  ['threads', 'Threads'],
  ['tiktok', 'TikTok'],
  ['shopee', 'Shopee'],
]

interface CreateRowDraft {
  username: string
  email: string
  password: string
  showPassword: boolean
  serverError: string | null
}

type CreateRowsMap = Record<string, CreateRowDraft>

function buildInitialCreateRows(
  defaultPlatform: string | null,
  defaultUsername: string | null,
): CreateRowsMap {
  const seededPlatform = defaultPlatform?.trim().toLowerCase() ?? ''
  const seededUsername = defaultUsername?.trim() ?? ''
  const rows: CreateRowsMap = {}
  for (const [key] of PLATFORM_SUGGESTIONS) {
    rows[key] = {
      username: seededPlatform === key ? seededUsername : '',
      email: '',
      password: '',
      showPassword: false,
      serverError: null,
    }
  }
  return rows
}

function isCreateRowTouched(row: CreateRowDraft): boolean {
  return Boolean(row.username.trim() || row.email.trim() || row.password)
}

/**
 * Controlled create/edit dialog for one registry Akun. `account === null` =
 * create mode, which stays a pure identity form (platform, username, email,
 * password — all required). Persona/PIC/status are completed later through
 * Edit, so they only render in edit mode.
 */
export function AccountFormDialog({
  account,
  accounts = [],
  defaultPlatform = null,
  defaultUsername = null,
  defaultGroupName = null,
  open,
  onOpenChange,
  onChanged,
}: {
  account: AccountView | null
  /** The registry, so create mode can check duplicates against active accounts. */
  accounts?: AccountView[]
  /** Optional platform pre-fill when opening create mode from an unregistered Vault Card row. */
  defaultPlatform?: string | null
  /** Optional username pre-fill when opening create mode from an unregistered Vault Card row. */
  defaultUsername?: string | null
  /** Optional shared account group pre-fill when adding another platform to an existing group. */
  defaultGroupName?: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onChanged?: () => void
}) {
  const [saving, setSaving] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [createGroupName, setCreateGroupName] = useState(() => defaultGroupName?.trim() ?? '')
  const [createRows, setCreateRows] = useState<CreateRowsMap>(() =>
    buildInitialCreateRows(defaultPlatform, defaultUsername),
  )
  const [platform, setPlatform] = useState('')
  const [username, setUsername] = useState('')
  const [groupName, setGroupName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [persona, setPersona] = useState('')
  // PIC = a team member ('' = none, the field is optional on accounts).
  const [picMemberId, setPicMemberId] = useState('')
  const [status, setStatus] = useState('active')
  const [tiktokCartStatus, setTiktokCartStatus] = useState('not_ready')
  // Payout eligibility + KTP identity (2026-09-30). Manage-only.
  const [commissionVerified, setCommissionVerified] = useState('unknown')
  const [ktpName, setKtpName] = useState('')
  const [ktpNumber, setKtpNumber] = useState('')
  const { user: currentUser } = useCurrentUser()
  const canManage = currentUser !== null && hasPagePermission(currentUser, '/accounts', 'manage')
  // Active human members are the PIC pick pool — same contract as the
  // other PIC selects (listHumanMembers on the server).
  const [picMembers, setPicMembers] = useState<PicMemberOption[]>([])

  // Blur reveals the problem, submit still forces it (2026-09-24). `reset` is
  // destructured because the hook returns a fresh object every render, so
  // depending on the object itself would re-run the reset effect below on
  // every keystroke.
  const platformField = useTouchedField(setPlatform)
  const usernameField = useTouchedField(setUsername)
  const { reset: resetPlatformField } = platformField
  const { reset: resetUsernameField } = usernameField

  // Fetch the member pool only when editing an existing account.
  useEffect(() => {
    if (!open || !account) return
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
  }, [open, account])

  useEffect(() => {
    if (!open) {
      setPlatform('')
      setUsername('')
      setGroupName('')
      setCreateGroupName('')
      setCreateRows(buildInitialCreateRows(null, null))
      setAttempted(false)
      resetPlatformField()
      resetUsernameField()
      return
    }
    if (account) {
      setPlatform(account.platform)
      setUsername(account.username)
      setGroupName(account.groupName ?? '')
    } else {
      setPlatform('')
      setUsername('')
      setGroupName('')
      setCreateGroupName(defaultGroupName?.trim() ?? '')
      setCreateRows(buildInitialCreateRows(defaultPlatform, defaultUsername))
    }
    setEmail(account?.email ?? '')
    setPassword('') // edit: blank = keep the stored password (never echoed back)
    setPersona(account?.persona ?? '')
    // A legacy row (no FK) starts unselected — picking a member links it.
    setPicMemberId(account?.picMemberId ?? '')
    setStatus(account?.status ?? 'active')
    setTiktokCartStatus(account?.tiktokCartStatus === 'ready' ? 'ready' : 'not_ready')
    setCommissionVerified(account?.commissionVerified ?? 'unknown')
    // Blank rather than the stored value for a NON-admin: the server withholds
    // these fields from them entirely (they arrive null), so seeding the field
    // with anything would invite them to type a replacement and be refused.
    setKtpName(canManage ? (account?.ktpName ?? '') : '')
    setKtpNumber(canManage ? (account?.ktpNumber ?? '') : '')
    setAttempted(false)
    resetPlatformField()
    resetUsernameField()
    // `canManage` is deliberately NOT a dependency. The server only sends KTP
    // fields to authorized users, so the values seeded here are the source of
    // truth and a late identity fetch must not wipe a half-typed form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, account, defaultPlatform, defaultUsername, defaultGroupName, resetPlatformField, resetUsernameField])

  // The five known platforms, plus the account's own when it was saved as
  // something else — otherwise editing it would show a selection that matches
  // nothing and saving would silently change its platform.
  const platformOptions: ReadonlyArray<readonly [string, string]> =
    account && !PLATFORM_SUGGESTIONS.some(([value]) => value === account.platform)
      ? [...PLATFORM_SUGGESTIONS, [account.platform, account.platform]]
      : PLATFORM_SUGGESTIONS

  const platformFilled = platform.trim().length > 0
  const usernameFilled = username.trim().length > 0
  const missingEditRequired = !platformFilled || !usernameFilled

  const updateCreateRow = (
    platformKey: string,
    patch: Partial<CreateRowDraft>,
  ) => {
    setCreateRows((prev) => {
      const current = prev[platformKey] ?? {
        username: '',
        email: '',
        password: '',
        showPassword: false,
        serverError: null,
      }
      return {
        ...prev,
        [platformKey]: {
          ...current,
          ...patch,
          serverError: patch.serverError !== undefined ? patch.serverError : null,
        },
      }
    })
  }

  const getCreateRowValidationError = (platformKey: string, label: string): string | null => {
    const row = createRows[platformKey]
    if (!row || !isCreateRowTouched(row)) return null
    const trimmedUser = row.username.trim()
    if (!trimmedUser) return `Username wajib diisi untuk ${label}.`
    const normalizedUser = trimmedUser.replace(/^@+/, '').toLowerCase()
    const duplicate = accounts.some(
      (existing) =>
        !existing.archivedAt &&
        existing.platform.trim().toLowerCase() === platformKey &&
        existing.username.trim().replace(/^@+/, '').toLowerCase() === normalizedUser,
    )
    if (duplicate) return `Username ini sudah terdaftar di ${label}.`
    return null
  }

  const touchedCreateEntries = PLATFORM_SUGGESTIONS.filter(([key]) => {
    const row = createRows[key]
    return row ? isCreateRowTouched(row) : false
  })

  const handleSubmitCreate = async () => {
    if (touchedCreateEntries.length === 0) {
      setAttempted(true)
      return
    }
    const hasValidationError = touchedCreateEntries.some(
      ([key, label]) => getCreateRowValidationError(key, label) !== null,
    )
    if (hasValidationError) {
      setAttempted(true)
      return
    }

    setSaving(true)
    const createdPlatforms: string[] = []
    const failedErrors: Record<string, string> = {}

    try {
      for (const [key, label] of touchedCreateEntries) {
        const row = createRows[key]
        if (!row) continue
        const trimmedGroupName = createGroupName.trim()
        const payload: Record<string, unknown> = {
          platform: key,
          username: row.username.trim(),
          email: row.email.trim() || null,
          ...(trimmedGroupName ? { groupName: trimmedGroupName } : {}),
        }
        if (row.password) payload.password = row.password

        try {
          const res = await fetch(ACCOUNTS_API, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          })
          const data = (await res.json().catch(() => null)) as { error?: string } | null
          if (!res.ok) {
            failedErrors[key] = data?.error ?? `Gagal menyimpan akun ${label}`
          } else {
            createdPlatforms.push(key)
          }
        } catch {
          failedErrors[key] = `Gagal menyimpan akun ${label}`
        }
      }

      const failedCount = Object.keys(failedErrors).length
      if (createdPlatforms.length > 0 && failedCount === 0) {
        toast.success(
          createdPlatforms.length === 1
            ? 'Akun ditambahkan'
            : `${createdPlatforms.length} akun ditambahkan`,
        )
        onOpenChange(false)
        onChanged?.()
        return
      }

      // Clear succeeded rows so retry only re-submits failed rows; attach inline errors.
      setCreateRows((prev) => {
        const next: CreateRowsMap = { ...prev }
        for (const key of createdPlatforms) {
          next[key] = {
            username: '',
            email: '',
            password: '',
            showPassword: false,
            serverError: null,
          }
        }
        for (const [key, msg] of Object.entries(failedErrors)) {
          if (next[key]) {
            next[key] = { ...next[key], serverError: msg }
          }
        }
        return next
      })
      setAttempted(true)

      if (createdPlatforms.length > 0) {
        toast.error(
          `${createdPlatforms.length} akun tersimpan, ${failedCount} gagal — periksa baris bertanda merah.`,
        )
        onChanged?.()
      } else {
        const firstError = Object.values(failedErrors)[0]
        toast.error(firstError ?? 'Gagal menyimpan akun')
      }
    } finally {
      setSaving(false)
    }
  }

  const handleSubmit = async () => {
    if (!account) {
      await handleSubmitCreate()
      return
    }
    if (missingEditRequired) {
      setAttempted(true)
      return
    }
    setSaving(true)
    try {
      const payload: Record<string, unknown> = {
        platform: platform.trim(),
        username: username.trim(),
        groupName: groupName.trim() || null,
        email: email.trim() || null,
      }
      if (password) payload.password = password
      payload.persona = persona.trim() || null
      // '' clears the PIC; the server snapshots the member name into `pic`.
      payload.picMemberId = picMemberId || null
      payload.status = status
      if (CART_FORM_PLATFORMS.has(platform.trim().toLowerCase())) {
        payload.tiktokCartStatus = tiktokCartStatus
      }
      // Sent only with Manage (2026-09-30). Omitted for everyone else so
      // these sensitive fields never accompany ordinary account edits.
      if (canManage) {
        payload.commissionVerified = commissionVerified
        payload.ktpName = ktpName.trim() || null
        payload.ktpNumber = ktpNumber.trim() || null
      }

      const res = await fetch(`${ACCOUNTS_API}/${account.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Gagal menyimpan akun')
        return
      }
      toast.success('Akun diperbarui — perubahan tercatat di riwayat')
      onOpenChange(false)
      onChanged?.()
    } catch {
      toast.error('Gagal menyimpan akun')
    } finally {
      setSaving(false)
    }
  }

  const normalizedDefaultPlatform = defaultPlatform?.trim().toLowerCase() ?? ''

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        className={cn(
          'max-h-[85vh] overflow-y-auto',
          account ? 'sm:max-w-lg' : 'sm:max-w-3xl',
        )}
      >
        <DialogHeader>
          <DialogTitle>{account ? 'Edit Akun' : 'Tambah Akun'}</DialogTitle>
        </DialogHeader>

        {!account ? (
          <div className="flex flex-col gap-3.5">
            {/* Shared Account Group Name (unites platforms even when handles differ) */}
            <div className="flex flex-col gap-1.5 rounded-xl border border-border/60 bg-muted/20 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <FieldLabel htmlFor="create-account-group-name" className="text-xs font-medium">
                  Nama Akun / Grup (opsional)
                </FieldLabel>
                {createGroupName.trim().length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={saving}
                    onClick={() => {
                      const raw = createGroupName.trim()
                      const suggested = raw.startsWith('@')
                        ? raw
                        : `@${raw.toLowerCase().replace(/\s+/g, '.')}`
                      setCreateRows((prev) => {
                        const next: CreateRowsMap = { ...prev }
                        for (const [key] of PLATFORM_SUGGESTIONS) {
                          const cur = next[key]
                          if (cur && !cur.username.trim()) {
                            next[key] = { ...cur, username: suggested, serverError: null }
                          }
                        }
                        return next
                      })
                    }}
                  >
                    Isi otomatis ke username kosong
                  </Button>
                )}
              </div>
              <Input
                id="create-account-group-name"
                aria-label="Nama Akun (Grup)"
                value={createGroupName}
                disabled={saving}
                onChange={(e) => setCreateGroupName(e.target.value)}
                placeholder="Mis. Livou Daily — gabungkan platform walau username beda titik/kata"
                className="h-9 text-sm"
              />
            </div>

            {/* Column headers (desktop) */}
            <div className="hidden px-1 sm:grid sm:grid-cols-[136px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] sm:items-center sm:gap-2.5">
              <span className="px-2 text-xs leading-4 font-medium text-muted-foreground">
                Platform
              </span>
              <span className="px-1 text-xs leading-4 font-medium text-muted-foreground">
                Username
              </span>
              <span className="px-1 text-xs leading-4 font-medium text-muted-foreground">
                Email (opsional)
              </span>
              <span className="px-1 text-xs leading-4 font-medium text-muted-foreground">
                Password (opsional)
              </span>
            </div>

            <div className="flex flex-col gap-2.5">
              {PLATFORM_SUGGESTIONS.map(([platformKey, label]) => {
                const row = createRows[platformKey] ?? {
                  username: '',
                  email: '',
                  password: '',
                  showPassword: false,
                  serverError: null,
                }
                const validationError = attempted
                  ? getCreateRowValidationError(platformKey, label)
                  : null
                const rowError = row.serverError ?? validationError
                const isPreselected = normalizedDefaultPlatform === platformKey

                return (
                  <div
                    key={platformKey}
                    data-create-platform={platformKey}
                    className={cn(
                      'flex flex-col gap-1.5 rounded-xl border border-transparent p-1 transition-colors',
                      isPreselected && 'border-primary/30 bg-muted/25 p-2',
                      rowError && 'border-destructive/40 bg-destructive/5 p-2',
                    )}
                  >
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-[136px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] sm:items-center sm:gap-2.5">
                      {/* Platform label pill */}
                      <div className="flex h-9 min-w-0 items-center gap-2 rounded-full border border-border/60 bg-muted/35 px-3">
                        <PlatformLogoMark
                          platform={platformKey}
                          size="sm"
                          className="rounded-full"
                        />
                        <span className="truncate text-xs leading-4 font-medium text-foreground">
                          {label}
                        </span>
                      </div>

                      {/* Username */}
                      <Input
                        aria-label={`Username ${label}`}
                        value={row.username}
                        disabled={saving}
                        onChange={(e) =>
                          updateCreateRow(platformKey, { username: e.target.value })
                        }
                        placeholder="@username"
                        aria-invalid={Boolean(rowError)}
                        className="h-9 text-sm"
                      />

                      {/* Email */}
                      <Input
                        type="email"
                        aria-label={`Email ${label}`}
                        value={row.email}
                        disabled={saving}
                        onChange={(e) =>
                          updateCreateRow(platformKey, { email: e.target.value })
                        }
                        placeholder="akun@email.com"
                        className="h-9 text-sm"
                      />

                      {/* Password with visibility toggle */}
                      <div className="relative">
                        <Input
                          type={row.showPassword ? 'text' : 'password'}
                          aria-label={`Password ${label}`}
                          value={row.password}
                          disabled={saving}
                          onChange={(e) =>
                            updateCreateRow(platformKey, { password: e.target.value })
                          }
                          placeholder="••••••••"
                          autoComplete="new-password"
                          className="h-9 pr-9 text-sm"
                        />
                        <button
                          type="button"
                          tabIndex={-1}
                          aria-label={
                            row.showPassword
                              ? `Sembunyikan password ${label}`
                              : `Lihat password ${label}`
                          }
                          onClick={() =>
                            updateCreateRow(platformKey, {
                              showPassword: !row.showPassword,
                            })
                          }
                          className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted-foreground transition-colors hover:text-foreground"
                        >
                          {row.showPassword ? (
                            <EyeOff className="size-4" aria-hidden="true" />
                          ) : (
                            <Eye className="size-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </div>

                    {rowError && (
                      <FieldError className="px-1 text-xs">{rowError}</FieldError>
                    )}
                  </div>
                )
              })}
            </div>

            {attempted && touchedCreateEntries.length === 0 && (
              <FieldError className="px-1 text-xs">
                Isi minimal satu akun untuk disimpan.
              </FieldError>
            )}
          </div>
        ) : (
          <FieldGroup>
            <Field data-invalid={platformField.invalid(!platformFilled, attempted)}>
              <FieldLabel id="account-platform-label">Platform</FieldLabel>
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
                  platformField.markTouched()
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
              {platformField.show(!platformFilled, attempted) && (
                <FieldError>Platform wajib dipilih.</FieldError>
              )}
            </Field>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field data-invalid={usernameField.invalid(!usernameFilled, attempted)}>
                <FieldLabel htmlFor="account-username">Username</FieldLabel>
                <Input
                  id="account-username"
                  value={username}
                  onChange={(e) => usernameField.handlers.onChange(e.target.value)}
                  onBlur={usernameField.handlers.onBlur}
                  placeholder="@livougroup"
                  aria-invalid={usernameField.invalid(!usernameFilled, attempted)}
                />
                {usernameField.show(!usernameFilled, attempted) && (
                  <FieldError>Username wajib diisi.</FieldError>
                )}
              </Field>
              <Field>
                <FieldLabel htmlFor="account-email">Email (opsional)</FieldLabel>
                <Input
                  id="account-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="akun@email.com"
                />
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="account-password">
                Password (biarkan kosong untuk tetap)
              </FieldLabel>
              <Input
                id="account-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete="new-password"
              />
              {hasPasswordNote(account.hasPassword)}
            </Field>
            <>
              <Field>
                <FieldLabel htmlFor="account-group-name">Nama Akun / Grup (opsional)</FieldLabel>
                <Input
                  id="account-group-name"
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="Mis. Livou Daily — gabungkan platform yang beda username"
                />
              </Field>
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
                {CART_FORM_PLATFORMS.has(platform.trim().toLowerCase()) && (
                  <Field>
                    <FieldLabel>Status Keranjang</FieldLabel>
                    <Select value={tiktokCartStatus} onValueChange={setTiktokCartStatus}>
                      <SelectTrigger className="w-full" aria-label="Status Keranjang">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ready">Aktif</SelectItem>
                        <SelectItem value="not_ready">Tidak Aktif</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                )}
              </div>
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
          </FieldGroup>
        )}

        <DialogFooter className="sm:items-center sm:justify-between">
          {!account ? (
            <span className="text-xs leading-4 text-muted-foreground">
              Isi baris platform yang ingin didaftarkan — baris kosong dilewati.
            </span>
          ) : (
            <span />
          )}
          <Button onClick={handleSubmit} disabled={saving}>
            {saving
              ? 'Menyimpan...'
              : !account && touchedCreateEntries.length > 1
                ? `Simpan (${touchedCreateEntries.length})`
                : 'Simpan'}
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
