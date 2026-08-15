'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

interface PendingPhoto {
  file: File
  previewUrl: string
  link: string
  productName: string
  brand: string
  picName: string
}

export function GalleryUploader() {
  const router = useRouter()
  const inputRef = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<PendingPhoto[]>([])
  const [saving, setSaving] = useState(false)

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return
    const next: PendingPhoto[] = []
    for (const file of Array.from(files)) {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        toast.error(`${file.name}: format harus JPG, PNG, atau WebP`)
        continue
      }
      next.push({ file, previewUrl: URL.createObjectURL(file), link: '', productName: '', brand: '', picName: '' })
    }
    if (next.length > 0) setPending((prev) => [...prev, ...next])
    if (inputRef.current) inputRef.current.value = ''
  }

  const allFilled =
    pending.length > 0 &&
    pending.every((p) => p.link.trim() && p.productName.trim() && p.brand.trim() && p.picName.trim())

  const handleSubmit = async () => {
    setSaving(true)
    try {
      const form = new FormData()
      for (const p of pending) {
        form.append('photos', p.file)
        form.append('links', p.link.trim())
        form.append('productNames', p.productName.trim())
        form.append('brands', p.brand.trim())
        form.append('pics', p.picName.trim())
      }
      const res = await fetch('/api/photos', { method: 'POST', body: form })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Upload gagal')
        return
      }
      if (data.added?.length > 0) toast.success(`${data.added.length} foto masuk gallery`)
      for (const error of data.errors ?? []) toast.error(error)
      pending.forEach((p) => URL.revokeObjectURL(p.previewUrl))
      setPending([])
      router.refresh()
    } catch {
      toast.error('Upload gagal')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex w-full flex-col items-end gap-3">
      <input
        ref={inputRef}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => handleFiles(e.target.files)}
      />
      <Button variant="outline" onClick={() => inputRef.current?.click()} disabled={saving}>
        Upload Foto
      </Button>

      {pending.length > 0 && (
        <div className="w-full max-w-lg rounded-lg border bg-card p-4">
          <p className="mb-3 text-sm font-medium">Isi affiliate link dan metadata untuk tiap foto:</p>
          <div className="flex flex-col gap-4">
            {pending.map((p, index) => (
              <div key={p.previewUrl} className="flex gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.previewUrl} alt={`Preview ${index + 1}`} className="h-24 w-[77px] shrink-0 rounded object-cover" />
                <div className="flex flex-1 flex-col gap-2">
                  <div className="flex flex-col gap-1">
                    <Label htmlFor={`link-${index}`} className="text-xs text-muted-foreground">
                      Link affiliate foto {index + 1}
                    </Label>
                    <Input
                      id={`link-${index}`}
                      value={p.link}
                      onChange={(e) =>
                        setPending((prev) => prev.map((item, i) => (i === index ? { ...item, link: e.target.value } : item)))
                      }
                      placeholder="https://shopee.ee/..."
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor={`product-${index}`} className="text-xs text-muted-foreground">
                      Nama produk
                    </Label>
                    <Input
                      id={`product-${index}`}
                      value={p.productName}
                      onChange={(e) =>
                        setPending((prev) =>
                          prev.map((item, i) => (i === index ? { ...item, productName: e.target.value } : item)),
                        )
                      }
                      placeholder="Contoh: Serum Wajah 20ml"
                    />
                  </div>
                  <div className="flex gap-2">
                    <div className="flex flex-1 flex-col gap-1">
                      <Label htmlFor={`brand-${index}`} className="text-xs text-muted-foreground">
                        Brand
                      </Label>
                      <Input
                        id={`brand-${index}`}
                        value={p.brand}
                        onChange={(e) =>
                          setPending((prev) =>
                            prev.map((item, i) => (i === index ? { ...item, brand: e.target.value } : item)),
                          )
                        }
                        placeholder="Nama brand"
                      />
                    </div>
                    <div className="flex flex-1 flex-col gap-1">
                      <Label htmlFor={`pic-${index}`} className="text-xs text-muted-foreground">
                        Nama PIC
                      </Label>
                      <Input
                        id={`pic-${index}`}
                        value={p.picName}
                        onChange={(e) =>
                          setPending((prev) =>
                            prev.map((item, i) => (i === index ? { ...item, picName: e.target.value } : item)),
                          )
                        }
                        placeholder="Nama PIC"
                      />
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => {
                pending.forEach((p) => URL.revokeObjectURL(p.previewUrl))
                setPending([])
              }}
              disabled={saving}
            >
              Batal
            </Button>
            <Button onClick={handleSubmit} disabled={saving || !allFilled}>
              {saving ? 'Menyimpan...' : `Simpan ${pending.length} Foto`}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
