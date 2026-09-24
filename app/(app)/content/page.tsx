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

  const newContentButton = (
    <NewContentSheet products={allProducts} picMembers={picMembers} nextNumber={nextNumber} />
  )

  return (
    <div className="flex flex-col gap-6">
      {/* The heading lives INSIDE the control row rather than above it: the
          switcher owns that row, so a heading rendered here would have to wrap
          the whole Tabs tree in its own flex box and the two would fight over
          wrapping. It carries the page name only — the sidebar already says
          where we are, and ADR-0028 removed the old subheading to keep the
          Workspace's vertical space. */}
      {items.length === 0 ? (
        // The empty state keeps the heading AND the button, because it used to
        // say "tambahkan lewat tombol + New Content di atas" while rendering no
        // button at all — the one state where the control row is missing is
        // exactly the one that needs it most.
        //
        // One row, not a heading above one: Brand Product puts its title in the
        // same control row, and a separate line here left the title 56px above
        // the button for no reason. Only the view switcher is absent — there is
        // no list to switch between.
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="shrink-0 text-2xl font-semibold tracking-tight">Content</h2>
          <p className="text-sm text-muted-foreground">Belum ada konten.</p>
          <div className="ml-auto flex shrink-0 items-center gap-2">{newContentButton}</div>
        </div>
      ) : (
        // Unknown ?item ids simply match no card — silently ignored.
        <ContentViewSwitcher
          title="Content"
          contents={items}
          products={allProducts}
          initialItemId={item ?? null}
          workspace={{
            contents: workspace.contents,
            rows: workspace.rows,
            sourceUploads: workspace.sourceUploads,
          }}
          canEdit={canEdit}
          headerActions={newContentButton}
        />
      )}
    </div>
  )
}
