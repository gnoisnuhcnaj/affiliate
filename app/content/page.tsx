import { desc } from 'drizzle-orm'
import { ContentViewSwitcher } from '@/components/content-view-switcher'
import { GalleryUploadSheet } from '@/components/gallery-upload-sheet'
import { getDb } from '@/db'
import { photos, products } from '@/db/schema'

export const dynamic = 'force-dynamic'

export default async function GalleryPage() {
  const db = await getDb()
  if (!db) return <div className="text-destructive">Database not available</div>

  const allPhotos = await db.select().from(photos).orderBy(desc(photos.uploadedAt))
  const allProducts = await db.select().from(products)
  const picOptionsMap = new Map<string, true>()
  for (const p of allPhotos) {
    if (p.picName) picOptionsMap.set(p.picName, true)
  }
  const picOptions = Array.from(picOptionsMap.keys()).sort()

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Content</h2>
          <p className="text-sm text-muted-foreground">Konten siap posting — hasil AI generation atau foto asli tim creative.</p>
        </div>
        <GalleryUploadSheet products={allProducts} picOptions={picOptions} />
      </div>

      {allPhotos.length === 0 ? (
        <p className="text-sm text-muted-foreground">Belum ada foto. Upload foto pertama lewat tombol di atas.</p>
      ) : (
        <ContentViewSwitcher photos={allPhotos} products={allProducts} />
      )}
    </div>
  )
}
