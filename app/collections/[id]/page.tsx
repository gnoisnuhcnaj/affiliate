import Link from 'next/link'
import { notFound } from 'next/navigation'
import { asc, eq } from 'drizzle-orm'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { CollectionSettings } from '@/components/collection-settings'
import { PhotoGrid } from '@/components/photo-grid'
import { PhotoUploader } from '@/components/photo-uploader'
import { db } from '@/db'
import { collections, photos } from '@/db/schema'

export const dynamic = 'force-dynamic'

export default async function CollectionDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const collection = await db.select().from(collections).where(eq(collections.id, id)).get()
  if (!collection) notFound()
  const photoRows = await db.select().from(photos).where(eq(photos.collectionId, id)).orderBy(asc(photos.position))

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
        <PhotoUploader collectionId={collection.id} />
      </div>

      <PhotoGrid
        key={photoRows.map((p) => p.id).join(',')}
        collectionId={collection.id}
        initialPhotos={photoRows.map((p) => ({ id: p.id, filename: p.filename, position: p.position ?? 0 }))}
      />

      <Separator />

      <div className="max-w-xl">
        <h3 className="mb-3 text-lg font-medium">Pengaturan</h3>
        <CollectionSettings collection={{ ...collection, notes: collection.notes }} />
      </div>
    </div>
  )
}
