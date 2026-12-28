'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check as CheckIcon, PlusIcon } from 'lucide-react'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { FieldLabel } from '@/components/ui/field'
import { cn } from 'cn'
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
import { NewActionButton } from '@/components/new-action-button'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { Card, CardContent } from '@/components/ui/card'
import { Field, FieldError, FieldGroup } from '@/components/ui/field'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { Alert, AlertDescription, AlertTitle } from '@/components/reui/alert'
import { AUTOMATE_TOOLS_API } from '@/lib/api-paths'
import { AutomateToolConnectDialog } from './automate-tool-connect-dialog'
import { AutomateToolApiKeyDialog } from './automate-tool-api-key-dialog'

/**
 * Management of the publishing engines, on its own tab (ADR-0036).
 *
 * One card per tool. The composition follows `c-card-14` — a status block over a
 * striped row list — because "what is this tool and is it connected" is a
 * read-only summary, not a form.
 *
 * No key field here on purpose: PostNify has no API-keys page, so a pasted token
 * could only ever come from running its CLI, which is the terminal step this
 * feature exists to remove. The device flow is the only way in.
 */

interface EngineStatus {
  id: string
  label: string
  platforms: readonly string[]
  connectable?: boolean
  authMethod?: 'device_grant' | 'api_key'
  logo?: string
  source: 'app' | 'env' | null
  updatedAt: string | null
  /** Typed by hand — PostNify exposes no endpoint for it. Null = not named yet. */
  accountName?: string | null
  lastActivityAt?: string | null
  /**
   * What that activity WAS, already in English. The server picks it from the
   * event name rather than letting the client map event strings to words, so
   * adding an event cannot silently render as the wrong sentence.
   */
  lastActivityVerb?: string | null
}

