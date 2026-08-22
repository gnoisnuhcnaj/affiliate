'use client'

import { useMemo, useState } from 'react'
import { motion } from 'motion/react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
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
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { ProductCarouselModal, type ProductForCarousel } from './product-carousel-modal'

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
  const [carouselProducts, setCarouselProducts] = useState<ProductForCarousel[]>([])
  const [selectedSlideIndex, setSelectedSlideIndex] = useState<number>(0)
  const [showCarousel, setShowCarousel] = useState(false)
  const [confirmPhoto, setConfirmPhoto] = useState<GalleryPhoto | null>(null)
  const [deleting, setDeleting] = useState(false)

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

  // Helper function to map photos to carousel products
  const mapPhotosToCarouselProducts = (photos: GalleryPhoto[], products: UploadableProduct[]): ProductForCarousel[] => {
    const photoByProductId = new Map<string, GalleryPhoto>()
    photos.forEach(photo => {
      if (photo.productId) {
        photoByProductId.set(photo.productId, photo)
      }
    })

    return products
      .map(product => {
        const matchingPhoto = photoByProductId.get(product.id)
        if (!matchingPhoto) return null

        return {
          ...matchingPhoto,
          productName: product.name,
          brand: product.brand,
        } as ProductForCarousel
      })
      .filter(Boolean) as ProductForCarousel[]
  }

  const deletePhoto = async () => {
    if (!confirmPhoto) return
    setDeleting(true)
    try {
      const res = await fetch(`/api/photos/${confirmPhoto.id}`, { method: 'DELETE' })
      if (!res.ok) {
        toast.error('Gagal menghapus foto')
        return
      }
      toast.success('Foto dihapus')
      setConfirmPhoto(null)
      router.refresh()
    } catch {
      toast.error('Gagal menghapus foto')
    } finally {
      setDeleting(false)
    }
  }

  // Carousel contents: same filter rules as the grid, computed from the mapped
  // products. Falls back to the raw photos (unlinked ones) when nothing maps.
  const visibleCarouselProducts = (): ProductForCarousel[] => {
    let mapped = carouselProducts
    if (mapped.length === 0 && initialPhotos.length > 0 && products.length > 0) {
      mapped = mapPhotosToCarouselProducts(initialPhotos, products)
      setCarouselProducts(mapped)
    }
    if (mapped.length === 0) {
      // Photos without a registered product still need to be browsable.
      mapped = initialPhotos.map((p) => ({ ...p })) as ProductForCarousel[]
    }
    const q = search.trim().toLowerCase()
    return mapped.filter((p) => {
      const matchSearch = !q || p.productName.toLowerCase().includes(q)
      const matchBrand = brandFilter === 'all' || p.brand === brandFilter
      const matchPic = picFilter === 'all' || p.picName === picFilter
      return matchSearch && matchBrand && matchPic
    })
  }

  // The carousel shows exactly the filtered list, so the clicked card's index
  // in `filtered` is the right starting slide.
  const openCarousel = (photo: GalleryPhoto) => {
    let mapped = carouselProducts
    if (mapped.length === 0 && initialPhotos.length > 0 && products.length > 0) {
      mapped = mapPhotosToCarouselProducts(initialPhotos, products)
      setCarouselProducts(mapped)
    }
    // Filter with the SAME rules the grid uses, then find the index there.
    const q = search.trim().toLowerCase()
    const visible = mapped.filter((p) => {
      const matchSearch = !q || p.productName.toLowerCase().includes(q)
      const matchBrand = brandFilter === 'all' || p.brand === brandFilter
      const matchPic = picFilter === 'all' || p.picName === picFilter
      return matchSearch && matchBrand && matchPic
    })
    const index = visible.findIndex((p) => p.filename === photo.filename)
    setShowCarousel(true)
    setSelectedSlideIndex(index !== -1 ? index : 0)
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
                onClick={() => openCarousel(photo)}
                className="group relative overflow-hidden rounded-lg border bg-card text-left"
                variants={{
                  hidden: { opacity: 0, scale: 0.95, filter: 'blur(6px)' },
                  visible: { opacity: 1, scale: 1, filter: 'blur(0px)' },
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/photos/${photo.filename}`}
                  alt="Foto produk"
                  loading="lazy"
                  decoding="async"
                  className="aspect-[4/5] w-full object-cover"
                />
                {/* Overlay gradient for better text readability */}
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-3 pb-2">
                  <div className="flex items-end justify-between gap-2">
                    <span className="font-semibold text-white drop-shadow-md truncate max-w-[70%]" title={photo.productName}>
                      {photo.productName}
                    </span>
                    {photo.brand && (
                      <span className="text-xs font-medium text-white/90 uppercase tracking-wide drop-shadow-md whitespace-nowrap">
                        {photo.brand}
                      </span>
                    )}
                  </div>
                </div>
              </motion.button>
            ))}
          </div>
        </InView>
      )}

      {/* Product Carousel Modal */}
      {showCarousel && (
        <ProductCarouselModal
          products={visibleCarouselProducts()}
          initialIndex={selectedSlideIndex}
          onClose={() => setShowCarousel(false)}
          onDeleteClick={(product) => {
            const photo = initialPhotos.find((p) => p.id === product.id)
            if (photo) setConfirmPhoto(photo)
          }}
        />
      )}

      <AlertDialog
        open={confirmPhoto !== null}
        onOpenChange={(open) => !open && setConfirmPhoto(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus foto ini?</AlertDialogTitle>
            <AlertDialogDescription>
              Foto akan dihapus dari gallery dan semua album.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={deletePhoto} disabled={deleting}>
              Hapus
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
