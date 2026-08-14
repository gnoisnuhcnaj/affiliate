import Link from 'next/link'
import { asc, desc, sql } from 'drizzle-orm'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { NewCollectionDialog } from '@/components/new-collection-dialog'
import { db } from '@/db'
import { collections, photos, postings } from '@/db/schema'
import { formatCount } from '@/lib/format'

export const dynamic = 'force-dynamic'

export default async function CollectionsPage() {
  const all = await db.select().from(collections).orderBy(desc(collections.createdAt))
  const allPhotos = await db.select().from(photos).orderBy(asc(photos.position))
  const countRows = await db
    .select({ collectionId: postings.collectionId, count: sql<number>`count(*)` })
    .from(postings)
    .groupBy(postings.collectionId)
  const countByCollection = new Map(countRows.map((r) => [r.collectionId, Number(r.count)]))

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Koleksi</h2>
          <p className="text-sm text-muted-foreground">Kumpulan foto produk + link affiliate yang disebarkan agent.</p>
        </div>
        <NewCollectionDialog />
      </div>

      {all.length === 0 ? (
        <p className="text-sm text-muted-foreground">Belum ada koleksi. Buat yang pertama untuk mulai.</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {all.map((c) => {
            const colPhotos = allPhotos.filter((p) => p.collectionId === c.id)
            const thumbnail = colPhotos[0]?.filename
            const postingsCount = countByCollection.get(c.id) ?? 0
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
                    {thumbnail ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={`/photos/${thumbnail}`} alt={c.name} className="mb-3 h-32 w-full rounded-md object-cover" />
                    ) : (
                      <div className="mb-3 flex h-32 w-full items-center justify-center rounded-md bg-muted text-xs text-muted-foreground">
                        Belum ada foto
                      </div>
                    )}
                    <p className="text-sm text-muted-foreground">
                      {formatCount(colPhotos.length)} foto · {formatCount(postingsCount)} komentar tersebar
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
