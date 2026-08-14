'use client'

import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'

export function SkipHuntButton({ huntId }: { huntId: string }) {
  const router = useRouter()

  const handleSkip = async () => {
    const res = await fetch(`/api/hunts/${huntId}/skip`, { method: 'POST' })
    if (!res.ok) {
      toast.error('Gagal skip postingan')
      return
    }
    toast.success('Postingan di-skip')
    router.refresh()
  }

  return (
    <Button variant="ghost" size="sm" onClick={handleSkip}>
      Skip
    </Button>
  )
}
