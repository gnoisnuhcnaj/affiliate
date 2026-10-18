import { redirect } from 'next/navigation'
import { cookies } from 'next/headers'
import { FREELANCER_COOKIE } from '@/lib/freelancer-session'
import { sessionSecret } from '@/lib/session-config'
import { and, eq } from 'drizzle-orm'
import { requireFreelancer } from '@/lib/freelancer-auth'
import { requireRole } from '@/lib/api-auth-middleware'
import { requirePageAccess } from '@/lib/page-access'
import { getDbOrThrow } from '@/db'
import { products, teamMembers } from '@/db/schema'
import { FreelancePortal } from '@/components/freelance-portal'
import { FreelanceReviewPanel } from '@/components/freelance-review-panel'
import AppLayout from '@/app/(app)/layout'

export const dynamic = 'force-dynamic'
export default async function FreelancePage() {
  // A valid portal session always stays owner-scoped, even in staff dev mode.
  const freelancer = await requireFreelancer()
  if (freelancer.ok) return <main className="w-full p-4 md:p-6"><FreelancePortal name={freelancer.identity.name} /></main>
  const jar = await cookies()
  if (jar.get(FREELANCER_COOKIE) && (!sessionSecret() || !jar.get('dash_session'))) redirect('/creator-space/login')
  const staff = await requireRole('editor')
  if (!staff.ok) redirect('/creator-space/login')
  await requirePageAccess('/creator-space')
  const db = await getDbOrThrow()
  const [catalog, members] = staff.role === 'admin' ? await Promise.all([
    db.select({ id: products.id, name: products.name, brand: products.brand, shopeeLink: products.shopeeLink, tiktokLink: products.tiktokLink }).from(products),
    db.select({ id: teamMembers.id, name: teamMembers.name }).from(teamMembers).where(and(eq(teamMembers.type, 'human'), eq(teamMembers.status, 'active'))),
  ]) : [[], []]
  return <AppLayout><FreelanceReviewPanel canRegister={staff.role === 'admin'} products={catalog} members={members} /></AppLayout>
}
