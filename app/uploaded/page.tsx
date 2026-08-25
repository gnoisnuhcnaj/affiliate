import { UnggahanPanel } from '@/components/unggahan-panel'

export const dynamic = 'force-dynamic'

export default function UploadedPage() {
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
