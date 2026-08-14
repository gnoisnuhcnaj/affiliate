'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'

export interface PhotoItem {
  id: string
  filename: string
  position: number
}

export function PhotoGrid({ collectionId, initialPhotos }: { collectionId: string; initialPhotos: PhotoItem[] }) {
  const router = useRouter()
  const [items, setItems] = useState(() => [...initialPhotos].sort((a, b) => a.position - b.position))
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [savingOrder, setSavingOrder] = useState(false)

  const persistOrder = async (ordered: PhotoItem[]) => {
    setSavingOrder(true)
    try {
      const res = await fetch(`/api/collections/${collectionId}/photos`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ photos: ordered.map((p, i) => ({ id: p.id, position: i })) }),
      })
      if (!res.ok) toast.error('Gagal menyimpan urutan')
    } finally {
      setSavingOrder(false)
    }
  }

  const handleDrop = (targetIndex: number) => {
    if (dragIndex === null || dragIndex === targetIndex) return
    const next = [...items]
    const [moved] = next.splice(dragIndex, 1)
    next.splice(targetIndex, 0, moved)
    setItems(next)
    setDragIndex(null)
    persistOrder(next)
  }

  const handleDelete = async (photoId: string) => {
    const res = await fetch(`/api/photos/${photoId}`, { method: 'DELETE' })
    if (!res.ok) {
      toast.error('Gagal menghapus foto')
      return
    }
    setItems((prev) => prev.filter((p) => p.id !== photoId))
    toast.success('Foto dihapus')
  }

  if (items.length === 0) {
    return <p className="text-sm text-muted-foreground">Belum ada foto. Upload dulu.</p>
  }

  return (
    <div>
      <p className="mb-2 text-xs text-muted-foreground">
        Drag untuk mengatur urutan carousel{savingOrder ? ' · menyimpan...' : ''}
      </p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
        {items.map((photo, index) => (
          <div
            key={photo.id}
            draggable
            onDragStart={() => setDragIndex(index)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => handleDrop(index)}
            className="group relative cursor-grab rounded-lg border bg-card p-1 active:cursor-grabbing"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/photos/${photo.filename}`} alt={`Foto ${index + 1}`} className="h-32 w-full rounded-md object-cover" />
            <span className="absolute left-2 top-2 rounded bg-background/80 px-1.5 text-xs font-medium">{index + 1}</span>
            <Button
              variant="destructive"
              size="sm"
              className="absolute bottom-2 right-2 opacity-0 transition-opacity group-hover:opacity-100"
              onClick={() => handleDelete(photo.id)}
            >
              Hapus
            </Button>
          </div>
        ))}
      </div>
    </div>
  )
}
