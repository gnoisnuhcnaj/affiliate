'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { RefreshCw, Send } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { toast } from 'sonner'
import { isApiServable } from '@/lib/auto-schedule'
import { businessDateToday } from '@/lib/day-window'
import { ACCOUNTS_API, AUTO_SCHEDULE_API } from '@/lib/api-paths'
import { toAccountOptions, type PickerAccountOption } from '@/lib/account-options'

/**
 * Antrean Auto Schedule — the work a Content still owes to other platforms.
 *
 * A row here is a PROMISE, not a publication: the Unggahan only appears in
 * /uploaded once the engine reports the post is out and hands back its URL
 * (see CONTEXT.md and ADR-0021).
 */

interface QueueRowView {
  id: string
  contentId: string
  platform: string
  accountId: string
  caption: string
  scheduledFor: string
  status: string
  publishedUrl: string | null
  failureReason: string | null
}

interface BacklogEntry {
  contentId: string
  contentCode: string | null
}

/** One row of the backlog fill form: which Content, and its TikTok upload. */
interface BacklogDraft {
  contentId: string
  accountId: string
  link: string
  uploadedAt: string
}

const STATUS_LABELS: Record<string, string> = {
  pending: 'Menunggu',
  progress: 'Dikirim',
  completed: 'Tayang',
  failed: 'Gagal',
}

const STATUS_VARIANTS: Record<string, 'secondary' | 'outline' | 'default' | 'destructive'> = {
  pending: 'secondary',
  progress: 'outline',
  completed: 'default',
  failed: 'destructive',
}

