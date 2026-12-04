import { redirect } from 'next/navigation'
import { cookies } from 'next/headers'
import { CREATOR_PORTAL_COOKIE } from '@/lib/creator-portal-session'
import { sessionSecret } from '@/lib/session-config'
import { and, eq } from 'drizzle-orm'
import { requireCreatorPortal } from '@/lib/creator-portal-auth'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { hasPagePermission } from '@/lib/pages'
import { requirePageAccess } from '@/lib/page-access'
import { getDbOrThrow } from '@/db'
import { products, teamMembers } from '@/db/schema'
import { CreatorSpacePortal } from '@/components/creator-space-portal'
import { CreatorSpaceReviewPanel } from '@/components/creator-space-review-panel'
import { parseCreatorSpaceOverviewFilter } from '@/lib/creator-space-view-filters'
import AppLayout from '@/app/(app)/layout'

export const dynamic = 'force-dynamic'
export default async function CreatorSpacePage({ searchParams }: { searchParams: Promise<{ preview?: string | string[]; filter?: string | string[] }> }) {
  const query = await searchParams
  const preview = process.env.NODE_ENV === 'development' && query.preview === '1'
  // A valid portal session always stays owner-scoped, even in staff dev mode.
  const creator = await requireCreatorPortal()
  if (creator.ok) {
    if (preview) {
      const { CreatorSpaceDevelopmentPreview } = await import('@/components/creator-space-development-preview')
      return <main className="w-full p-4 md:p-6"><CreatorSpaceDevelopmentPreview /></main>
    }
    return <main className="w-full p-4 md:p-6"><CreatorSpacePortal name={creator.identity.name} preferenceUserId={`creator:${creator.identity.id}`} /></main>
  }
  const jar = await cookies()
  if (jar.get(CREATOR_PORTAL_COOKIE) && (!sessionSecret() || !jar.get('dash_session'))) redirect('/creator-space/login')
  const staff = await requirePagePermission('/creator-space', 'view')
  if (!staff.ok) redirect('/creator-space/login')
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
