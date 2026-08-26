'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

export function AccountActions({
  accountId,
  status,
  dailyLimit,
}: {
  accountId: string
  status: string
  dailyLimit: number
}) {
  const router = useRouter()
  const [limit, setLimit] = useState(String(dailyLimit))
  const [saving, setSaving] = useState(false)

  const patch = async (body: Record<string, unknown>, successMessage: string) => {
    setSaving(true)
    try {
      const res = await fetch(`/api/threads-accounts/${accountId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!res.ok) {
        toast.error('Gagal menyimpan')
        return
      }
      toast.success(successMessage)
      router.refresh()
    } catch {
      toast.error('Gagal menyimpan')
    } finally {
      setSaving(false)
    }
  }

  const toggleStatus = () => {
    const next = status === 'active' ? 'paused' : 'active'
    patch({ status: next }, next === 'active' ? 'Akun diaktifkan' : 'Akun di-pause')
  }

  const saveLimit = () => {
    const value = Number(limit)
    if (!Number.isFinite(value) || value < 1 || value > 250) {
      toast.error('Batas harian harus 1–250')
      return
    }
    patch({ dailyLimit: value }, 'Batas harian disimpan')
  }

  return (
    <div className="mt-4 flex flex-col gap-2">
      <div className="flex gap-2">
        <Input
          type="number"
          min={1}
          max={250}
          value={limit}
          onChange={(e) => setLimit(e.target.value)}
          className="w-24"
          aria-label="Batas harian"
        />
        <Button variant="secondary" onClick={saveLimit} disabled={saving}>
          Simpan
        </Button>
        <Button variant="secondary" onClick={toggleStatus} disabled={saving} className="ml-auto">
          {status === 'active' ? 'Pause' : 'Aktifkan'}
        </Button>
      </div>
    </div>
  )
}