export function AutoSchedulePanel() {
  const router = useRouter()
  const [rows, setRows] = useState<QueueRowView[] | null>(null)
  const [backlog, setBacklog] = useState<BacklogEntry[]>([])
  const [error, setError] = useState(false)
  const [engineConfigured, setEngineConfigured] = useState(true)
  const [busy, setBusy] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  const load = useCallback(async () => {
    try {
      const res = await fetch(AUTO_SCHEDULE_API)
      if (!res.ok) throw new Error('gagal')
      const data = (await res.json()) as {
        rows?: QueueRowView[]
        backlog?: BacklogEntry[]
        engineConfigured?: boolean
      }
      setRows(data.rows ?? [])
      setBacklog(data.backlog ?? [])
      setEngineConfigured(data.engineConfigured ?? true)
      setError(false)
    } catch {
      setError(true)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const approvable = useMemo(
    () => (rows ?? []).filter((r) => r.status === 'pending' || r.status === 'failed'),
    [rows],
  )
  const allApprovableSelected =
    approvable.length > 0 && approvable.every((r) => selectedIds.has(r.id))

  const toggleSelectAll = () => {
    setSelectedIds(allApprovableSelected ? new Set() : new Set(approvable.map((r) => r.id)))
  }

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  /** TikTok Akun offered when filling the backlog. */
  const [tiktokAccounts, setTiktokAccounts] = useState<PickerAccountOption[]>([])

  // Needed only for the backlog form; fetched once, like the Quick Report form
  // does, so the box can offer an account without a round trip per click.
  // Declared AFTER the state it writes to — the linter rejects the reverse.
  useEffect(() => {
    fetch(ACCOUNTS_API)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => setTiktokAccounts(toAccountOptions((data?.accounts ?? []) as [], ['tiktok'])))
      .catch(() => {})
  }, [])
  /** The backlog entry currently being filled in. */
  const [backlogDraft, setBacklogDraft] = useState<BacklogDraft | null>(null)
  const [backlogAttempted, setBacklogAttempted] = useState(false)

  /** Row being closed by hand — platforms no engine can post (ADR-0022). */
  const [manualRow, setManualRow] = useState<QueueRowView | null>(null)
  const [manualLink, setManualLink] = useState('')
  const [manualAttempted, setManualAttempted] = useState(false)

  /** Local edits, keyed by row id, flushed on blur or Enter. */
  const [drafts, setDrafts] = useState<Record<string, { caption?: string; scheduledFor?: string }>>({})

  const commitDraft = async (id: string) => {
    const draft = drafts[id]
    if (!draft) return
    setBusy(true)
    try {
      const res = await fetch(`${AUTO_SCHEDULE_API}/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      })
      if (!res.ok) {
        toast.error('Gagal menyimpan perubahan')
        return
      }
      setDrafts((prev) => {
        const next = { ...prev }
        delete next[id]
        return next
      })
      await load()
    } catch {
      toast.error('Gagal menyimpan perubahan')
    } finally {
      setBusy(false)
    }
  }

  const approve = async (ids: string[]) => {
    if (ids.length === 0) return
    setBusy(true)
    try {
      const res = await fetch(`${AUTO_SCHEDULE_API}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      })
      const data = (await res.json().catch(() => null)) as
        | { results?: Array<{ id: string; status: string; failureReason: string | null }>; error?: string }
        | null
      if (!res.ok) {
        toast.error(data?.error ?? 'Gagal mengirim ke mesin posting')
        return
      }
      const failed = (data?.results ?? []).filter((r) => r.status === 'failed')
      if (failed.length > 0) {
        toast.error(`${failed.length} baris gagal dikirim`)
      } else {
        toast.success(`${ids.length} baris dikirim`)
      }
      setSelectedIds(new Set())
      await load()
    } catch {
      toast.error('Gagal mengirim ke mesin posting')
    } finally {
      setBusy(false)
    }
  }

  const submitBacklog = async () => {
    // Repo rule: the button stays enabled; clicking reveals what is missing.
    setBacklogAttempted(true)
    if (!backlogDraft) return
    if (!backlogDraft.accountId || !backlogDraft.link.trim()) return
    setBusy(true)
    try {
      const res = await fetch(`${AUTO_SCHEDULE_API}/backfill-tiktok`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contentId: backlogDraft.contentId,
          accountId: backlogDraft.accountId,
          link: backlogDraft.link.trim(),
          uploadedAt: backlogDraft.uploadedAt,
        }),
      })
      const data = (await res.json().catch(() => null)) as { error?: string } | null
      if (!res.ok) {
        toast.error(data?.error ?? 'Gagal mencatat unggahan TikTok')
        return
      }
      toast.success('Unggahan TikTok tercatat')
      setBacklogDraft(null)
      setBacklogAttempted(false)
      await load()
      router.refresh()
    } catch {
      toast.error('Gagal mencatat unggahan TikTok')
    } finally {
      setBusy(false)
    }
  }

  const submitManual = async () => {
    // Repo rule: the button is never disabled by an empty field. Clicking marks
    // the attempt, then the field says what is missing.
    setManualAttempted(true)
    if (!manualRow || !manualLink.trim()) return
    setBusy(true)
    try {
      const res = await fetch(`${AUTO_SCHEDULE_API}/report-manual`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: manualRow.id, link: manualLink.trim() }),
      })
      const data = (await res.json().catch(() => null)) as { error?: string } | null
      if (!res.ok) {
        toast.error(data?.error ?? 'Gagal mencatat unggahan')
        return
      }
      toast.success('Unggahan tercatat')
      setManualRow(null)
      setManualLink('')
      setManualAttempted(false)
      await load()
      router.refresh()
    } catch {
      toast.error('Gagal mencatat unggahan')
    } finally {
      setBusy(false)
    }
  }

  const sync = async () => {
    setBusy(true)
    try {
      const res = await fetch(`${AUTO_SCHEDULE_API}/approve`, { method: 'PATCH' })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null
        toast.error(data?.error ?? 'Gagal memeriksa status')
        return
      }
      const data = (await res.json()) as { results?: Array<{ status: string }> }
      const done = (data.results ?? []).filter((r) => r.status === 'completed').length
      if (done > 0) toast.success(`${done} unggahan tercatat`)
      await load()
      router.refresh()
    } catch {
      toast.error('Gagal memeriksa status')
    } finally {
      setBusy(false)
    }
  }

  const refresh = async () => {
    setBusy(true)
    try {
      const res = await fetch(`${AUTO_SCHEDULE_API}/refresh`, { method: 'POST' })
      if (!res.ok) {
        toast.error('Gagal membangun ulang antrean')
        return
      }
      await load()
    } catch {
      toast.error('Gagal membangun ulang antrean')
    } finally {
      setBusy(false)
    }
  }

  if (error) {
    return <p className="text-sm text-destructive">Gagal memuat antrean Auto Schedule.</p>
  }

  if (rows === null) {
    return <p className="text-sm text-muted-foreground">Memuat antrean...</p>
  }

  return (
    <div className="flex flex-col gap-4">
      {!engineConfigured && (
        <p className="text-sm text-muted-foreground">
          Mesin posting belum dikonfigurasi (POSTNIFY_API_KEY). Antrean tetap bisa dilihat,
          tetapi belum bisa dikirim.
        </p>
      )}

      {backlog.length > 0 && (
        <div className="rounded-md border border-dashed p-3">
          <p className="text-sm font-medium">
            {backlog.length} Content belum punya unggahan TikTok
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Auto Schedule menyalin DARI unggahan TikTok, jadi Content ini belum bisa
            disalin. Yang belum pernah diunggah pun tampak di sini — keduanya tak bisa
            dibedakan dari dalam sistem.
          </p>
          <ul className="mt-2 flex flex-col gap-1">
            {backlog.map((b) => (
              <li key={b.contentId} className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs">{b.contentCode ?? b.contentId}</span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    setBacklogDraft({
                      contentId: b.contentId,
                      accountId: tiktokAccounts[0]?.id ?? '',
                      link: '',
                      uploadedAt: businessDateToday(),
                    })
                    setBacklogAttempted(false)
                  }}
                >
                  Isi Link TikTok
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          onClick={() => void approve([...selectedIds])}
          disabled={busy || selectedIds.size === 0 || !engineConfigured}
        >
          <Send />
          Setujui{selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
        </Button>
        <Button variant="outline" onClick={() => void sync()} disabled={busy || !engineConfigured}>
          <RefreshCw />
          Periksa Status
        </Button>
        <Button variant="ghost" onClick={() => void refresh()} disabled={busy}>
          Bangun Ulang Antrean
        </Button>
      </div>

      <div className="rounded-md border overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-0">
                <Checkbox
                  checked={allApprovableSelected}
                  onCheckedChange={toggleSelectAll}
                  aria-label="Pilih semua yang bisa disetujui"
                  disabled={approvable.length === 0}
                />
              </TableHead>
              <TableHead>Platform</TableHead>
              <TableHead>Caption</TableHead>
              <TableHead>Tanggal</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-0"><span className="sr-only">Aksi</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              // Approvable only when an engine can actually post this platform.
              // Shopee rows show up in the queue but have no engine yet (ADR-0022),
              // so they are offered a manual-report path instead of a button that
              // would only fail.
              const rowServable = isApiServable(row.platform)
              const canApprove =
                (row.status === 'pending' || row.status === 'failed') && rowServable
              return (
                <TableRow key={row.id}>
                  <TableCell className="w-0">
                    <Checkbox
                      checked={selectedIds.has(row.id)}
                      onCheckedChange={() => toggleOne(row.id)}
                      disabled={!canApprove}
                      aria-label={`Pilih ${row.platform}`}
                    />
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{row.platform}</Badge>
                  </TableCell>
                  <TableCell className="max-w-md">
                    <Input
                      defaultValue={row.caption}
                      disabled={!canApprove || busy}
                      className="h-8 text-sm"
                      aria-label={`Caption ${row.platform}`}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [row.id]: { ...prev[row.id], caption: e.target.value },
                        }))
                      }
                      onBlur={() => void commitDraft(row.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void commitDraft(row.id)
                      }}
                    />
                    {row.failureReason && (
                      <p className="mt-1 text-xs text-destructive">{row.failureReason}</p>
                    )}
                    {!rowServable && canApprove === false && (row.status === 'pending' || row.status === 'failed') && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        Belum ada mesin untuk platform ini — unggah manual lalu laporkan.
                      </p>
                    )}
                    {row.publishedUrl && (
                      <a
                        href={row.publishedUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-1 block truncate text-xs text-primary underline-offset-2 hover:underline"
                      >
                        {row.publishedUrl}
                      </a>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <Input
                      type="date"
                      defaultValue={row.scheduledFor}
                      disabled={!canApprove || busy}
                      className="h-8 w-36 text-sm"
                      aria-label={`Tanggal ${row.platform}`}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [row.id]: { ...prev[row.id], scheduledFor: e.target.value },
                        }))
                      }
                      onBlur={() => void commitDraft(row.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void commitDraft(row.id)
                      }}
                    />
                  </TableCell>
                  <TableCell>
                    <Badge variant={STATUS_VARIANTS[row.status] ?? 'secondary'}>
                      {STATUS_LABELS[row.status] ?? row.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="w-0">
                    {canApprove && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy || !engineConfigured}
                        onClick={() => void approve([row.id])}
                      >
                        Setujui
                      </Button>
                    )}
                    {/* Rows no engine can post still need a way to be closed
                        off: staff upload by hand, then record it here. Without
                        this the row would sit in the queue forever with no
                        route to completion. */}
                    {/* Also offered on completed rows: a mistyped link has no
                        other way to be fixed, since nothing else edits a
                        finished row. Resubmitting corrects it in place. */}
                    {!rowServable && row.status !== 'progress' && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() => {
                          setManualRow(row)
                          setManualLink(row.publishedUrl ?? '')
                          setManualAttempted(false)
                        }}
                      >
                        {row.status === 'completed' ? 'Perbaiki Link' : 'Laporkan Manual'}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              )
            })}

            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="py-8 text-center">
                  <p className="text-sm text-muted-foreground">
                    Tidak ada yang perlu disalin sekarang.
                  </p>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {/* Fill in the TikTok upload an old Content is missing. Without this the
          backlog could only ever be read, never cleared. */}
      <Dialog open={backlogDraft !== null} onOpenChange={(open) => !open && setBacklogDraft(null)}>
        <DialogContent>
          <DialogTitle>Isi unggahan TikTok</DialogTitle>
          <DialogDescription>
            Catat unggahan TikTok Content ini supaya bisa disalin ke platform lain.
          </DialogDescription>
          <FieldGroup>
            <Field data-invalid={(backlogAttempted && !backlogDraft?.accountId) || undefined}>
              <FieldLabel>Akun TikTok</FieldLabel>
              <Select
                value={backlogDraft?.accountId || undefined}
                onValueChange={(v) =>
                  setBacklogDraft((d) => (d ? { ...d, accountId: v } : d))
                }
              >
                <SelectTrigger
                  className="w-full"
                  aria-invalid={(backlogAttempted && !backlogDraft?.accountId) || undefined}
                >
                  <SelectValue placeholder="Pilih akun TikTok" />
                </SelectTrigger>
                <SelectContent>
                  {tiktokAccounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {backlogAttempted && !backlogDraft?.accountId && (
                <FieldError>Akun TikTok wajib dipilih.</FieldError>
              )}
            </Field>

            <Field data-invalid={(backlogAttempted && !backlogDraft?.link.trim()) || undefined}>
              <FieldLabel htmlFor="backfill-link">Link TikTok</FieldLabel>
              <Input
                id="backfill-link"
                value={backlogDraft?.link ?? ''}
                onChange={(e) =>
                  setBacklogDraft((d) => (d ? { ...d, link: e.target.value } : d))
                }
                placeholder="Tempel URL postingan TikTok..."
                aria-invalid={(backlogAttempted && !backlogDraft?.link.trim()) || undefined}
              />
              {backlogAttempted && !backlogDraft?.link.trim() && (
                <FieldError>Link TikTok wajib diisi.</FieldError>
              )}
            </Field>

            <Field>
              <FieldLabel htmlFor="backfill-date">Tanggal upload</FieldLabel>
              <Input
                id="backfill-date"
                type="date"
                value={backlogDraft?.uploadedAt ?? ''}
                onChange={(e) =>
                  setBacklogDraft((d) => (d ? { ...d, uploadedAt: e.target.value } : d))
                }
              />
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBacklogDraft(null)} disabled={busy}>
              Batal
            </Button>
            <Button onClick={() => void submitBacklog()} disabled={busy}>
              {busy ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Close a row by hand. Needed because some platforms have no engine yet
          — without it those rows would sit in the queue with no route to
          completion. */}
      <Dialog open={manualRow !== null} onOpenChange={(open) => !open && setManualRow(null)}>
        <DialogContent>
          <DialogTitle>Laporkan unggahan manual</DialogTitle>
          <DialogDescription>
            Platform ini belum bisa diposting otomatis. Unggah manual, lalu tempel link
            hasilnya di sini.
          </DialogDescription>
          <FieldGroup>
            <Field data-invalid={(manualAttempted && !manualLink.trim()) || undefined}>
              <FieldLabel htmlFor="manual-link">Link unggahan</FieldLabel>
              <Input
                id="manual-link"
                value={manualLink}
                onChange={(e) => setManualLink(e.target.value)}
                placeholder="Tempel URL postingan..."
                aria-invalid={(manualAttempted && !manualLink.trim()) || undefined}
              />
              {manualAttempted && !manualLink.trim() && (
                <FieldError>Link unggahan wajib diisi.</FieldError>
              )}
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button variant="outline" onClick={() => setManualRow(null)} disabled={busy}>
              Batal
            </Button>
            <Button onClick={() => void submitManual()} disabled={busy}>
              {busy ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
