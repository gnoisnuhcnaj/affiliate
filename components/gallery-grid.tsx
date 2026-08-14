'use client'

import { useState } from 'react'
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
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export interface GalleryPhoto {
  id: string
  filename: string
  affiliateLink: string
  uploadedAt: string
}

export function GalleryGrid({ initialPhotos }: { initialPhotos: GalleryPhoto[] }) {
  const router = useRouter()
  const [selected, setSelected] = useState<GalleryPhoto | null>(null)
  const [link, setLink] = useState('')
  const [saving, setSaving] = useState(false)

  const openPhoto = (photo: GalleryPhoto) => {
    setSelected(photo)
    setLink(photo.affiliateLink)
  }

  const saveLink = async () => {
    if (!selected) return
    setSaving(true)
    try {
      const res = await fetch(`/api/photos/${selected.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ affiliateLink: link }),
      })
      if (!res.ok) {
        toast.error('Gagal menyimpan link')
        return
      }
      toast.success('Link disimpan')
      setSelected(null)
      router.refresh()
    } catch {
      toast.error('Gagal menyimpan link')
    } finally {
      setSaving(false)
    }
  }

  const deletePhoto = async () => {
    if (!selected) return
    if (!confirm('Hapus foto ini dari gallery dan semua album?')) return
    setSaving(true)
    try {
      const res = await fetch(`/api/photos/${selected.id}`, { method: 'DELETE' })
      if (!res.ok) {
        toast.error('Gagal menghapus foto')
        return
      }
      toast.success('Foto dihapus')
      setSelected(null)
      router.refresh()
    } catch {
      toast.error('Gagal menghapus foto')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
        {initialPhotos.map((photo) => (
          <button
            key={photo.id}
            type="button"
            onClick={() => openPhoto(photo)}
            className="group relative overflow-hidden rounded-lg border bg-card text-left"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/photos/${photo.filename}`} alt="Foto produk" className="aspect-[4/5] w-full object-cover" />
            <span className="absolute inset-x-0 bottom-0 truncate bg-background/80 px-2 py-1 text-xs text-muted-foreground">
              {photo.affiliateLink.replace(/^https?:\/\//, '')}
            </span>
          </button>
        ))}
      </div>

      <Dialog open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Detail Foto</DialogTitle>
            <DialogDescription>Edit affiliate link atau hapus foto dari gallery.</DialogDescription>
          </DialogHeader>
          {selected && (
            <div className="flex flex-col gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`/photos/${selected.filename}`}
                alt="Foto produk"
                className="mx-auto aspect-[4/5] max-h-80 rounded-lg object-cover"
              />
              <div className="flex flex-col gap-2">
                <Label htmlFor="photo-link">Affiliate link</Label>
                <Input id="photo-link" value={link} onChange={(e) => setLink(e.target.value)} />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="destructive" onClick={deletePhoto} disabled={saving}>
              Hapus
            </Button>
            <Button onClick={saveLink} disabled={saving || !link.trim()}>
              {saving ? 'Menyimpan...' : 'Simpan Link'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
