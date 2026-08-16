import { desc } from 'drizzle-orm'
import { GalleryGrid } from '@/components/gallery-grid'
import { GalleryUploadSheet } from '@/components/gallery-upload-sheet'
import { getDb } from '@/db'
import { photos, products } from '@/db/schema'

export const dynamic = 'force-dynamic'

export default async function GalleryPage() {
  const db = await getDb()
  const allPhotos = await db.select().from(photos).orderBy(desc(photos.uploadedAt))
  const allProducts = await db.select().from(products)
  const picOptions = [...new Set(allPhotos.map((p) => p.picName))].filter(Boolean).sort()

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Gallery</h2>
          <p className="text-sm text-muted-foreground">Semua foto produk beserta link affiliate masing-masing.</p>
        </div>
        <GalleryUploadSheet products={allProducts} picOptions={picOptions} />
      </div>

      {allPhotos.length === 0 ? (
        <p className="text-sm text-muted-foreground">Belum ada foto. Upload foto pertama lewat tombol di atas.</p>
      ) : (
        <GalleryGrid initialPhotos={allPhotos} products={allProducts} />
      )}
    </div>
  )
}
