import { TeamPanel } from '@/components/team-panel'
import { requirePageAccess } from '@/lib/page-access'

export const dynamic = 'force-dynamic'

export default async function TeamPage() {
  await requirePageAccess('/team')
  // No heading row here: TeamPanel owns it, together with "+ New Team", so the
  // two are siblings in ONE control row — the arrangement /content and
  // /brand-product use. Splitting them across the page/panel boundary put the
  // button in a flex parent of its own, where `ml-auto` cannot reach the page's
  // right edge.
  return (
    <div className="flex flex-col gap-6">
      <TeamPanel />
    </div>
  )
}