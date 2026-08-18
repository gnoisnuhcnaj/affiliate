'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Download } from 'lucide-react'
import { motion } from 'motion/react'
import { toast } from 'sonner'
import { Autocomplete } from '@/components/autocomplete-combobox'
import { InView } from '@/components/core/in-view'
import { type UploadableProduct } from '@/components/gallery-upload-sheet'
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
import { downloadPhotoFilename } from '@/lib/photos'

export interface GalleryPhoto {
  id: string
  filename: string
  affiliateLink: string
  productName: string
  brand: string
  picName: string
  productId: string | null
  uploadedAt: string
}

export function GalleryGrid({ initialPhotos, products }: { initialPhotos: GalleryPhoto[]; products: UploadableProduct[] }) {
  const router = useRouter()
  const [selected, setSelected] = useState<GalleryPhoto | null>(null)
  const [editBrand, setEditBrand] = useState<string | null>(null)
  const [editProductName, setEditProductName] = useState<string | null>(null)
  const [editPicName, setEditPicName] = useState<string | null>(null)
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
    setEditBrand(photo.brand || null)
    setEditProductName(photo.productId ? photo.productName : null)
    setEditPicName(photo.picName || null)
  }

  // Cascade: the product selected in the edit dialog (brand → product).
  const editBrandProducts = useMemo(
    () => (editBrand ? products.filter((p) => p.brand === editBrand) : []),
    [products, editBrand],
  )
  const editSelectedProduct = editBrandProducts.find((p) => p.name === editProductName) ?? null

  const savePhoto = async () => {
    if (!selected || !editSelectedProduct || !editPicName) return
    setSaving(true)
    try {
      const res = await fetch(`/api/photos/${selected.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ productId: editSelectedProduct.id, picName: editPicName.trim() }),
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
        <InView
          viewOptions={{ once: true, margin: '0px 0px -80px 0px' }}
          variants={{
            hidden: { opacity: 0 },
            visible: { opacity: 1, transition: { staggerChildren: 0.06 } },
          }}
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {filtered.map((photo) => (
              <motion.button
                key={photo.id}
                type="button"
                onClick={() => openPhoto(photo)}
                className="group relative overflow-hidden rounded-lg border bg-card text-left"
                variants={{
                  hidden: { opacity: 0, scale: 0.95, filter: 'blur(6px)' },
                  visible: { opacity: 1, scale: 1, filter: 'blur(0px)' },
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/photos/${photo.filename}`} alt="Foto produk" className="aspect-[4/5] w-full object-cover" />
                <span className="absolute inset-x-0 bottom-0 block bg-background/80 px-2 py-1">
                  <span className="block truncate text-xs font-medium">{photo.productName}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {[photo.brand, photo.picName].filter(Boolean).join(' · ')}
                  </span>
                </span>
              </motion.button>
            ))}
          </div>
        </InView>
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
              {selected.productId === null && (
                <p className="rounded-md border bg-muted/40 p-2 text-xs text-muted-foreground">
                  Foto ini belum terkait produk — pilih produk agar link affiliate terisi otomatis.
                </p>
              )}
              <div className="flex flex-col gap-2">
                <Label>Brand</Label>
                <Autocomplete
                  options={[...new Set(products.map((p) => p.brand))].sort()}
                  value={editBrand}
                  onChange={(next) => {
                    setEditBrand(next)
                    setEditProductName(null)
                  }}
                  placeholder="Pilih brand"
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label>Nama produk</Label>
                <Autocomplete
                  options={editBrandProducts.map((p) => p.name).sort()}
                  value={editProductName}
                  onChange={setEditProductName}
                  placeholder={editBrand ? 'Pilih produk' : 'Pilih brand dulu'}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label>Link affiliate</Label>
                {editSelectedProduct ? (
                  <div className="flex flex-col gap-1 rounded-md border bg-muted/40 p-3 text-xs">
                    <span className="truncate" title={editSelectedProduct.shopeeLink}>
                      <span className="font-medium">Shopee:</span> {editSelectedProduct.shopeeLink}
                    </span>
                    <span className="truncate text-muted-foreground" title={editSelectedProduct.tiktokLink ?? ''}>
                      <span className="font-medium">TikTok:</span> {editSelectedProduct.tiktokLink ?? '—'}
                    </span>
                    <span className="text-muted-foreground">Link mengikuti produk dan tidak bisa diubah.</span>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">Pilih produk untuk melihat link affiliate-nya.</p>
                )}
              </div>
              <div className="flex flex-col gap-2">
                <Label>Nama PIC</Label>
                <Autocomplete
                  options={picOptions}
                  value={editPicName}
                  onChange={setEditPicName}
                  placeholder="Pilih PIC atau ketik yang baru"
                  allowCreate
                />
              </div>
            </div>
          )}
          <DialogFooter>
            {selected && (
              <Button variant="outline" asChild disabled={saving}>
                <a
                  href={`/photos/${selected.filename}`}
                  download={downloadPhotoFilename(selected.filename, { brand: selected.brand, name: selected.productName })}
                >
                  <Download data-icon="inline-start" />
                  Download
                </a>
              </Button>
            )}
            <Button variant="destructive" onClick={() => setConfirmOpen(true)} disabled={saving}>
              Hapus
            </Button>
            <Button
              onClick={savePhoto}
              disabled={saving || !editSelectedProduct || !editPicName || editPicName.trim().length === 0}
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