export function AutomateToolsPanel({ canManage }: { canManage: boolean }) {
  const [engines, setEngines] = useState<EngineStatus[] | null>(null)
  const [buffers, setBuffers] = useState<{ id: string; organizationName: string; organizationId: string; revision: number; archivedAt: string | null }[]>([])
  const [bufferDialog, setBufferDialog] = useState(false)
  const [newToolsOpen, setNewToolsOpen] = useState(false)
  const [newProviderId, setNewProviderId] = useState('')
  const [newToolsAttempted, setNewToolsAttempted] = useState(false)
  const [deviceProvider, setDeviceProvider] = useState<EngineStatus | null>(null)
  const [archiveTarget, setArchiveTarget] = useState<{ id: string; organizationName: string } | null>(null)
  const [archiving, setArchiving] = useState(false)
  const [editingBuffer, setEditingBuffer] = useState<{ id: string; revision: number } | undefined>()
  const [credentialsConfigured, setCredentialsConfigured] = useState(true)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await fetch(AUTOMATE_TOOLS_API)
      if (!res.ok) throw new Error('gagal')
      const data = (await res.json()) as {
        engines?: EngineStatus[]
        credentialsConfigured?: boolean
      }
      setEngines(data.engines ?? [])
      const bufferResponse = await fetch(`${AUTOMATE_TOOLS_API}/buffer/connections`)
      if (!bufferResponse.ok) throw new Error('gagal')
      const bufferData: { connections: typeof buffers } = await bufferResponse.json()
      setBuffers(bufferData.connections)
      setCredentialsConfigured(data.credentialsConfigured !== false)
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])

  // Loaded on mount: this tab IS the tool list, so there is nothing to wait for
  // and nothing behind a dialog that could go stale unseen.
  useEffect(() => {
    void load()
  }, [load])

  if (failed) {
    return (
      <FieldGroup>
        <Field data-invalid>
          <FieldError>Gagal memuat daftar tool.</FieldError>
        </Field>
      </FieldGroup>
    )
  }

  if (engines === null) {
    return (
      <div className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
        <Spinner className="size-4" />
        Memuat…
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {canManage && <NewActionButton className="self-end" disabled={!credentialsConfigured} onClick={() => { setNewProviderId(''); setNewToolsAttempted(false); setNewToolsOpen(true) }}><PlusIcon data-icon="inline-start" />New Tools</NewActionButton>}
      <Dialog open={newToolsOpen} onOpenChange={setNewToolsOpen}><DialogContent><DialogHeader><DialogTitle>New Tools</DialogTitle><DialogDescription>Pilih tool yang ingin disambungkan.</DialogDescription></DialogHeader>
        <FieldGroup><Field className="settings-required" data-invalid={newToolsAttempted && !newProviderId}><FieldLabel>Tools</FieldLabel><Select value={newProviderId} onValueChange={setNewProviderId}><SelectTrigger aria-invalid={newToolsAttempted && !newProviderId}><SelectValue placeholder="Pilih Tools" /></SelectTrigger><SelectContent><SelectGroup>{engines.filter((engine) => engine.connectable).map((engine) => <SelectItem key={engine.id} value={engine.id} disabled={engine.id !== 'buffer' && engine.source !== null}>{engine.label}{engine.id !== 'buffer' && engine.source !== null ? ' — sudah terhubung' : ''}</SelectItem>)}</SelectGroup></SelectContent></Select>{newToolsAttempted && !newProviderId && <FieldError>Pilih Tools terlebih dahulu.</FieldError>}</Field></FieldGroup>
        <DialogFooter><Button variant="outline" onClick={() => setNewToolsOpen(false)}>Batal</Button><Button onClick={() => { setNewToolsAttempted(true); const selected = engines.find((engine) => engine.id === newProviderId); if (!selected) return; setNewToolsOpen(false); if (selected.id === 'buffer') { setEditingBuffer(undefined); setBufferDialog(true) } else if (selected.source === null) setDeviceProvider(selected) }}>Lanjut</Button></DialogFooter>
      </DialogContent></Dialog>
      {deviceProvider && <AutomateToolConnectDialog providerId={deviceProvider.id} label={deviceProvider.label} accountName={deviceProvider.accountName} open onOpenChange={(open) => { if (!open) setDeviceProvider(null) }} onConnected={() => { setDeviceProvider(null); void load() }} />}
      <AlertDialog open={archiveTarget !== null} onOpenChange={(open) => { if (!open && !archiving) setArchiveTarget(null) }}>
        <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Arsipkan {archiveTarget?.organizationName}?</AlertDialogTitle><AlertDialogDescription>Publikasi baru melalui koneksi ini dinonaktifkan. Key dan binding histori tetap tersimpan untuk recovery dan Sync.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={archiving}>Batal</AlertDialogCancel><Button disabled={archiving} onClick={async () => {
          if (!archiveTarget) return
          setArchiving(true)
          try { const res = await fetch(`${AUTOMATE_TOOLS_API}/buffer/connections/${archiveTarget.id}`, { method: 'PATCH' }); if (!res.ok) throw new Error('gagal'); setArchiveTarget(null); await load(); toast.success('Koneksi diarsipkan') } catch { toast.error('Koneksi gagal diarsipkan') } finally { setArchiving(false) }
        }}>Arsipkan</Button></AlertDialogFooter></AlertDialogContent>
      </AlertDialog>
      <AutomateToolApiKeyDialog key={editingBuffer?.id ?? 'new-buffer'} open={bufferDialog} onOpenChange={setBufferDialog} onConnected={() => void load()} connection={editingBuffer} />
      {!credentialsConfigured && (
        <Alert variant="destructive">
          <AlertTitle>Penyimpanan kunci belum siap</AlertTitle>
          <AlertDescription>
            CREDENTIALS_SECRET belum dikonfigurasi di server, jadi kunci tidak bisa disimpan.
            Tanpanya, password registry juga tidak bisa dibaca.
          </AlertDescription>
        </Alert>
      )}

      {engines.length === 0 ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        // `auto-fill` + `minmax` rather than a fixed column count: the cards keep
        // the example's max-w-xs width, and the grid adds a column only when one
        // actually fits. A fixed `xl:grid-cols-3` would leave dead space beside the
        // cards instead of letting them sit closer together.
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(20rem,1fr))]">
          {engines.filter((engine) => engine.id !== 'buffer').map((engine) => (
            <EngineCard
              key={engine.id}
              engine={engine}
              canSave={canManage && credentialsConfigured}
              onChanged={load}
            />
          ))}
          {buffers.map((connection) => <EngineCard
            key={connection.id}
            engine={{ id: 'buffer', label: 'Buffer', logo: '/platform/buffer.svg', platforms: ['threads', 'facebook'], source: 'app', updatedAt: null, accountName: connection.organizationName, connectable: true }}
            canSave={canManage && credentialsConfigured}
            onChanged={load}
            bufferConnection={{ archived: !!connection.archivedAt, onRotate: () => { setEditingBuffer(connection); setBufferDialog(true) }, onArchive: () => setArchiveTarget(connection) }}
          />)}
        </div>
      )}
    </div>
  )
}

