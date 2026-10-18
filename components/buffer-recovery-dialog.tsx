'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Field, FieldGroup, FieldLabel, FieldError } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import type { RecoveryCandidate } from '@/lib/buffer-recovery-types'

export function BufferRecoveryDialog({ queueId, onClose, onRecovered }: { queueId: string | null; onClose: () => void; onRecovered: () => void }) {
  const [data, setData] = useState<{ attemptToken: string; candidates: RecoveryCandidate[]; legacySnapshot: boolean } | null>(null)
  const [postId, setPostId] = useState<string | undefined>()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    if (!queueId) return
    setBusy(true); setError(null); setData(null); setPostId(undefined)
    try {
      const response = await fetch(`/api/auto-schedule/recovery/${encodeURIComponent(queueId)}`)
      const result = await response.json()
      if (!response.ok) { setError(result.error ?? 'Belum dapat mencari hasil'); return }
      setData(result)
    } catch { setError('Hasil Buffer tidak dapat diperiksa') } finally { setBusy(false) }
  }, [queueId])
  useEffect(() => { void load() }, [load])
  const confirm = async () => {
    if (!queueId || !postId || !data) { setError('Pilih postingan yang benar-benar merupakan hasil percobaan ini.'); return }
    setBusy(true)
    try {
      const response = await fetch(`/api/auto-schedule/recovery/${encodeURIComponent(queueId)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ postId, attemptToken: data.attemptToken }) })
      if (!response.ok) { setError('Hasil tidak dapat dikaitkan — muat ulang dan periksa target'); return }
      toast.success('Hasil publikasi disinkronkan, tanpa posting ulang'); onRecovered(); onClose()
    } catch { setError('Konfirmasi tidak dapat diselesaikan — periksa status sebelum mencoba lagi') } finally { setBusy(false) }
  }
  const selected = data?.candidates.find((candidate) => candidate.id === postId)
  return <Dialog open={queueId !== null} onOpenChange={(open) => !open && !busy && onClose()}><DialogContent className="sm:max-w-lg"><DialogHeader><DialogTitle>Cari hasil Buffer</DialogTitle><DialogDescription>Respons pengiriman mungkin terputus meskipun posting sukses. Pilih hasil yang benar; tindakan ini tidak membuat postingan baru.</DialogDescription></DialogHeader><FieldGroup>
    {busy && <p className="text-sm">Memeriksa hasil…</p>}
    {data && data.candidates.length === 0 && <FieldError>Belum ditemukan. Ini bukan bukti posting gagal; periksa lagi nanti, jangan kirim ulang.</FieldError>}
    {data && data.candidates.length > 0 && <Field><FieldLabel>Hasil percobaan</FieldLabel><Select value={postId} onValueChange={setPostId}><SelectTrigger className="w-full"><SelectValue placeholder="Pilih hasil yang sudah diperiksa" /></SelectTrigger><SelectContent>{data.candidates.map((candidate) => <SelectItem key={candidate.id} value={candidate.id}>{candidate.text.slice(0,70)} · {candidate.status}</SelectItem>)}</SelectContent></Select></Field>}
    {data?.legacySnapshot && <p className="text-sm text-muted-foreground">Percobaan lama belum memiliki snapshot; periksa caption, media, waktu, dan link secara langsung sebelum konfirmasi.</p>}
    {selected && <Field><FieldLabel>Pratinjau hasil</FieldLabel><p className="text-sm whitespace-pre-wrap">{selected.text}</p><p className="text-xs text-muted-foreground">{selected.createdAt} · {selected.assets.length} media</p>{selected.externalLink && <a className="text-sm underline" href={selected.externalLink} target="_blank" rel="noopener noreferrer">Buka postingan</a>}</Field>}
    {error && <FieldError>{error}</FieldError>}
  </FieldGroup><DialogFooter><Button variant="outline" disabled={busy} onClick={onClose}>Batal</Button><Button variant="outline" disabled={busy} onClick={() => void load()}>Periksa lagi</Button><Button disabled={busy} onClick={() => void confirm()}>Konfirmasi hasil ini</Button></DialogFooter></DialogContent></Dialog>
}
