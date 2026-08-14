'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'

export function ResetTaskButton({ taskId }: { taskId: string }) {
  const router = useRouter()
  const [saving, setSaving] = useState(false)

  const handleReset = async () => {
    setSaving(true)
    try {
      const res = await fetch(`/api/tasks/${taskId}/reset`, { method: 'POST' })
      if (!res.ok) {
        toast.error('Gagal reset task')
        return
      }
      toast.success('Task dikembalikan ke pending')
      router.refresh()
    } catch {
      toast.error('Gagal reset task')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Button variant="ghost" size="sm" onClick={handleReset} disabled={saving}>
      Reset ke pending
    </Button>
  )
}
