'use client'

import { useEffect, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { toast } from 'sonner'
import { AUTO_SCHEDULE_API } from '@/lib/api-paths'

/**
 * Record — or correct — an upload done by hand.
 *
 * One component for both states, because a mistyped link usually means the date
 * or caption needs fixing too. Correcting updates the existing Unggahan rather
 * than adding a second publication for one piece of work.
 *
 * Validation follows the repo rule: the button is never disabled for an empty
 * form. Clicking marks `attempted` and shows a FieldError per missing field.
 */

export interface ManualTarget {
  rowId: string
  platform: string
  publishedUrl: string | null
}

interface MemberOption {
  id: string
  name: string
  type: string
}

export function AutoScheduleManualDialog({
  target,
  onClose,
  onSaved,
}: {
  target: ManualTarget | null
  onClose: () => void
  onSaved: () => void
}) {
  const [link, setLink] = useState('')
  const [uploadedAt, setUploadedAt] = useState('')
  const [caption, setCaption] = useState('')
  const [music, setMusic] = useState('')
  const [notes, setNotes] = useState('')
  const [picMemberId, setPicMemberId] = useState('')
  const [members, setMembers] = useState<MemberOption[]>([])
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)

  // Re-seed when a DIFFERENT row opens, or a re-open would show the previous
  // row's values — the same seeding rule the product drawer uses.
  useEffect(() => {
    if (!target) return
    setLink(target.publishedUrl ?? '')
    setUploadedAt('')
    setCaption('')
    setMusic('')
    setNotes('')
    setPicMemberId('')
    setAttempted(false)
  }, [target])

  useEffect(() => {
    if (!target) return
    void (async () => {
      try {
        const res = await fetch('/api/team')
        if (!res.ok) return
        const data = (await res.json()) as { members?: Array<{ id: string; name: string; type: string; status: string }> }
        setMembers(
          (data.members ?? [])
            .filter((m) => m.status === 'active')
            .map((m) => ({ id: m.id, name: m.name, type: m.type })),
        )
      } catch {
        // The PIC list is an aid, not a gate: a failed fetch leaves it empty
        // rather than blocking the report.
      }
    })()
  }, [target])

  // Date is optional: `recordManual` falls back to the row's own schedule date,
  // so blocking on it here would forbid a path the rules deliberately allow.
  const filled = { link: link.trim().length > 0 }

  const save = async () => {
    if (!target) return
    if (!filled.link) {
      setAttempted(true)
      return
    }
    setSaving(true)
    try {
      const res = await fetch(`${AUTO_SCHEDULE_API}/report-manual`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          id: target.rowId,
          link: link.trim(),
          // Empty means "not supplied" — the rules fall back to the row's date.
          uploadedAt: uploadedAt.trim() || undefined,
          caption: caption.trim() || undefined,
          music: music.trim() || undefined,
          notes: notes.trim() || undefined,
          picMemberId: picMemberId || undefined,
        }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null
        toast.error(data?.error ?? 'Gagal mencatat unggahan')
        return
      }
      onSaved()
    } catch {
      toast.error('Gagal mencatat unggahan')
    } finally {
      setSaving(false)
    }
  }

  const correcting = target?.publishedUrl != null

  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle>
          {correcting ? 'Perbaiki Unggahan' : 'Laporkan Manual'} — {target?.platform}
        </DialogTitle>
        <DialogDescription>
          {correcting
            ? 'Unggahan yang sudah tercatat akan diperbaiki di tempat, bukan ditambah baru.'
            : 'Catat hasil unggahan yang kamu kerjakan sendiri. Baris langsung selesai dan Unggahannya muncul di /uploaded.'}
        </DialogDescription>

        <FieldGroup>
          <Field data-invalid={attempted && !filled.link}>
            <FieldLabel>Link unggahan</FieldLabel>
            <Input
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="https://..."
              aria-invalid={attempted && !filled.link}
              id="manual-link"
            />
            {attempted && !filled.link && <FieldError>Link unggahan wajib diisi</FieldError>}
          </Field>

          <Field>
            <FieldLabel>Tanggal tayang</FieldLabel>
            <Input type="date" value={uploadedAt} onChange={(e) => setUploadedAt(e.target.value)} />
          </Field>

          <Field>
            <FieldLabel>Caption</FieldLabel>
            <Textarea value={caption} onChange={(e) => setCaption(e.target.value)} rows={3} />
          </Field>

          <Field>
            <FieldLabel>PIC</FieldLabel>
            <Select value={picMemberId || undefined} onValueChange={setPicMemberId}>
              <SelectTrigger>
                <SelectValue placeholder="Pilih PIC" />
              </SelectTrigger>
              <SelectContent>
                {members.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <Field>
            <FieldLabel>Musik</FieldLabel>
            <Input value={music} onChange={(e) => setMusic(e.target.value)} />
          </Field>

          <Field>
            <FieldLabel>Catatan</FieldLabel>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
          </Field>
        </FieldGroup>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button onClick={() => void save()} disabled={saving}>
            Simpan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