/**
 * One tool.
 *
 * The status rows answer "is it configured, and where does the live key come
 * from" — never "what is the key". Nothing here can render key material, because
 * no route returns it (ADR-0035).
 */
function EngineCard({
  engine,
  canSave,
  onChanged,
  bufferConnection,
}: {
  engine: EngineStatus
  canSave: boolean
  onChanged: () => Promise<void>
  bufferConnection?: { archived: boolean; onRotate: () => void; onArchive: () => void }
}) {
  const [clearing, setClearing] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [bufferActionsOpen, setBufferActionsOpen] = useState(false)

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

  const status = bufferConnection?.archived ? { label: 'Diarsipkan', tone: 'disconnected' as const } : keyStatus(engine)

  return (
    <>
      {/* Composition lifted from @reui/c-card-14: gradient header over a striped
          row list. Same structure and class names — only the content differs.
          `max-w-xs` included: it is what gives the card the example's
          proportions, and a full-width card in a 3-column grid reads as a
          different component entirely. */}
      <Card className="mx-auto w-full max-w-xs overflow-hidden p-0">
        <CardContent className="flex flex-col items-center p-0">
          <div className="flex w-full flex-col items-center justify-center bg-linear-to-b from-fuchsia-50/80 to-transparent py-14 dark:from-fuchsia-950/40">
            <div className="relative mb-6">
              <div className="absolute inset-0 scale-150 rounded-full bg-fuchsia-400/10 blur-2xl" />
              {/* The vendor's own mark, not a generic link glyph. A symbol that
                  looks like every other tool says nothing about WHICH tool this
                  is, and this app already made that mistake once (see
                  CLAUDE.md, Logo platform). Served from public/ as a static asset
                  rather than object storage: it is UI furniture, not Content. */}
              <img
                src={engine.logo ?? '/platform/postnify.svg'}
                alt=""
                aria-hidden="true"
                className={cn('relative size-16', engine.id === 'buffer' && 'dark:invert')}
              />
            </div>
            <h3 className="text-foreground text-lg font-semibold">{engine.label}</h3>
            {/* The account name, READ-ONLY here. It is filled during the connect
                flow rather than typed here, so this line is a label and not an
                input: editing it in two places would let the card and the stored
                value disagree about what an operator just typed. */}
            <p className="px-8 text-center text-sm text-muted-foreground">
              {engine.accountName ?? 'Belum diisi'}
            </p>
          </div>

          {/* Status sits LAST, below the identity and the account name. It is the
              thing an operator looks up, not the thing they scan for.

              Inert once connected, but NOT `disabled`. shadcn's disabled style is
              `opacity-50`, which would dim the green into exactly the dark,
              dead-looking chip this state must not be — "connected" is the one
              thing here worth looking healthy. So it stays a real button with a
              no-op handler and `aria-disabled`, which keeps every colour intact.

              The click does nothing because `Click to connect` means "there is no
              key to publish with", and that stops being true once connected.
              Re-running the flow would mint a second credential for a tool that
              already has a working one; a key that later goes stale is recovered
              by clearing it here and connecting again. */}
          <div className="flex w-full flex-col items-center gap-2 px-4 pb-10">
            {engine.connectable && (
              <Button
                variant="outline"
                size="sm"
                aria-disabled={!canSave || (bufferConnection ? bufferConnection.archived : status.tone === 'connected')}
                aria-expanded={bufferConnection && !bufferConnection.archived && canSave ? bufferActionsOpen : undefined}
                // Kept enabled on purpose — see above. `cursor-not-allowed`
                // carries "this does nothing" without the opacity.
                className={cn(
                  'cursor-default',
                  (status.tone === 'connected' || !canSave) && 'hover:bg-transparent',
                  status.tone === 'connected' &&
                    'border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
                  status.tone === 'disconnected' &&
                    'border-destructive/40 bg-destructive/10 text-destructive',
                  status.tone === 'unconfigured' &&
                    'border-destructive/40 bg-destructive/10 text-destructive',
                )}
                onClick={() => {
                  if (!canSave) return
                  if (bufferConnection) {
                    if (!bufferConnection.archived) setBufferActionsOpen((open) => !open)
                    return
                  }
                  if (status.tone === 'connected') return
                  setConnecting(true)
                }}
              >
                {status.tone === 'connected' && <CheckIcon aria-hidden="true" />}
                {status.label}
              </Button>
            )}
            {!bufferConnection && engine.authMethod === 'api_key' && engine.source !== null && <Button variant="outline" size="sm" disabled={!canSave} onClick={() => setConnecting(true)}>Ubah API key</Button>}
          </div>

          {!bufferConnection && engine.source === 'app' && (
            <div className="flex w-full justify-center px-4 pb-6">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setConfirmClear(true)}
                disabled={clearing || !canSave}
              >
                {clearing ? 'Menghapus…' : 'Hapus kunci tersimpan'}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {bufferConnection && canSave && !bufferConnection.archived && <Dialog open={bufferActionsOpen} onOpenChange={setBufferActionsOpen}>
        <DialogContent><DialogHeader><DialogTitle>Kelola Buffer</DialogTitle><DialogDescription>{engine.accountName}</DialogDescription></DialogHeader>
          <div className="flex flex-col gap-2"><Button variant="outline" onClick={() => { setBufferActionsOpen(false); bufferConnection.onRotate() }}>Ganti API key</Button><Button variant="destructive" onClick={() => { setBufferActionsOpen(false); bufferConnection.onArchive() }}>Arsipkan</Button></div>
        </DialogContent>
      </Dialog>}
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

      {engine.authMethod === 'api_key' ? <AutomateToolApiKeyDialog open={connecting} onOpenChange={setConnecting} onConnected={() => { void onChanged() }} /> : <AutomateToolConnectDialog
        providerId={engine.id}
        label={engine.label}
        accountName={engine.accountName}
        open={connecting}
        onOpenChange={setConnecting}
        onConnected={() => {
          void onChanged()
        }}
      />}

    </>
  )
}

/**
 * What the status button says, and in what colour.
 *
 * Three states because two of them are genuinely different situations:
 * `unconfigured` has never had a key, while `disconnected` HAD one that is gone.
 * Both need the same click, but only one of them is a change from a working
 * state — and telling an operator "click to connect" for a tool that was working
 * yesterday hides that something was lost.
 *
 * `disconnected` is derived from the activity log rather than from the credential
 * row: clearing the key DELETES that row, so the one moment worth reporting is
 * exactly the moment there is nothing left to look at. The log survives it.
 *
 * It does NOT mean the tool is broken. That is a per-Akun fact, only knowable by
 * running "Periksa Koneksi" — claiming it here would be a guess.
 */
function keyStatus(engine: EngineStatus): {
  label: string
  tone: 'connected' | 'disconnected' | 'unconfigured'
} {
  if (engine.source !== null) return { label: 'Connected', tone: 'connected' }
  const wasCleared = engine.lastActivityVerb === 'disconnected'
  return wasCleared
    ? { label: 'Disconnected', tone: 'disconnected' }
    : { label: 'Click to connect', tone: 'unconfigured' }
}