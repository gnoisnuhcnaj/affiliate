import { redirect } from 'next/navigation'
import { OverviewDashboard } from '@/components/overview-dashboard'
import { getDbOrThrow } from '@/db'
import { resolveSessionMember } from '@/lib/api-auth-middleware'
import { requirePageAccess } from '@/lib/page-access'
import { getOverviewData } from '@/lib/overview-server'
import type { OverviewRange } from '@/lib/overview'

export const dynamic = 'force-dynamic'

export default async function OverviewPage({ searchParams }: {
  searchParams: Promise<{ range?: string | string[] }>
}) {
  await requirePageAccess('overview')
  const { member, response } = await resolveSessionMember()
  if (response || !member) redirect('/login')
  const { range: input } = await searchParams
  const range: OverviewRange = input === 'today' || input === '30d' ? input : '7d'
  const db = await getDbOrThrow()
  const data = await getOverviewData(db, { role: member.role, allowedPages: member.allowedPages }, range)
  return <OverviewDashboard data={data} />
}
