'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Spinner } from '@/components/ui/spinner'
import { Alert, AlertDescription, AlertTitle } from '@/components/reui/alert'
import { ACCOUNTS_API, AUTOMATE_TOOLS_API } from '@/lib/api-paths'
import { matchesAkun } from '@/lib/account-connection'
import { Checkbox } from '@/components/ui/checkbox'

interface EngineOption {
  id: string
  label: string
  platforms: readonly string[]
  source: 'app' | 'env' | null
}

interface EngineAccountOption {
  id: string
  platform: string
  name: string
  profile: string | null
  nativeAccountId?: string
  externalLink?: string | null
  disconnected?: boolean
  locked?: boolean
}

/** How the account list came back. Mirrors the server's `kind` discriminant. */
type AccountsState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; accounts: EngineAccountOption[] }
  | { status: 'unconfigured' }
  | { status: 'engine_error'; message: string }

/**
 * Link an Akun to an account on a publishing engine (ADR-0035).
 *
 * Two stages: pick the ENGINE, then pick the ACCOUNT it can post as. The account
 * list comes from the engine itself, so nobody has to open the engine's
 * dashboard and copy an id — which is what the old free-text field asked for,
 * and which is exactly how a wrong-platform id got pasted in the first place.
 *
 * The engine list is filtered to providers that can address this Akun's
 * platform. When none can, the dialog says so in words instead of showing an
 * empty dropdown: a disabled select reads as "the engine has no accounts",
 * which is a completely different problem with a completely different fix.
 */
