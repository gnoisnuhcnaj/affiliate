import Link from 'next/link'
import { asc, desc, sql } from 'drizzle-orm'
import { CollectionCollage } from '@/components/collection-collage'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { NewCollectionDialog } from '@/components/new-collection-dialog'
import { getDb } from '@/db'
import type { DbConnection } from '@/db'
import { collectionContents, collections, contents, postings } from '@/db/schema'
import { formatCount } from '@/lib/format'
import { requirePageAccess } from '@/lib/page-access'

export const dynamic = 'force-dynamic'

export default async function CollectionsPage() {
  await requirePageAccess('/collections')
  const db = await getDb()
  if (!db) return <div className="text-destructive">Database not available</div>

  const typedDb = db as DbConnection
  const all = await typedDb.select().from(collections).orderBy(desc(collections.createdAt))
  const joinRows = await typedDb.select().from(collectionContents).orderBy(asc(collectionContents.position))
  const allPhotos = await typedDb.select().from(contents)
  const countRowsArray = await typedDb
    .select({ collectionId: postings.collectionId, count: sql<number>`count(*)` })
    .from(postings)
    .groupBy(postings.collectionId) as Array<{ collectionId: string; count: number }>
  const countByCollection = new Map(countRowsArray.map((r) => [r.collectionId, Number(r.count)]))
  const photoById = new Map<string, typeof contents.$inferSelect>(allPhotos.map((p: typeof contents.$inferSelect) => [p.id, p]))

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Koleksi</h2>
          <p className="text-sm text-muted-foreground">Album foto yang diambil dari Gallery untuk disebarkan agent.</p>
        </div>
        <NewCollectionDialog />
      </div>

      {all.length === 0 ? (
        <p className="text-sm text-muted-foreground">Belum ada koleksi. Buat yang pertama untuk mulai.</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {all.map((c: typeof collections.$inferSelect) => {
            const album = joinRows.filter((j: typeof collectionContents.$inferSelect) => j.collectionId === c.id)
            const filenameArray: (string | null)[] = album.map((j: typeof collectionContents.$inferSelect) => {
              const value = photoById.get(j.contentId)
              if (!value || !('filename' in value)) return null
              return value.filename
            })
            const filenames = filenameArray.filter((f): f is string => f !== null)
            const albumCount = album.length
            const postingsCount = Number(countByCollection.get(c.id)) ?? 0
            return (
              <Link key={c.id} href={`/collections/${c.id}`}>
                <Card className="h-full transition-colors hover:bg-muted/50">
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between gap-2">
                      <CardTitle className="text-base">{c.name}</CardTitle>
                      <Badge variant={c.status === 'active' ? 'default' : 'secondary'}>
                        {c.status === 'active' ? 'Aktif' : 'Paused'}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <CollectionCollage filenames={filenames} name={c.name} />
                    <p className="text-sm text-muted-foreground">
                      {formatCount(albumCount)} foto · {formatCount(postingsCount)} komentar tersebar
                    </p>
                  </CardContent>
                </Card>
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}
