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
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

export interface CollectionValues {
  id: string
  name: string
  captionTemplate: string
  notes: string | null
  status: string
}

export function CollectionSettings({ collection }: { collection: CollectionValues }) {
  const router = useRouter()
  const [name, setName] = useState(collection.name)
  const [captionTemplate, setCaptionTemplate] = useState(collection.captionTemplate)
  const [notes, setNotes] = useState(collection.notes ?? '')
  const [saving, setSaving] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)

  const patch = async (body: Record<string, unknown>, successMessage: string) => {
    setSaving(true)
    try {
      const res = await fetch(`/api/collections/${collection.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!res.ok) {
        toast.error('Gagal menyimpan')
        return
      }
      toast.success(successMessage)
      router.refresh()
    } finally {
      setSaving(false)
    }
  }

  const toggleStatus = () => {
    const next = collection.status === 'active' ? 'paused' : 'active'
    patch({ status: next }, next === 'active' ? 'Koleksi diaktifkan' : 'Koleksi di-pause')
  }

  const handleDelete = async () => {
    setConfirmOpen(false)
    await fetch(`/api/collections/${collection.id}`, { method: 'DELETE' })
    router.push('/collections')
    router.refresh()
  }

  return (
    <div className="flex flex-col gap-4 rounded-lg border p-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="name">Nama koleksi</Label>
        <Input id="name" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="caption">Caption template</Label>
        <Textarea id="caption" value={captionTemplate} onChange={(e) => setCaptionTemplate(e.target.value)} />
        <p className="text-xs text-muted-foreground">Gunakan {'{link}'} sebagai posisi link affiliate.</p>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="notes">Catatan</Label>
        <Textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={saving || !name.trim() || !captionTemplate.trim()}
          onClick={() => patch({ name, captionTemplate, notes }, 'Perubahan disimpan')}
        >
          Simpan Perubahan
        </Button>
        <Button variant="secondary" onClick={toggleStatus} disabled={saving}>
          {collection.status === 'active' ? 'Pause Koleksi' : 'Aktifkan Koleksi'}
        </Button>
        <Button variant="destructive" onClick={() => setConfirmOpen(true)} disabled={saving}>
          Hapus Koleksi
        </Button>
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus album ini?</AlertDialogTitle>
            <AlertDialogDescription>
              Foto-fotonya tetap aman di Gallery. Hanya albumnya yang dihapus.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete}>Hapus</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
