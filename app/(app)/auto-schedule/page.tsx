import { AutoSchedulePanel } from '@/components/auto-schedule-panel'
import { requirePageAccess } from '@/lib/page-access'

export const dynamic = 'force-dynamic'

export default async function AutoSchedulePage() {
  await requirePageAccess('/auto-schedule')
  // No heading: the page is the two panes, and a title would push them off the
  // bottom. The sidebar entry already says where you are.
  return <AutoSchedulePanel />
}
