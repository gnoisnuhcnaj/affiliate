'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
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
import { Textarea } from '@/components/ui/textarea'

interface DeleteInfo {
  linkCount: number
}

export function AffiliateAccountActions({
  accountId,
  status,
  notes,
  onChanged,
}: {
  accountId: string
  status: string
  notes: string | null
  onChanged?: () => void
}) {
  const router = useRouter()
  const [saving, setSaving] = useState(false)
  const [editingNotes, setEditingNotes] = useState(false)
  const [notesDraft, setNotesDraft] = useState(notes ?? '')
  const [pendingDelete, setPendingDelete] = useState<DeleteInfo | null>(null)

  const patch = async (body: Record<string, unknown>, successMessage: string) => {
    setSaving(true)
    try {
      const res = await fetch(`/api/affiliate-accounts/${accountId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!res.ok) {
        toast.error('Gagal menyimpan')
        return
      }
      toast.success(successMessage)
      onChanged?.()
      router.refresh()
    } catch {
      toast.error('Gagal menyimpan')
    } finally {
      setSaving(false)
    }
  }

  const toggleStatus = () => {
    const next = status === 'active' ? 'paused' : 'active'
    void patch({ status: next }, next === 'active' ? 'Akun diaktifkan' : 'Akun di-pause')
  }

  const saveNotes = () => {
    setEditingNotes(false)
    if ((notes ?? '') === notesDraft.trim()) return
    void patch({ notes: notesDraft.trim() }, 'Catatan disimpan')
  }

  /** Ask the API for the current link count right before confirming, so the dialog is accurate. */
  const requestDelete = async () => {
    try {
      const res = await fetch('/api/affiliate-accounts')
      const data = await res.json()
      const account = (data.accounts as Array<{ id: string; linkCount: number }>).find((a) => a.id === accountId)
      setPendingDelete({ linkCount: account?.linkCount ?? 0 })
    } catch {
      setPendingDelete({ linkCount: 0 })
    }
  }

  const confirmDelete = async () => {
    setPendingDelete(null)
    setSaving(true)
    try {
      const res = await fetch(`/api/affiliate-accounts/${accountId}`, { method: 'DELETE' })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Gagal menghapus akun')
        return
      }
      toast.success(
        data.deletedLinkCount > 0
          ? `Akun dihapus beserta ${data.deletedLinkCount} link afiliasi produk`
          : 'Akun affiliate dihapus',
      )
      onChanged?.()
      router.refresh()
    } catch {
      toast.error('Gagal menghapus akun')
    } finally {
      setSaving(false)
    }
  }

  if (editingNotes) {
    return (
      <div className="mt-4 flex flex-col gap-2">
        <Textarea
          value={notesDraft}
          onChange={(e) => setNotesDraft(e.target.value)}
          placeholder="Catatan (mis. nama toko, keterangan program)"
          rows={2}
        />
        <div className="flex gap-2">
          <Button variant="secondary" onClick={saveNotes} disabled={saving}>
            Simpan catatan
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setEditingNotes(false)
              setNotesDraft(notes ?? '')
            }}
          >
            Batal
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="mt-4 flex flex-col gap-2">
      {(notesDraft ?? '').trim() && <p className="text-xs text-muted-foreground">{notesDraft}</p>}
      <div className="flex gap-2">
        <Button variant="secondary" onClick={toggleStatus} disabled={saving}>
          {status === 'active' ? 'Pause' : 'Aktifkan'}
        </Button>
        <Button variant="ghost" onClick={() => setEditingNotes(true)}>
          Catatan
        </Button>
        <Button variant="destructive" className="ml-auto" disabled={saving} onClick={() => void requestDelete()}>
          Hapus
        </Button>
      </div>
      <AlertDialog open={!!pendingDelete} onOpenChange={(open) => !open && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus Akun Affiliate?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete && pendingDelete.linkCount > 0
                ? `Akun ini memegang ${pendingDelete.linkCount} link afiliasi produk. Semua link itu ikut terhapus dan produk terkait kembali memakai link katalog langsung.`
                : 'Akun ini tidak memegang link afiliasi produk apa pun.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmDelete()}>Hapus</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
