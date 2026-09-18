import { ContentViewSwitcher } from '@/components/content-view-switcher'
import { NewContentSheet } from '@/components/gallery-upload-sheet'
import { getDb } from '@/db'
import type { DbConnection } from '@/db'
import { products } from '@/db/schema'
import { listLibraryItems } from '@/lib/api-library'
import { listHumanMembers } from '@/lib/api-team'
import { requirePageAccess } from '@/lib/page-access'
import { buildWorkspacePayload } from '@/lib/workspace-server'
import { requireAuth, requireRole } from '@/lib/api-auth-middleware'

export const dynamic = 'force-dynamic'

export default async function ContentPage({ searchParams }: { searchParams: Promise<{ item?: string }> }) {
  await requirePageAccess('/content')
  // The Workspace's write controls are hidden unless the viewer may edit. Read
  // paths still gate on their own — this is display only.
  const gate = await requireAuth().then(() => requireRole('editor'))
  const canEdit = gate.ok
  const { item } = await searchParams
  const db = await getDb()
  if (!db) return <div className="text-destructive">Database not available</div>
  const typedDb = db as DbConnection

  // None of these depend on each other, so they run concurrently instead of
  // queueing three round-trips before the page can render.
  //
  // The Workspace rows are built HERE, on the server, from the same pure module
  // the endpoint uses — so the left pane paints with the gallery instead of
  // flashing empty while a second request lands. The client refetches only when
  // the page did not hand rows over.
  const [items, allProducts, picMembers, workspace] = await Promise.all([
    listLibraryItems(typedDb),
    typedDb.select().from(products),
    // PIC is a real person — the pick pool is the active human team members,
    // not a circular list of previously-typed names.
    listHumanMembers(typedDb),
    // The SAME assembly the endpoint uses. Sent to the client so the three
    // panes paint complete: without the queue rows, a Content with pending work
    // would show four "No Account" rows until a refetch landed.
    buildWorkspacePayload(typedDb),
  ])

  // Next ID Content number for the "+ New Content" readonly preview — global
  // max numeric prefix of "NNN-S/C/R" + 1 (server assigns the final number).
  const nextNumber =
    items.reduce((max, i) => Math.max(max, Number.parseInt(i.contentCode ?? '', 10) || 0), 0) + 1

  return (
    <div className="flex flex-col gap-6">
      {/* No page heading: the sidebar entry already says where we are, and the
          Workspace (ADR-0028) needs the vertical space. The controls that used
          to sit opposite the heading now share one row with the view switcher
          and the filters. */}
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Belum ada konten. Tambahkan lewat tombol + New Content di atas.</p>
      ) : (
        // Unknown ?item ids simply match no card — silently ignored.
        <ContentViewSwitcher
          contents={items}
          products={allProducts}
          initialItemId={item ?? null}
          workspace={{
            contents: workspace.contents,
            rows: workspace.rows,
            sourceUploads: workspace.sourceUploads,
          }}
          canEdit={canEdit}
          headerActions={<NewContentSheet products={allProducts} picMembers={picMembers} nextNumber={nextNumber} />}
        />
      )}
    </div>
  )
}
