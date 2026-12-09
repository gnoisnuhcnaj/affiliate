import { redirect } from 'next/navigation'
import { cookies } from 'next/headers'
import { CREATOR_PORTAL_COOKIE } from '@/lib/creator-portal-session'
import { SESSION_COOKIE } from '@/lib/dashboard-auth'
import { sessionSecret } from '@/lib/session-config'
import { and, eq } from 'drizzle-orm'
import { requireCreatorPortal } from '@/lib/creator-portal-auth'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { hasPagePermission } from '@/lib/pages'
import { requirePageAccess } from '@/lib/page-access'
import { getDbOrThrow } from '@/db'
import { products, teamMembers } from '@/db/schema'
import { CreatorSpacePortal } from '@/components/creator-space-portal'
import { CreatorPortalShell } from '@/components/creator-portal-shell'
import { CreatorSpaceReviewPanel } from '@/components/creator-space-review-panel'
import { parseCreatorSpaceOverviewFilter } from '@/lib/creator-space-view-filters'
import AppLayout from '@/app/(app)/layout'

export const dynamic = 'force-dynamic'
export default async function CreatorSpacePage({ searchParams }: { searchParams: Promise<{ preview?: string | string[]; filter?: string | string[] }> }) {
  const query = await searchParams
  const preview = process.env.NODE_ENV === 'development' && query.preview === '1'
  const jar = await cookies()
  const hasExplicitStaffCookie = Boolean(jar.get(SESSION_COOKIE)?.value)
  if (!hasExplicitStaffCookie) {
    // A valid portal session always stays owner-scoped, even in staff dev mode.
    const creator = await requireCreatorPortal()
    if (creator.ok) {
      const defaultSidebarOpen = jar.get('sidebar_state')?.value !== 'false'
      if (preview) {
        const { CreatorSpaceDevelopmentPreview } = await import('@/components/creator-space-development-preview')
        return <CreatorPortalShell name={creator.identity.name} defaultOpen={defaultSidebarOpen}><CreatorSpaceDevelopmentPreview /></CreatorPortalShell>
      }
      return <CreatorPortalShell name={creator.identity.name} defaultOpen={defaultSidebarOpen}><CreatorSpacePortal name={creator.identity.name} preferenceUserId={`creator:${creator.identity.id}`} /></CreatorPortalShell>
    }
  }
  if (jar.get(CREATOR_PORTAL_COOKIE) && (!sessionSecret() || !hasExplicitStaffCookie)) redirect('/creator-space/login')
  const staff = await requirePagePermission('/creator-space', 'view')
  if (!staff.ok) {
    if (hasExplicitStaffCookie) {
      const creator = await requireCreatorPortal()
      if (creator.ok) {
        const defaultSidebarOpen = jar.get('sidebar_state')?.value !== 'false'
        if (preview) {
          const { CreatorSpaceDevelopmentPreview } = await import('@/components/creator-space-development-preview')
          return <CreatorPortalShell name={creator.identity.name} defaultOpen={defaultSidebarOpen}><CreatorSpaceDevelopmentPreview /></CreatorPortalShell>
        }
        return <CreatorPortalShell name={creator.identity.name} defaultOpen={defaultSidebarOpen}><CreatorSpacePortal name={creator.identity.name} preferenceUserId={`creator:${creator.identity.id}`} /></CreatorPortalShell>
      }
      if (staff.response?.status === 403) {
        await requirePageAccess('/creator-space')
      }
      if (!jar.get(CREATOR_PORTAL_COOKIE)) {
        redirect('/login?next=/creator-space')
      }
    }
    redirect('/creator-space/login')
  }
  await requirePageAccess('/creator-space')
  if (preview) {
    const { CreatorSpaceDevelopmentPreview } = await import('@/components/creator-space-development-preview')
    return <AppLayout><CreatorSpaceDevelopmentPreview /></AppLayout>
  }
  const db = await getDbOrThrow()
  const canRegister = hasPagePermission(staff.member, '/content', 'edit') && hasPagePermission(staff.member, '/creator-space', 'manage')
  const [catalog, members] = canRegister ? await Promise.all([
    db.select({ id: products.id, name: products.name, brand: products.brand, shopeeLink: products.shopeeLink, tiktokLink: products.tiktokLink }).from(products),
    db.select({ id: teamMembers.id, name: teamMembers.name }).from(teamMembers).where(and(eq(teamMembers.type, 'human'), eq(teamMembers.status, 'active'))),
  ]) : [[], []]
  const initialFilter = parseCreatorSpaceOverviewFilter(query.filter)
  return <AppLayout><CreatorSpaceReviewPanel key={initialFilter ?? 'all'} initialFilter={initialFilter} preferenceUserId={`staff:${staff.member.id}`} canRegister={canRegister} products={catalog} members={members} /></AppLayout>
}
