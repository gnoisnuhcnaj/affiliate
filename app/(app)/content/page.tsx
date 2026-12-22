import { ContentViewSwitcher } from '@/components/content-view-switcher'
import { NewContentSheet } from '@/components/content-upload-sheet'
import { getDb } from '@/db'
import type { DbConnection } from '@/db'
import { products } from '@/db/schema'
import { nextContentCodeNumber } from '@/lib/api-library'
import { TagRegistrySheet } from '@/components/tag-registry-sheet'
import { listHumanMembers } from '@/lib/api-team'
import { requirePageAccessMember } from '@/lib/page-access'
import { hasPagePermission } from '@/lib/pages'
import { listWorkspaceLibraryAndItems } from '@/lib/workspace-library'
import { buildWorkspacePayload, countReadyTikTokCartItems } from '@/lib/workspace-server'

export const dynamic = 'force-dynamic'

export default async function ContentPage({ searchParams }: { searchParams: Promise<{ item?: string }> }) {
  // Single cached per-request auth + access check (deduped with AppLayout via React.cache).
  const member = await requirePageAccessMember('/content')
  // The Workspace's write controls are hidden unless the viewer may edit. Read
  // paths still gate on their own — this is display only.
  const canEdit = hasPagePermission(member, '/content', 'edit')
  const canManage = hasPagePermission(member, '/content', 'manage')
  const { item } = await searchParams
  const db = await getDb()
  if (!db) return <div className="text-destructive">Database not available</div>
  const typedDb = db as DbConnection

  // Share one library DB scan between gallery `items` and `workspace.contents`,
  // while launching products, PIC members, workspace assembly, next ID preview
  // (only when editable), and initial TikTok ready count concurrently.
  const libraryBundlePromise = listWorkspaceLibraryAndItems(typedDb)
  const [libraryBundle, allProducts, picMembers, workspace, nextNumber, initialTiktokReadyCount] = await Promise.all([
    libraryBundlePromise,
    canEdit ? typedDb.select({ id: products.id, brand: products.brand, name: products.name, shopeeLink: products.shopeeLink, tiktokLink: products.tiktokLink }).from(products) : Promise.resolve([]),
    // PIC is a real person — the pick pool is the active human team members,
    // not a circular list of previously-typed names.
    canEdit ? listHumanMembers(typedDb).then(members => members.map(({ id, name }) => ({ id, name }))) : Promise.resolve([]),
    // The SAME assembly the endpoint uses. Sent to the client so the three
    // panes paint complete: without the queue rows, a Content with pending work
    // would show four "No Account" rows until a refetch landed.
    buildWorkspacePayload(typedDb, {
      readOnly: !canEdit,
      library: libraryBundlePromise.then((bundle) => bundle.workspaceContents),
    }),
    // Next ID Content number for "+ New Content" readonly preview — only needed for editors.
    canEdit ? nextContentCodeNumber(typedDb) : Promise.resolve(1),
    countReadyTikTokCartItems(typedDb),
  ])

  const newContentButton = canEdit ? (
    <NewContentSheet
      products={allProducts}
      picMembers={picMembers}
      nextNumber={nextNumber}
    />
  ) : null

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
        contents={libraryBundle.libraryItems}
        products={allProducts}
        initialItemId={item ?? null}
        initialTiktokReadyCount={initialTiktokReadyCount}
        workspace={{
          contents: workspace.contents,
          rows: workspace.rows,
          sourceUploads: workspace.sourceUploads,
        }}
        canEdit={canEdit}
        canManage={canManage}
        headerActions={<>{canManage && <TagRegistrySheet />}{newContentButton}</>}
      />
    </div>
  )
}
