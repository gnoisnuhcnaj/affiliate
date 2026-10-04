'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Spinner } from '@/components/ui/spinner'
import { Alert, AlertDescription, AlertTitle } from '@/components/reui/alert'
import { ACCOUNTS_API, ENGINES_API } from '@/lib/api-paths'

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
export function AccountEngineLinkDialog({
  account,
  onClose,
  onSaved,
}: {
  account: { id: string; username: string; platform: string; engineProvider?: string } | null
  onClose: () => void
  onSaved: () => void
}) {
  const [engines, setEngines] = useState<EngineOption[] | null>(null)
  const [enginesFailed, setEnginesFailed] = useState(false)
  const [providerId, setProviderId] = useState<string | undefined>(undefined)
  const [engineAccountId, setEngineAccountId] = useState<string | undefined>(undefined)
  const [accounts, setAccounts] = useState<AccountsState>({ status: 'idle' })
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)

  const platform = account?.platform ?? ''

  const loadEngines = useCallback(async () => {
    try {
      const res = await fetch(ENGINES_API)
      if (!res.ok) throw new Error('gagal')
      const data = (await res.json()) as { engines?: EngineOption[] }
      setEngines(data.engines ?? [])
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
    if (!providerId || !platform) {
      setAccounts({ status: 'idle' })
      return
    }
    setAccounts({ status: 'loading' })
    try {
      const res = await fetch(
        `${ENGINES_API}/${providerId}/accounts?platform=${encodeURIComponent(platform)}`,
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
  }, [providerId, platform])

  // Reset when the dialog opens for a different Akun.
  useEffect(() => {
    if (!account) return
    setProviderId(account.engineProvider ?? undefined)
    setEngineAccountId(undefined)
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

  const noEngineForPlatform = engines !== null && candidates.length === 0
  const accountPicked = engineAccountId !== undefined

  const save = async () => {
    if (!account) return
    setAttempted(true)
    if (!providerId || !accountPicked) return
    setSaving(true)
    try {
      const res = await fetch(`${ACCOUNTS_API}/${account.id}/postnify`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ integrationId: engineAccountId, providerId }),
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
        <DialogTitle>Sambungkan ke mesin</DialogTitle>
        <DialogDescription>
          Pilih akun yang dipakai {account?.username} ({account?.platform}) di mesin publikasi.
          Menyambungkan belum memverifikasi — statusnya baru benar-benar terhubung setelah
          koneksinya diperiksa.
        </DialogDescription>

        <FieldGroup>
          <Field>
            <FieldLabel>Automate Tools</FieldLabel>
            {enginesFailed ? (
              <FieldError>Gagal memuat daftar mesin.</FieldError>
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
                value={providerId}
                onValueChange={(next) => {
                  setProviderId(next)
                  // Clearing the account is required, not cosmetic: the old id
                  // belongs to the engine we just left.
                  setEngineAccountId(undefined)
                  setAttempted(false)
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Pilih mesin" />
                </SelectTrigger>
                <SelectContent>
                  {candidates.map((engine) => (
                    <SelectItem key={engine.id} value={engine.id}>
                      {engine.label}
                      {engine.source === null ? ' — belum dikonfigurasi' : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Field>

          {providerId && !noEngineForPlatform && (
            <Field data-invalid={attempted && !accountPicked ? true : undefined}>
              <FieldLabel>Akun di mesin</FieldLabel>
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
                <Select value={engineAccountId} onValueChange={setEngineAccountId}>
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
              {attempted && !accountPicked && accounts.status === 'ready' && (
                <FieldError>Pilih akun di mesin.</FieldError>
              )}
              {attempted && !providerId && <FieldError>Pilih mesin dulu.</FieldError>}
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
