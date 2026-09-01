import { CaptionTemplateDialog } from '@/components/caption-template-dialog'
import { ContentViewSwitcher } from '@/components/content-view-switcher'
import { NewContentSheet } from '@/components/gallery-upload-sheet'
import { getCaptionTemplate } from '@/lib/settings'
import { getDb } from '@/db'
import type { DbConnection } from '@/db'
import { products } from '@/db/schema'
import { listLibraryItems } from '@/lib/api-library'
import { listHumanMembers } from '@/lib/api-team'
import { requirePageAccess } from '@/lib/page-access'

export const dynamic = 'force-dynamic'

export default async function ContentPage({ searchParams }: { searchParams: Promise<{ item?: string }> }) {
  await requirePageAccess('/content')
  const { item } = await searchParams
  const db = await getDb()
  if (!db) return <div className="text-destructive">Database not available</div>
  const typedDb = db as DbConnection

  // None of these depend on each other, so they run concurrently instead of
  // queueing three round-trips before the page can render.
  const [items, allProducts, picMembers] = await Promise.all([
    listLibraryItems(typedDb),
    typedDb.select().from(products),
    // PIC is a real person — the pick pool is the active human team members,
    // not a circular list of previously-typed names.
    listHumanMembers(typedDb),
  ])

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
        <div className="flex items-center gap-2">
          <CaptionTemplateDialog captionTemplate={await getCaptionTemplate(typedDb)} />
          <NewContentSheet products={allProducts} picMembers={picMembers} nextNumber={nextNumber} />
        </div>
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
