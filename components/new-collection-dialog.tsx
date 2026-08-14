'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

export function NewCollectionDialog() {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [name, setName] = useState('')
  const [captionTemplate, setCaptionTemplate] = useState('')
  const [affiliateLink, setAffiliateLink] = useState('')
  const [notes, setNotes] = useState('')

  const handleSubmit = async () => {
    setSaving(true)
    try {
      const res = await fetch('/api/collections', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, captionTemplate, affiliateLink, notes }),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Gagal membuat koleksi')
        return
      }
      toast.success('Koleksi dibuat')
      setOpen(false)
      router.refresh()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>+ Koleksi Baru</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Koleksi Baru</DialogTitle>
          <DialogDescription>Kumpulkan foto produk, caption template, dan link affiliate.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="name">Nama koleksi</Label>
            <Input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Yellow Butter Outfit" />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="caption">Caption template</Label>
            <Textarea
              id="caption"
              value={captionTemplate}
              onChange={(e) => setCaptionTemplate(e.target.value)}
              placeholder="Lucu banget! Cek di sini: {link}"
            />
            <p className="text-xs text-muted-foreground">Gunakan {'{link}'} sebagai posisi link affiliate.</p>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="link">Affiliate link</Label>
            <Input id="link" value={affiliateLink} onChange={(e) => setAffiliateLink(e.target.value)} placeholder="https://shopee.ee/..." />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="notes">Catatan (opsional)</Label>
            <Textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button onClick={handleSubmit} disabled={saving || !name.trim() || !captionTemplate.trim() || !affiliateLink.trim()}>
            {saving ? 'Menyimpan...' : 'Simpan'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
