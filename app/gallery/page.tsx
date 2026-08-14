import { desc } from 'drizzle-orm'
import { GalleryGrid } from '@/components/gallery-grid'
import { GalleryUploader } from '@/components/gallery-uploader'
import { getDb } from '@/db'
import { photos } from '@/db/schema'

export const dynamic = 'force-dynamic'

export default async function GalleryPage() {
  const db = await getDb()
  const allPhotos = await db.select().from(photos).orderBy(desc(photos.uploadedAt))

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Gallery</h2>
          <p className="text-sm text-muted-foreground">Semua foto produk beserta link affiliate masing-masing.</p>
        </div>
        <GalleryUploader />
      </div>

      {allPhotos.length === 0 ? (
        <p className="text-sm text-muted-foreground">Belum ada foto. Upload foto pertama beserta link affiliate-nya.</p>
      ) : (
        <GalleryGrid initialPhotos={allPhotos} />
      )}
    </div>
  )
}
