import { UnggahanPanel } from '@/components/unggahan-panel'
import { requirePageAccess } from '@/lib/page-access'

export const dynamic = 'force-dynamic'

export default async function UploadedPage() {
  await requirePageAccess('/uploaded')
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Uploaded</h2>
        <p className="text-sm text-muted-foreground">
          Semua publikasi Content per platform — dari link upload sampai metrik performa.
        </p>
      </div>
      <UnggahanPanel />
    </div>
  )
}
