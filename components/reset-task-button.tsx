'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { MoreVertical, RotateCcw } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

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
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon-sm" aria-label={`Aksi task ${taskId}`} disabled={saving}><MoreVertical aria-hidden="true" /></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end"><DropdownMenuItem onSelect={() => void handleReset()} disabled={saving}><RotateCcw aria-hidden="true" />Reset ke pending</DropdownMenuItem></DropdownMenuContent>
    </DropdownMenu>
  )
}
