import { AutoSchedulePanel } from '@/components/auto-schedule-panel'
import { requirePageAccess } from '@/lib/page-access'

export const dynamic = 'force-dynamic'

export default async function AutoSchedulePage() {
  await requirePageAccess('/auto-schedule')
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Auto Schedule</h2>
        <p className="text-sm text-muted-foreground">
          Menyalin unggahan yang sudah tayang di TikTok ke platform lain — satu persetujuan
          per Content dan platform.
        </p>
      </div>
      <AutoSchedulePanel />
    </div>
  )
}