export function AccountAutomateToolLinkDialog({
  account,
  onClose,
  onSaved,
}: {
  account: { id: string; username: string; platform: string; automateTool?: string } | null
  onClose: () => void
  onSaved: () => void
}) {
  const [engines, setEngines] = useState<EngineOption[] | null>(null)
  const [enginesFailed, setEnginesFailed] = useState(false)
  const [providerId, setProviderId] = useState<string | undefined>(undefined)
  const [connectionId, setConnectionId] = useState<string | undefined>()
  const [bufferConnections, setBufferConnections] = useState<{ id: string; organizationName: string; organizationId: string; archivedAt: string | null }[]>([])
  const [engineAccountId, setEngineAccountId] = useState<string | undefined>(undefined)
  const [accounts, setAccounts] = useState<AccountsState>({ status: 'idle' })
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [identityConfirmed, setIdentityConfirmed] = useState(false)

  const platform = account?.platform ?? ''

  const loadEngines = useCallback(async () => {
    try {
      const res = await fetch(AUTOMATE_TOOLS_API)
      if (!res.ok) throw new Error('gagal')
      const data = (await res.json()) as { engines?: EngineOption[] }
      setEngines(data.engines ?? [])
      const response = await fetch(`${AUTOMATE_TOOLS_API}/buffer/connections`)
      if (!response.ok) throw new Error('gagal')
      const connections: { connections: typeof bufferConnections } = await response.json()
      setBufferConnections(connections.connections.filter((item) => !item.archivedAt))
      setEnginesFailed(false)
    } catch {
      setEnginesFailed(true)
    }
  }, [])

  /**
   * Refetched whenever the pick changes, not once on mount.
   *
   * Two reasons, both practical: the list belongs to the engine we just chose,
   * and a key replaced in the Automate Tools key dialog should show up here the next
   * time somebody links an account rather than being cached from last Tuesday.
   */
  const loadAccounts = useCallback(async () => {
    if (!providerId || !platform || (providerId === 'buffer' && !connectionId)) {
      setAccounts({ status: 'idle' })
      return
    }
    setAccounts({ status: 'loading' })
    try {
      const res = await fetch(
        `${AUTOMATE_TOOLS_API}/${providerId}/accounts?platform=${encodeURIComponent(platform)}${connectionId ? `&connectionId=${encodeURIComponent(connectionId)}` : ''}`,
      )
      const data = (await res.json().catch(() => null)) as
        | { kind?: string; accounts?: EngineAccountOption[]; error?: string }
        | null
      if (!res.ok) {
        // The status codes carry the distinction this dialog exists to show:
        // 503 means nobody put a key in, 502 means the engine is unreachable,
        // and collapsing them would send the reader to the wrong fix.
        if (res.status === 503) {
          setAccounts({ status: 'unconfigured' })
          return
        }
        setAccounts({
          status: 'engine_error',
          message: data?.error ?? `Automate Tools menolak permintaan (${res.status})`,
        })
        return
      }
      setAccounts({ status: 'ready', accounts: data?.accounts ?? [] })
    } catch {
      setAccounts({ status: 'engine_error', message: 'Automate Tools tidak dapat dihubungi' })
    }
  }, [providerId, platform, connectionId])

  // Reset when the dialog opens for a different Akun.
  useEffect(() => {
    if (!account) return
    // A saved provider is not a new selection: always ask for the tool first.
    setProviderId(undefined)
    setConnectionId(undefined)
    setEngineAccountId(undefined)
    setIdentityConfirmed(false)
    setAccounts({ status: 'idle' })
    setAttempted(false)
  }, [account])

  useEffect(() => {
    if (account) void loadEngines()
  }, [account, loadEngines])

  useEffect(() => {
    void loadAccounts()
  }, [loadAccounts])

  /** Only engines that can address this platform — the filter the dialog exists for. */
  const candidates = useMemo(
    () => (engines ?? []).filter((e) => e.platforms.includes(platform)),
    [engines, platform],
  )

  /**
   * Why the chosen account does not look like this Akun, or null when it does.
   *
   * Uses the same `matchesAkun` the server and the sync use, so the warning here
   * cannot describe a link the server would then accept — the two answers coming
   * from one function is the whole point of extracting it.
   */
  const mismatchWarning = useMemo(() => {
    if (!account || !engineAccountId || accounts.status !== 'ready' || (providerId === 'buffer' && platform === 'facebook')) return null
    const option = accounts.accounts.find((a) => a.id === engineAccountId)
    if (!option || matchesAkun(option, { platform, username: account.username })) return null
    // Name both sides: the reader has to know WHICH of the two to correct, and
    // "verifikasi gagal" leaves them guessing.
    const engineSide = option.profile ? `@${option.profile}` : 'tanpa username'
    const akunSide = account.username ? `@${account.username}` : 'tanpa username'
    return `Di tool ini terdaftar sebagai ${engineSide} (${option.platform}), sedangkan Akun ini tercatat ${akunSide} (${platform}). Perbaiki salah satunya sebelum menyambung.`
  }, [account, engineAccountId, accounts, platform, providerId])

  const noEngineForPlatform = engines !== null && candidates.length === 0
  const accountPicked = engineAccountId !== undefined

  const save = async () => {
    if (!account) return
    setAttempted(true)
    if (!providerId || (providerId === 'buffer' && !connectionId) || !accountPicked || (providerId === 'buffer' && platform === 'facebook' && !identityConfirmed)) return
    setSaving(true)
    try {
      const res = await fetch(`${ACCOUNTS_API}/${account.id}/postnify`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ integrationId: engineAccountId, providerId, identityConfirmed, connectionId }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null
        toast.error(data?.error ?? 'Gagal menghubungkan akun')
        return
      }
      toast.success('Akun terhubung — periksa koneksinya untuk memverifikasi')
      onSaved()
    } catch {
      toast.error('Gagal menghubungkan akun')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={account !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>Hubungkan ke Automate Tools</DialogTitle>
        </DialogHeader>

        <FieldGroup>
          <Field className="settings-required" data-invalid={attempted && !providerId}>
            <FieldLabel>Tools</FieldLabel>
            {enginesFailed ? (
              <FieldError>Gagal memuat daftar tool.</FieldError>
            ) : engines === null ? (
              <div className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
                <Spinner className="size-4" />
                Memuat…
              </div>
            ) : noEngineForPlatform ? (
              // Words, not a disabled control. An empty dropdown here reads as
              // "the engine has no accounts", which is a different problem.
              <Alert variant="info">
                <AlertTitle>Belum ada mesin untuk {platform}</AlertTitle>
                <AlertDescription>
                  Platform ini belum punya mesin yang bisa memposting. Untuk {platform === 'shopee' ? 'Shopee, unggah manual lalu catat di Unggahan' : 'platform ini, unggah manual'} — mesin
                  otomatisdaginya belum dibangun.
                </AlertDescription>
              </Alert>
            ) : (
              <Select
                value={providerId ?? ''}
                onValueChange={(next) => {
                  setProviderId(next)
                  setConnectionId(undefined)
                  // Clearing the account is required, not cosmetic: the old id
                  // belongs to the engine we just left.
                  setEngineAccountId(undefined)
                  setAccounts({ status: 'idle' })
                  setIdentityConfirmed(false)
                  setAttempted(false)
                }}
              >
                <SelectTrigger className="w-full" aria-invalid={attempted && !providerId}>
                  <SelectValue placeholder="Pilih Tools" />
                </SelectTrigger>
                <SelectContent>
                  {candidates.map((engine) => (
                    <SelectItem key={engine.id} value={engine.id}>
                      {engine.label}
                      {engine.source === null && !(engine.id === 'buffer' && bufferConnections.length > 0) ? ' — belum dikonfigurasi' : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {attempted && !providerId && !noEngineForPlatform && <FieldError>Pilih Tools terlebih dahulu.</FieldError>}
          </Field>

          {providerId === 'buffer' && <Field className="settings-required" data-invalid={attempted && !connectionId}>
            <FieldLabel>Organisasi Buffer</FieldLabel>
            <Select value={connectionId} onValueChange={(value) => { setConnectionId(value); setEngineAccountId(undefined); setIdentityConfirmed(false); setAccounts({ status: 'idle' }) }}>
              <SelectTrigger className="w-full" aria-invalid={attempted && !connectionId}><SelectValue placeholder="Pilih organisasi Buffer" /></SelectTrigger>
              <SelectContent>{bufferConnections.map((item) => <SelectItem key={item.id} value={item.id}>{item.organizationName} · {item.organizationId.slice(-6)}</SelectItem>)}</SelectContent>
            </Select>
            {attempted && !connectionId && <FieldError>Pilih organisasi Buffer.</FieldError>}
          </Field>}
          {providerId && (providerId !== 'buffer' || connectionId) && !noEngineForPlatform && (
            <Field className="settings-required" data-invalid={attempted && !accountPicked ? true : undefined}>
              <FieldLabel>Akun di tool</FieldLabel>
              {accounts.status === 'unconfigured' ? (
                <Alert variant="destructive">
                  <AlertTitle>Automate Tools belum dikonfigurasi</AlertTitle>
                  <AlertDescription>
                    Belum ada kunci untuk tool ini. Minta admin mengisinya di dialog kunci.
                  </AlertDescription>
                </Alert>
              ) : accounts.status === 'engine_error' ? (
                <Alert variant="destructive">
                  <AlertTitle>Automate Tools tidak bisa dihubungi</AlertTitle>
                  <AlertDescription>
                    {accounts.message} — ini kekacauan jaringan atau kunci, bukan tanda akun ini
                    belum punya akun mesin.
                  </AlertDescription>
                </Alert>
              ) : accounts.status === 'loading' ? (
                <div className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
                  <Spinner className="size-4" />
                  Memuat akun…
                </div>
              ) : accounts.status === 'ready' && accounts.accounts.length === 0 ? (
                // Distinct from the outage above: the engine answered, and it has
                // nothing for this platform.
                <Alert variant="warning">
                  <AlertTitle>Tidak ada akun {platform} di mesin ini</AlertTitle>
                  <AlertDescription>
                    Hubungkan akun di dashboard mesin dulu, lalu buka lagi dialog ini.
                  </AlertDescription>
                </Alert>
              ) : accounts.status === 'ready' ? (
                <Select value={engineAccountId} onValueChange={(value) => { setEngineAccountId(value); setIdentityConfirmed(false) }}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Pilih akun" />
                  </SelectTrigger>
                  <SelectContent>
                    {accounts.accounts.map((option) => (
                      <SelectItem key={option.id} value={option.id}>
                        {option.profile && option.profile !== option.name
                          ? `${option.name} (@${option.profile})`
                          : option.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : null}
              {providerId === 'buffer' && platform === 'facebook' && accounts.status === 'ready' && engineAccountId && (() => {
                const selected = accounts.accounts.find((item) => item.id === engineAccountId)
                return <Field>
                  <FieldLabel>Konfirmasi Page tujuan</FieldLabel>
                  <p className="text-sm">Page ID: {selected?.nativeAccountId ?? 'Tidak tersedia'}</p>
                  {selected?.externalLink && <a href={selected.externalLink} target="_blank" rel="noopener noreferrer" className="text-sm underline">Buka Facebook Page</a>}
                  <Field orientation="horizontal"><Checkbox id="buffer-page-confirm" checked={identityConfirmed} onCheckedChange={(checked) => setIdentityConfirmed(checked === true)} /><FieldLabel htmlFor="buffer-page-confirm">Saya sudah memeriksa bahwa Page ID dan link ini adalah tujuan Akun yang dipilih.</FieldLabel></Field>
                  {attempted && !identityConfirmed && <FieldError>Konfirmasi Page tujuan wajib diisi.</FieldError>}
                </Field>
              })()}
              {/* Shown BEFORE saving, from data the dialog already holds (ADR-0037).
                  Non-blocking on purpose — the server refuses a mismatched link
                  anyway, and disabling the button here would hide why. Saying it
                  early saves the round trip and tells the reader which of the two
                  things to correct. */}
              {mismatchWarning && (
                <Alert variant="warning">
                  <AlertTitle>Akun ini tidak sama dengan yang tercatat</AlertTitle>
                  <AlertDescription>{mismatchWarning}</AlertDescription>
                </Alert>
              )}
              {attempted && !accountPicked && accounts.status === 'ready' && (
                <FieldError>Pilih akun di mesin.</FieldError>
              )}
            </Field>
          )}
        </FieldGroup>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button onClick={() => void save()} disabled={saving}>
            Sambungkan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
