'use client'

import { useCallback, useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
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
  DialogTrigger,
} from '@/components/ui/dialog'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { useTouchedField } from '@/hooks/use-touched-field'
import { AUTOMATE_TOOLS_API } from '@/lib/api-paths'
import { timeAgo } from '@/lib/format'

/** One provider's credential state, as GET /api/engines reports it. */
interface EngineStatus {
  id: string
  label: string
  keyUrl?: string
  platforms: readonly string[]
  source: 'app' | 'env' | null
  updatedAt: string | null
}

/**
 * Admin-only editor for the publishing engines' API keys (ADR-0035).
 *
 * This is what retires "edit .env and restart". Before it, an expired key was a
 * server-side chore that only whoever held shell access could fix — which is
 * not the person who noticed posts stopped going out.
 *
 * The stored value is never sent to the client, so the field shows a masked
 * placeholder rather than the key. Saving REPLACES it; there is no append and
 * no "current value" to look at.
 */
export function AutomateToolsKeysDialog() {
  const [open, setOpen] = useState(false)
  const [engines, setEngines] = useState<EngineStatus[] | null>(null)
  const [credentialsConfigured, setCredentialsConfigured] = useState(true)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(AUTOMATE_TOOLS_API)
      if (!res.ok) throw new Error('gagal')
      const data = (await res.json()) as {
        engines?: EngineStatus[]
        credentialsConfigured?: boolean
      }
      setEngines(data.engines ?? [])
      setCredentialsConfigured(data.credentialsConfigured !== false)
      setFailed(false)
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // Loaded on open, not on mount: the keys change rarely and behind a dialog,
    // and a stale status here is worse than a short wait.
    if (open) void load()
  }, [open, load])

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <RefreshCw />
          Kunci Automate Tools
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>Kunci Automate Tools</DialogTitle>
          <DialogDescription>
            Kunci dipakai aplikasi untuk mengirim unggahan lewat tool ini. Disimpan terenkripsi di
            database — kalau kunci kedaluwarsa, bisa diganti dari sini tanpa akses server.
          </DialogDescription>
          <EngineKeyHint engines={engines} />
        </DialogHeader>

        {!credentialsConfigured && (
          <FieldGroup>
            <Field data-invalid>
              <FieldError>
                CREDENTIALS_SECRET belum dikonfigurasi di server, jadi kunci tidak bisa disimpan.
                Tanpa secret itu, password registry juga tidak bisa dibaca.
              </FieldError>
            </Field>
          </FieldGroup>
        )}

        {loading && engines === null ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Spinner className="size-4" />
            Memuat…
          </div>
        ) : failed ? (
          <FieldGroup>
            <Field data-invalid>
              <FieldError>Gagal memuat daftar mesin.</FieldError>
            </Field>
          </FieldGroup>
        ) : (
          <FieldGroup>
            {(engines ?? []).map((engine, index) => (
              <EngineKeyField
                key={engine.id}
                engine={engine}
                canSave={credentialsConfigured}
                onChanged={load}
              />
            ))}
            {(engines ?? []).length === 0 && (
              <p className="text-sm text-muted-foreground">Belum ada mesin terdaftar.</p>
            )}
          </FieldGroup>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Tutup
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * One provider's row.
 *
 * The source line is not decoration. When the live key still comes from the
 * environment, an admin who pastes a new one needs to know it will take over —
 * otherwise they save, see no change in behaviour, and conclude the fix failed.
 */
function EngineKeyField({
  engine,
  canSave,
  onChanged,
}: {
  engine: EngineStatus
  canSave: boolean
  onChanged: () => Promise<void>
}) {
  const [value, setValue] = useState('')
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  // Blur reveals the message; the Save button stays enabled (2026-09-24).
  const keyField = useTouchedField(setValue)

  useEffect(() => {
    setValue('')
    setAttempted(false)
    keyField.reset()
  }, [engine.source, keyField])

  const empty = value.trim().length === 0

  const save = async () => {
    setAttempted(true)
    if (empty) return
    setSaving(true)
    try {
      const res = await fetch(`${AUTOMATE_TOOLS_API}/${engine.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: value.trim() }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null
        toast.error(data?.error ?? 'Gagal menyimpan kunci')
        return
      }
      toast.success(`Kunci ${engine.label} disimpan`)
      setValue('')
      setAttempted(false)
      keyField.reset()
      await onChanged()
    } catch {
      toast.error('Gagal menyimpan kunci')
    } finally {
      setSaving(false)
    }
  }

  /** Behind a confirm: clearing sends the engine back to whatever .env holds. */
  const clear = async () => {
    setClearing(true)
    try {
      const res = await fetch(`${AUTOMATE_TOOLS_API}/${engine.id}`, { method: 'DELETE' })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null
        toast.error(data?.error ?? 'Gagal menghapus kunci')
        return
      }
      toast.success(`Kunci ${engine.label} dihapus`)
      await onChanged()
    } catch {
      toast.error('Gagal menghapus kunci')
    } finally {
      setClearing(false)
    }
  }

  return (
    <>
      <Field data-invalid={keyField.invalid(empty, attempted)}>
        <FieldLabel htmlFor={`engine-key-${engine.id}`}>{engine.label}</FieldLabel>
        <div className="flex gap-2">
          <Input
            id={`engine-key-${engine.id}`}
            type="password"
            value={value}
            onChange={(e) => keyField.handlers.onChange(e.target.value)}
            onBlur={keyField.handlers.onBlur}
            placeholder={engine.source === null ? 'Tempel API key…' : '••••••••'}
            autoComplete="new-password"
            disabled={!canSave}
            aria-invalid={keyField.invalid(empty, attempted)}
          />
          <Button onClick={() => void save()} disabled={saving || !canSave}>
            {saving ? 'Menyimpan…' : 'Simpan'}
          </Button>
        </div>
        {keyField.show(empty, attempted) && <FieldError>Kunci wajib diisi.</FieldError>}
        <p className="text-xs text-muted-foreground">
          {engine.source === 'app' && engine.updatedAt
            ? `Tersimpan di aplikasi · ${timeAgo(engine.updatedAt)}`
            : engine.source === 'env'
              ? 'Memakai kunci dari server — menyimpan di sini akan menggantikannya.'
              : 'Belum dikonfigurasi di mana pun.'}
        </p>
        {engine.source === 'app' && (
          <div>
            <Button variant="ghost" size="sm" onClick={() => setConfirmClear(true)} disabled={clearing}>
              {clearing ? 'Menghapus…' : 'Hapus kunci tersimpan'}
            </Button>
          </div>
        )}
      </Field>

      <AlertDialog open={confirmClear} onOpenChange={setConfirmClear}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus kunci tersimpan?</AlertDialogTitle>
            <AlertDialogDescription>
              {engine.label} akan kembali memakai kunci dari server (.env), kalau ada. Akun yang
              sudah disambungkan tidak ikut terputus — pemeriksaannya tinggal memakai sumber kunci
              yang lain.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmClear(false)
                void clear()
              }}
            >
              Hapus
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

/**
 * Where the key comes from, spelled out.
 *
 * Deliberately explicit about WHOSE key this is. The failure mode otherwise is
 * somebody pasting an account password into a field that asks for a tool key, or
 * hunting through a dashboard they do not have an account for yet — neither of
 * which is visible as an error.
 *
 * Renders per provider rather than as one paragraph, because each tool has its
 * own dashboard and its own menu path, and "the dashboard" is not a place until
 * you know which one.
 */
function EngineKeyHint({ engines }: { engines: EngineStatus[] | null }) {
  if (!engines || engines.length === 0) return null
  return (
    <div className="space-y-1 text-sm text-muted-foreground">
      <p>
        Belum punya kunci? Buat dulu di dashboard tool tersebut, lalu tempel di bawah. Kunci ini
        milik tool — bukan milik Akun di tabel, jadi cukup satu untuk semua Akun.
      </p>
      <ul className="space-y-0.5">
        {engines.filter((e) => e.keyUrl).map((engine) => (
          <li key={engine.id}>
            <a
              href={engine.keyUrl}
              target="_blank"
              rel="noreferrer noopener"
              className="underline underline-offset-4"
            >
              {engine.label} — buat API key
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}
