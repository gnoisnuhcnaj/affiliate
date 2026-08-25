'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { ImagePlus } from 'lucide-react'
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
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { NewContentDialog, type ContentData } from './new-content-dialog'
import { type ProductOption } from './product-multi-select'

const TYPE_LABELS: Record<string, string> = {
  single_photo: 'Single Photo',
  carousel: 'Carousel',
  reel: 'Reel',
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
}

/** Client-side panel so the library refetches after register/edit/delete without a page reload. */
export function ContentLibraryPanel() {
  const [items, setItems] = useState<ContentData[] | null>(null)
  const [products, setProducts] = useState<ProductOption[]>([])
  const [error, setError] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<ContentData | null>(null)
  const [pendingDelete, setPendingDelete] = useState<ContentData | null>(null)

  const load = useCallback(async () => {
    try {
      const [contentsRes, productsRes] = await Promise.all([fetch('/api/contents'), fetch('/api/products')])
      const contentsData = await contentsRes.json()
      const productsData = await productsRes.json()
      setItems((contentsData.contents ?? []) as ContentData[])
      setProducts(
        ((productsData.products ?? []) as Array<{ id: string; name: string; brand: string }>).map((p) => ({
          id: p.id,
          name: p.name,
          brand: p.brand,
        })),
      )
      setError(false)
    } catch {
      setError(true)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const confirmDelete = async () => {
    const target = pendingDelete
    setPendingDelete(null)
    if (!target) return
    try {
      const res = await fetch(`/api/contents/${target.id}`, { method: 'DELETE' })
      if (!res.ok) {
        toast.error('Gagal menghapus content')
        return
      }
      toast.success('Content dihapus beserta medianya')
      void load()
    } catch {
      toast.error('Gagal menghapus content')
    }
  }

  const productName = (id: string) => {
    const p = products.find((p) => p.id === id)
    return p ? `${p.brand} · ${p.name}` : id
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">
          Library aset siap publikasi. Registrasi otomatis mencatat PIC &amp; tanggal — dianggap selesai editing.
        </p>
        <Button
          onClick={() => {
            setEditing(null)
            setDialogOpen(true)
          }}
        >
          <ImagePlus className="mr-2 size-4" />
          + Register Content
        </Button>
      </div>

      {error && <p className="text-sm text-destructive">Gagal memuat daftar content.</p>}
      {!error && items === null && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4">
          <Skeleton className="h-64 w-full rounded-lg" />
          <Skeleton className="h-64 w-full rounded-lg" />
          <Skeleton className="h-64 w-full rounded-lg" />
        </div>
      )}
      {items !== null && items.length === 0 && (
        <p className="text-sm text-muted-foreground">Belum ada content terdaftar. Klik “+ Register Content” untuk yang pertama.</p>
      )}

      {items !== null && items.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4">
          {items.map((c) => {
            const cover = c.photoFilename ?? c.slideFilenames[0] ?? null
            return (
              <Card key={c.id} className="overflow-hidden py-0">
                <div className="flex h-40 items-center justify-center border-b bg-muted/40">
                  {c.type === 'reel' && c.videoFilename ? (
                    /* Streaming via proxy /videos dengan range seek; metadata-only agar ringan */
                    <video
                      src={`/videos/${c.videoFilename}`}
                      controls
                      preload="metadata"
                      className="size-full bg-black object-contain"
                    />
                  ) : cover ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img src={`/photos/${cover}`} alt={c.name} className="size-full object-cover" />
                  ) : (
                    <ImagePlus className="size-8 text-muted-foreground" />
                  )}
                </div>
                <CardContent className="flex flex-col gap-2 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <span className="line-clamp-2 text-sm font-medium leading-snug">{c.name}</span>
                    <Badge variant="outline" className="shrink-0">
                      {TYPE_LABELS[c.type] ?? c.type}
                      {c.type === 'carousel' && ` (${c.slideFilenames.length})`}
                    </Badge>
                  </div>
                  {c.productIds.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {c.productIds.map((id) => (
                        <Badge key={id} variant="secondary" className="max-w-full truncate font-normal">
                          {productName(id)}
                        </Badge>
                      ))}
                    </div>
                  )}
                  <p className="mt-auto text-xs text-muted-foreground">
                    PIC {c.picName ?? '—'} · {formatDate(c.createdAt)}
                  </p>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-1"
                      onClick={() => {
                        setEditing(c)
                        setDialogOpen(true)
                      }}
                    >
                      Edit
                    </Button>
                    <Button variant="destructive" size="sm" className="flex-1" onClick={() => setPendingDelete(c)}>
                      Hapus
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      <NewContentDialog
        content={editing}
        products={products}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onChanged={() => void load()}
      />

      <AlertDialog open={!!pendingDelete} onOpenChange={(open) => !open && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus Content?</AlertDialogTitle>
            <AlertDialogDescription>
              “{pendingDelete?.name}” akan dihapus permanen beserta file medianya dari storage. Kalau nanti sudah
              punya unggahan, penghapusan akan ditolak sampai unggahannya dihapus dulu.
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
