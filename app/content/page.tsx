import { desc } from 'drizzle-orm'
import { ContentViewSwitcher } from '@/components/content-view-switcher'
import { ContentLibraryPanel } from '@/components/content-library-panel'
import { GalleryUploadSheet } from '@/components/gallery-upload-sheet'
import { getDb } from '@/db'
import type { DbConnection } from '@/db'
import { photos, products } from '@/db/schema'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

export const dynamic = 'force-dynamic'

/** Legacy gallery — foto/koleksi tetap hidup berdampingan dengan Content (ADR-0006). */
async function PhotoGallery() {
  const db = await getDb()
  if (!db) return <div className="text-destructive">Database not available</div>

  const typedDb = db as DbConnection
  const allPhotos = await typedDb.select().from(photos).orderBy(desc(photos.uploadedAt))
  const allProducts = await typedDb.select().from(products)
  const picOptionsMap = new Map<string, true>()
  for (const p of allPhotos) {
    if (p.picName) picOptionsMap.set(p.picName, true)
  }
  const picOptions = Array.from(picOptionsMap.keys()).sort()

  if (allPhotos.length === 0) {
    return (
      <>
        <div className="flex justify-end">
          <GalleryUploadSheet products={allProducts} picOptions={picOptions} />
        </div>
        <p className="text-sm text-muted-foreground">Belum ada foto. Upload foto pertama lewat tombol di atas.</p>
      </>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">Konten siap posting — hasil AI generation atau foto asli tim creative.</p>
        <GalleryUploadSheet products={allProducts} picOptions={picOptions} />
      </div>
      <ContentViewSwitcher photos={allPhotos} products={allProducts} />
    </div>
  )
}

export default async function GalleryPage() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Content</h2>
        <p className="text-sm text-muted-foreground">
          Library aset siap publikasi dan galeri foto lama — keduanya tetap tersedia.
        </p>
      </div>
      <Tabs defaultValue="library" className="gap-6">
        <TabsList>
          <TabsTrigger value="library">Library Content</TabsTrigger>
          <TabsTrigger value="gallery">Galeri Foto</TabsTrigger>
        </TabsList>
        <TabsContent value="library" className="flex flex-col gap-6">
          <ContentLibraryPanel />
        </TabsContent>
        <TabsContent value="gallery" className="flex flex-col gap-6">
          <PhotoGallery />
        </TabsContent>
      </Tabs>
    </div>
  )
}
