import { TeamPanel } from '@/components/team-panel'
import { requirePageAccess } from '@/lib/page-access'

export const dynamic = 'force-dynamic'

export default async function TeamPage() {
  await requirePageAccess('/team')
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Tim</h2>
        <p className="text-sm text-muted-foreground">
          Master pelaku operasional: human yang memproduksi & mengunggah konten, plus nama agent.
        </p>
      </div>
      <TeamPanel />
    </div>
  )
}
