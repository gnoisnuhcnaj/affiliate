import { ContentViewSwitcher } from '@/components/content-view-switcher'
import { NewContentSheet } from '@/components/gallery-upload-sheet'
import { getDb } from '@/db'
import type { DbConnection } from '@/db'
import { products } from '@/db/schema'
import { listLibraryItems } from '@/lib/api-library'

export const dynamic = 'force-dynamic'

export default async function ContentPage({ searchParams }: { searchParams: Promise<{ item?: string }> }) {
  const { item } = await searchParams
  const db = await getDb()
  if (!db) return <div className="text-destructive">Database not available</div>
  const typedDb = db as DbConnection

  const items = await listLibraryItems(typedDb)
  const allProducts = await typedDb.select().from(products)
  const picOptionsMap = new Map<string, true>()
  for (const p of items) {
    if (p.picName) picOptionsMap.set(p.picName, true)
  }
  const picOptions = Array.from(picOptionsMap.keys()).sort()

  // Next ID Content number for the "+ New Content" readonly preview — global
  // max numeric prefix of "NNN-S/C/R" + 1 (server assigns the final number).
  const nextNumber =
    items.reduce((max, i) => Math.max(max, Number.parseInt(i.contentCode ?? '', 10) || 0), 0) + 1

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Content</h2>
          <p className="text-sm text-muted-foreground">
            Satu library aset — single photo, carousel, dan reel siap dipakai ulang.
          </p>
        </div>
        <NewContentSheet products={allProducts} picOptions={picOptions} nextNumber={nextNumber} />
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Belum ada konten. Tambahkan lewat tombol + New Content di atas.</p>
      ) : (
        // Unknown ?item ids simply match no card — silently ignored.
        <ContentViewSwitcher contents={items} products={allProducts} initialItemId={item ?? null} />
      )}
    </div>
  )
}
