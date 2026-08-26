'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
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
import { Input } from '@/components/ui/input'

export interface PickerPhoto {
  id: string
  filename: string
  /** Server-built haystack: judul + every featured product's brand & name. */
  searchText: string
}

export function GalleryPicker({
  collectionId,
  allPhotos,
  alreadyInAlbum,
}: {
  collectionId: string
  allPhotos: PickerPhoto[]
  alreadyInAlbum: string[]
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [saving, setSaving] = useState(false)

  const inAlbum = new Set(alreadyInAlbum)
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return allPhotos.filter((p) => !inAlbum.has(p.id) && (q === '' || p.searchText.toLowerCase().includes(q)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allPhotos, search, alreadyInAlbum])

  const toggle = (id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const handleAdd = async () => {
    setSaving(true)
    try {
      const res = await fetch(`/api/collections/${collectionId}/photos`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ photoIds: selected }),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Gagal menambahkan foto')
        return
      }
      toast.success(`${data.added} foto ditambahkan ke album`)
      setOpen(false)
      setSelected([])
      setSearch('')
      router.refresh()
    } catch {
      toast.error('Gagal menambahkan foto')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>+ Tambah dari Content</Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Tambah dari Content</DialogTitle>
          <DialogDescription>Pilih foto yang sudah ada di gallery untuk masuk album ini.</DialogDescription>
        </DialogHeader>
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari berdasarkan produk atau judul..." />
        {visible.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Tidak ada foto yang cocok{inAlbum.size > 0 ? ' (foto yang sudah ada di album tidak ditampilkan)' : ''}.
          </p>
        ) : (
          <div className="grid max-h-96 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
            {visible.map((photo) => {
              const checked = selected.includes(photo.id)
              return (
                <button
                  key={photo.id}
                  type="button"
                  onClick={() => toggle(photo.id)}
                  className={`relative overflow-hidden rounded-lg border-2 ${checked ? 'border-primary' : 'border-transparent'}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/photos/${photo.filename}`} alt="Foto produk" className="aspect-[4/5] w-full object-cover" />
                  {checked && <span className="absolute right-1 top-1 rounded bg-primary px-1.5 text-xs font-semibold text-primary-foreground">✓</span>}
                </button>
              )
            })}
          </div>
        )}
        <DialogFooter>
          <Button onClick={handleAdd} disabled={saving || selected.length === 0}>
            {saving ? 'Menambahkan...' : `Tambahkan ${selected.length} Foto`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
