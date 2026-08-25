import Link from 'next/link'
import { notFound } from 'next/navigation'
import { asc, desc, eq } from 'drizzle-orm'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { CollectionSettings } from '@/components/collection-settings'
import { GalleryPicker } from '@/components/gallery-picker'
import { PhotoGrid } from '@/components/photo-grid'
import { getDb } from '@/db'
import { collectionPhotos, collections, photos } from '@/db/schema'

export const dynamic = 'force-dynamic'

export default async function CollectionDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const db = await getDb()
  if (!db) return <div className="text-destructive">Database not available</div>

  const collection = (await db.select().from(collections).where(eq(collections.id, id)))[0]
  if (!collection) notFound()

  const albumRows = await db
    .select({
      photoId: collectionPhotos.photoId,
      position: collectionPhotos.position,
      filename: photos.filename,
      affiliateLink: photos.affiliateLink,
    })
    .from(collectionPhotos)
    .innerJoin(photos, eq(collectionPhotos.photoId, photos.id))
    .where(eq(collectionPhotos.collectionId, id))
    .orderBy(asc(collectionPhotos.position))

  // Albums feed the agent pipeline — only single photos are pickable here.
  const galleryPhotos = await db
    .select()
    .from(photos)
    .where(eq(photos.jenis, 'single_photo'))
    .orderBy(desc(photos.uploadedAt))

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" asChild>
            <Link href="/collections">← Koleksi</Link>
          </Button>
          <h2 className="text-2xl font-semibold tracking-tight">{collection.name}</h2>
          <Badge variant={collection.status === 'active' ? 'default' : 'secondary'}>
            {collection.status === 'active' ? 'Aktif' : 'Paused'}
          </Badge>
        </div>
        <GalleryPicker
          collectionId={collection.id}
          allPhotos={galleryPhotos}
          alreadyInAlbum={albumRows.map((r: { photoId: string }) => r.photoId)}
        />
      </div>

      <PhotoGrid key={albumRows.map((p: typeof albumRows[0]) => p.photoId).join(',')} collectionId={collection.id} initialPhotos={albumRows} />

      <Separator />

      <div className="max-w-xl">
        <h3 className="mb-3 text-lg font-medium">Pengaturan</h3>
        <CollectionSettings collection={{ ...collection, notes: collection.notes }} />
      </div>
    </div>
  )
}
