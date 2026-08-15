'use client'

import { useMemo, useState } from 'react'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

export interface GalleryPhoto {
  id: string
  filename: string
  affiliateLink: string
  productName: string
  brand: string
  picName: string
  uploadedAt: string
}

export function GalleryGrid({ initialPhotos }: { initialPhotos: GalleryPhoto[] }) {
  const router = useRouter()
  const [selected, setSelected] = useState<GalleryPhoto | null>(null)
  const [link, setLink] = useState('')
  const [productName, setProductName] = useState('')
  const [brand, setBrand] = useState('')
  const [picName, setPicName] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)

  const [search, setSearch] = useState('')
  const [brandFilter, setBrandFilter] = useState('all')
  const [picFilter, setPicFilter] = useState('all')

  const brandOptions = useMemo(
    () => [...new Set(initialPhotos.map((p) => p.brand).filter(Boolean))].sort(),
    [initialPhotos],
  )
  const picOptions = useMemo(
    () => [...new Set(initialPhotos.map((p) => p.picName).filter(Boolean))].sort(),
    [initialPhotos],
  )

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return initialPhotos.filter((p) => {
      const matchSearch = !q || p.productName.toLowerCase().includes(q)
      const matchBrand = brandFilter === 'all' || p.brand === brandFilter
      const matchPic = picFilter === 'all' || p.picName === picFilter
      return matchSearch && matchBrand && matchPic
    })
  }, [initialPhotos, search, brandFilter, picFilter])

  const hasFilter = search.trim() !== '' || brandFilter !== 'all' || picFilter !== 'all'

  const openPhoto = (photo: GalleryPhoto) => {
    setSelected(photo)
    setLink(photo.affiliateLink)
    setProductName(photo.productName)
    setBrand(photo.brand)
    setPicName(photo.picName)
  }

  const savePhoto = async () => {
    if (!selected) return
    setSaving(true)
    try {
      const res = await fetch(`/api/photos/${selected.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ affiliateLink: link, productName, brand, picName }),
      })
      if (!res.ok) {
        toast.error('Gagal menyimpan perubahan')
        return
      }
      toast.success('Perubahan disimpan')
      setSelected(null)
      router.refresh()
    } catch {
      toast.error('Gagal menyimpan perubahan')
    } finally {
      setSaving(false)
    }
  }

  const deletePhoto = async () => {
    setConfirmOpen(false)
    if (!selected) return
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
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari nama produk..."
          className="max-w-xs"
        />
        <Select value={brandFilter} onValueChange={setBrandFilter}>
          <SelectTrigger>
            <SelectValue placeholder="Brand" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Semua brand</SelectItem>
            {brandOptions.map((b) => (
              <SelectItem key={b} value={b}>
                {b}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={picFilter} onValueChange={setPicFilter}>
          <SelectTrigger>
            <SelectValue placeholder="PIC" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Semua PIC</SelectItem>
            {picOptions.map((p) => (
              <SelectItem key={p} value={p}>
                {p}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {hasFilter && (
          <Button
            variant="ghost"
            onClick={() => {
              setSearch('')
              setBrandFilter('all')
              setPicFilter('all')
            }}
          >
            Reset
          </Button>
        )}
        <span className="ml-auto text-sm text-muted-foreground">
          {filtered.length} dari {initialPhotos.length} foto
        </span>
      </div>

      {filtered.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Tidak ada foto yang cocok dengan filter.</p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {filtered.map((photo) => (
            <button
              key={photo.id}
              type="button"
              onClick={() => openPhoto(photo)}
              className="group relative overflow-hidden rounded-lg border bg-card text-left"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/photos/${photo.filename}`} alt="Foto produk" className="aspect-[4/5] w-full object-cover" />
              <span className="absolute inset-x-0 bottom-0 block bg-background/80 px-2 py-1">
                <span className="block truncate text-xs font-medium">{photo.productName}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {[photo.brand, photo.picName].filter(Boolean).join(' · ')}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}

      <Dialog open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Detail Foto</DialogTitle>
            <DialogDescription>Edit metadata foto atau hapus foto dari gallery.</DialogDescription>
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
              <div className="flex flex-col gap-2">
                <Label htmlFor="photo-product">Nama produk</Label>
                <Input id="photo-product" value={productName} onChange={(e) => setProductName(e.target.value)} />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="photo-brand">Brand</Label>
                <Input id="photo-brand" value={brand} onChange={(e) => setBrand(e.target.value)} />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="photo-pic">Nama PIC</Label>
                <Input id="photo-pic" value={picName} onChange={(e) => setPicName(e.target.value)} />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="destructive" onClick={() => setConfirmOpen(true)} disabled={saving}>
              Hapus
            </Button>
            <Button
              onClick={savePhoto}
              disabled={saving || !link.trim() || !productName.trim() || !brand.trim() || !picName.trim()}
            >
              {saving ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus foto ini?</AlertDialogTitle>
            <AlertDialogDescription>
              Foto akan dihapus dari gallery dan semua album.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={deletePhoto}>
              Hapus
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
