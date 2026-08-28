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
import { collectionContents, collections, contentProducts, contents } from '@/db/schema'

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
      contentId: collectionContents.contentId,
      position: collectionContents.position,
      filename: contents.filename,
      shopeeLink: contentProducts.shopeeLink,
      productPosition: contentProducts.position,
    })
    .from(collectionContents)
    .innerJoin(contents, eq(collectionContents.contentId, contents.id))
    .leftJoin(contentProducts, eq(contentProducts.contentId, contents.id))
    .where(eq(collectionContents.collectionId, id))
    .orderBy(asc(collectionContents.position), asc(contentProducts.position))

  const seen = new Set<string>()
  const albumRows = joinedAlbumRows
    .filter((r) => {
      if (seen.has(r.contentId)) return false
      seen.add(r.contentId)
      return true
    })
    .map(({ shopeeLink, ...r }) => ({ ...r, affiliateLink: shopeeLink ?? '' }))

  // Albums feed the agent pipeline — only single contents are pickable here.
  const galleryPhotos = await db
    .select()
    .from(contents)
    .where(eq(contents.jenis, 'single_photo'))
    .orderBy(desc(contents.uploadedAt))

  // Picker search text per photo: ID Content + judul + every product's brand·name.
  const pickerProductRows = await db.select().from(contentProducts).orderBy(asc(contentProducts.position))
  const searchPartsByPhoto = new Map<string, string[]>()
  for (const r of pickerProductRows) {
    const parts = searchPartsByPhoto.get(r.contentId) ?? []
    parts.push(r.brand, r.productName)
    searchPartsByPhoto.set(r.contentId, parts)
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
          alreadyInAlbum={albumRows.map((r: { contentId: string }) => r.contentId)}
        />
      </div>

      <PhotoGrid key={albumRows.map((p: typeof albumRows[0]) => p.contentId).join(',')} collectionId={collection.id} initialPhotos={albumRows} />

      <Separator />

      <div className="max-w-xl">
        <h3 className="mb-3 text-lg font-medium">Pengaturan</h3>
        <CollectionSettings collection={{ ...collection, notes: collection.notes }} />
      </div>
    </div>
  )
}
