import { ContentViewSwitcher } from '@/components/content-view-switcher'
import { NewContentSheet } from '@/components/content-upload-sheet'
import { getDb } from '@/db'
import type { DbConnection } from '@/db'
import { products } from '@/db/schema'
import { listLibraryItems, nextContentCodeNumber } from '@/lib/api-library'
import { TagRegistrySheet } from '@/components/tag-registry-sheet'
import { MobileScheduleTimelineSheet } from '@/components/mobile-schedule-timeline-sheet'
import { MobileWeeklyPlannerDialog } from '@/components/mobile-weekly-planner-dialog'
import { TikTokCartScheduleSheet } from '@/components/tiktok-cart-schedule-sheet'
import { listHumanMembers } from '@/lib/api-team'
import { requirePageAccess, requireDashboardSession } from '@/lib/page-access'
import { hasPagePermission } from '@/lib/pages'
import { buildWorkspacePayload } from '@/lib/workspace-server'

export const dynamic = 'force-dynamic'

export default async function ContentPage({ searchParams }: { searchParams: Promise<{ item?: string }> }) {
  await requirePageAccess('/content')
  // The Workspace's write controls are hidden unless the viewer may edit. Read
  // paths still gate on their own — this is display only.
  const member = await requireDashboardSession()
  const canEdit = hasPagePermission(member, '/content', 'edit')
  const canManage = hasPagePermission(member, '/content', 'manage')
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
    canEdit ? typedDb.select({ id: products.id, brand: products.brand, name: products.name, shopeeLink: products.shopeeLink, tiktokLink: products.tiktokLink }).from(products) : [],
    // PIC is a real person — the pick pool is the active human team members,
    // not a circular list of previously-typed names.
    canEdit ? listHumanMembers(typedDb).then(members => members.map(({ id, name }) => ({ id, name }))) : [],
    // The SAME assembly the endpoint uses. Sent to the client so the three
    // panes paint complete: without the queue rows, a Content with pending work
    // would show four "No Account" rows until a refetch landed.
    buildWorkspacePayload(typedDb, { readOnly: !canEdit }),
  ])

  // Next ID Content number for the "+ New Content" readonly preview — global
  // max numeric prefix of "NNN-S/C/R" + 1 (server assigns the final number).
  const nextNumber = await nextContentCodeNumber(typedDb)

  const newContentButton = (
    <NewContentSheet
      products={allProducts}
      picMembers={picMembers}
      nextNumber={nextNumber}
      // Every tag in use, so the picker can suggest them (2026-10-07). Computed
      // here rather than fetched: the page already holds every item, and a
      // second request would race the first paint.
      tagSuggestions={[]}
    />
  )

  return (
    <div className="flex flex-col gap-6">
      {/* The heading lives INSIDE the control row rather than above it: the
          switcher owns that row, so a heading rendered here would have to wrap
          the whole Tabs tree in its own flex box and the two would fight over
          wrapping. It carries the page name only — the sidebar already says
          where we are, and ADR-0028 removed the old subheading to keep the
          Workspace's vertical space. */}
      {/* No separate empty state (2026-09-24). It used to drop the view
          switcher and the filters entirely whenever the library was empty, so
          the page lost its whole control row exactly when someone lands there
          to find out why. The switcher renders the same header either way;
          only the list below it changes. */}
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
        canManage={canManage}
        headerActions={<><MobileWeeklyPlannerDialog canEdit={canEdit} /><MobileScheduleTimelineSheet canEdit={canEdit} /><TikTokCartScheduleSheet canEdit={canEdit} />{canManage && <TagRegistrySheet />}{canEdit && newContentButton}</>}
      />
    </div>
  )
}
