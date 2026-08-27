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
import { collectionPhotos, collections, photoProducts, photos } from '@/db/schema'

export const dynamic = 'force-dynamic'

export default async function CollectionDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const db = await getDb()
  if (!db) return <div className="text-destructive">Database not available</div>

  const collection = (await db.select().from(collections).where(eq(collections.id, id)))[0]
  if (!collection) notFound()

  // Featured products ride along ordered; the FIRST row per photo is its
  // primary product whose snapshot becomes the album's affiliate link.
  const joinedAlbumRows = await db
    .select({
      photoId: collectionPhotos.photoId,
      position: collectionPhotos.position,
      filename: photos.filename,
      shopeeLink: photoProducts.shopeeLink,
      productPosition: photoProducts.position,
    })
    .from(collectionPhotos)
    .innerJoin(photos, eq(collectionPhotos.photoId, photos.id))
    .leftJoin(photoProducts, eq(photoProducts.photoId, photos.id))
    .where(eq(collectionPhotos.collectionId, id))
    .orderBy(asc(collectionPhotos.position), asc(photoProducts.position))

  const seen = new Set<string>()
  const albumRows = joinedAlbumRows
    .filter((r) => {
      if (seen.has(r.photoId)) return false
      seen.add(r.photoId)
      return true
    })
    .map(({ shopeeLink, ...r }) => ({ ...r, affiliateLink: shopeeLink ?? '' }))

  // Albums feed the agent pipeline — only single photos are pickable here.
  const galleryPhotos = await db
    .select()
    .from(photos)
    .where(eq(photos.jenis, 'single_photo'))
    .orderBy(desc(photos.uploadedAt))

  // Picker search text per photo: ID Content + judul + every product's brand·name.
  const pickerProductRows = await db.select().from(photoProducts).orderBy(asc(photoProducts.position))
  const searchPartsByPhoto = new Map<string, string[]>()
  for (const r of pickerProductRows) {
    const parts = searchPartsByPhoto.get(r.photoId) ?? []
    parts.push(r.brand, r.productName)
    searchPartsByPhoto.set(r.photoId, parts)
  }
  const pickerPhotos = galleryPhotos.map((p) => ({
    id: p.id,
    filename: p.filename,
    searchText: [p.contentCode ?? '', p.judul ?? '', ...(searchPartsByPhoto.get(p.id) ?? [])]
      .map((s) => s.trim())
      .filter(Boolean)
      .join(' '),
  }))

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
          allPhotos={pickerPhotos}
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
