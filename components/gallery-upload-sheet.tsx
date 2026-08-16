'use client'

import { useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Autocomplete } from '@/components/autocomplete-combobox'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp']

export interface UploadableProduct {
  id: string
  brand: string
  name: string
  shopeeLink: string
  tiktokLink: string | null
}

interface PendingFile {
  file: File
  previewUrl: string
}

export function GalleryUploadSheet({ products, picOptions }: { products: UploadableProduct[]; picOptions: string[] }) {
  const router = useRouter()
  const inputRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [brand, setBrand] = useState<string | null>(null)
  const [productName, setProductName] = useState<string | null>(null)
  const [picName, setPicName] = useState<string | null>(null)
  const [files, setFiles] = useState<PendingFile[]>([])

  // Only brands that have at least one registered product can be picked.
  const brandOptions = useMemo(() => [...new Set(products.map((p) => p.brand))].sort(), [products])
  const productsOfBrand = useMemo(
    () => (brand ? products.filter((p) => p.brand === brand) : []),
    [products, brand],
  )
  const productOptions = useMemo(() => productsOfBrand.map((p) => p.name).sort(), [productsOfBrand])
  const selectedProduct = productsOfBrand.find((p) => p.name === productName) ?? null

  const canUpload = selectedProduct !== null && picName !== null && picName.trim().length > 0 && files.length > 0

  const handlePickFiles = (picked: FileList | null) => {
    if (!picked || picked.length === 0) return
    const next: PendingFile[] = []
    for (const file of Array.from(picked)) {
      if (!ALLOWED_TYPES.includes(file.type)) {
        toast.error(`${file.name}: format harus JPG, PNG, atau WebP`)
        continue
      }
      next.push({ file, previewUrl: URL.createObjectURL(file) })
    }
    if (next.length > 0) setFiles((prev) => [...prev, ...next])
    if (inputRef.current) inputRef.current.value = ''
  }

  const removeFile = (index: number) => {
    setFiles((prev) => {
      const removed = prev[index]
      if (removed) URL.revokeObjectURL(removed.previewUrl)
      return prev.filter((_, i) => i !== index)
    })
  }

  const resetForm = () => {
    files.forEach((f) => URL.revokeObjectURL(f.previewUrl))
    setFiles([])
    setBrand(null)
    setProductName(null)
    setPicName(null)
  }

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    if (!next) resetForm()
  }

  const handleBrandChange = (next: string | null) => {
    setBrand(next)
    setProductName(null) // cascade: a different brand invalidates the product
  }

  const handleSubmit = async () => {
    if (!selectedProduct || !picName) return
    setSaving(true)
    try {
      const form = new FormData()
      form.append('productId', selectedProduct.id)
      for (const pending of files) {
        form.append('photos', pending.file)
        form.append('pics', picName.trim())
      }
      const res = await fetch('/api/photos', { method: 'POST', body: form })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Upload gagal')
        return
      }
      if (data.added?.length > 0) toast.success(`${data.added.length} foto masuk gallery`)
      for (const error of data.errors ?? []) toast.error(error)
      resetForm()
      setOpen(false)
      router.refresh()
    } catch {
      toast.error('Upload gagal')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetTrigger asChild>
        <Button>+ Upload Foto</Button>
      </SheetTrigger>
      <SheetContent side="right" className="sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Upload Foto</SheetTitle>
          <SheetDescription>
            Pilih brand dan produk terlebih dahulu — link affiliate terisi otomatis dari registry produk.
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4 pt-0">
          <div className="flex flex-col gap-2">
            <Label>Brand</Label>
            <Autocomplete options={brandOptions} value={brand} onChange={handleBrandChange} placeholder="Pilih brand" />
            {brandOptions.length === 0 && (
              <p className="text-xs text-muted-foreground">
                Belum ada produk terdaftar.{' '}
                <Link href="/products" className="text-primary underline-offset-2 hover:underline">
                  Register produk dulu
                </Link>
                .
              </p>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <Label>Nama produk</Label>
            <Autocomplete
              options={productOptions}
              value={productName}
              onChange={setProductName}
              placeholder={brand ? 'Pilih produk' : 'Pilih brand dulu'}
            />
            {brand && productOptions.length === 0 && (
              <p className="text-xs text-muted-foreground">
                Brand ini belum punya produk terdaftar.{' '}
                <Link href="/products" className="text-primary underline-offset-2 hover:underline">
                  Register produk dulu
                </Link>
                .
              </p>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <Label>Link affiliate</Label>
            {selectedProduct ? (
              <div className="flex flex-col gap-1 rounded-md border bg-muted/40 p-3 text-xs">
                <span className="truncate" title={selectedProduct.shopeeLink}>
                  <span className="font-medium">Shopee:</span> {selectedProduct.shopeeLink}
                </span>
                <span className="truncate text-muted-foreground" title={selectedProduct.tiktokLink ?? ''}>
                  <span className="font-medium">TikTok:</span> {selectedProduct.tiktokLink ?? '—'}
                </span>
                <span className="text-muted-foreground">Link terisi otomatis dari produk dan tidak bisa diubah.</span>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Pilih produk untuk melihat link affiliate-nya.</p>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <Label>Nama PIC</Label>
            <Autocomplete
              options={picOptions}
              value={picName}
              onChange={setPicName}
              placeholder="Pilih PIC atau ketik yang baru"
              allowCreate
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label>Foto</Label>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => handlePickFiles(e.target.files)}
            />
            <Button variant="outline" onClick={() => inputRef.current?.click()}>
              Pilih file foto
            </Button>
            {files.length > 0 && (
              <div className="grid grid-cols-3 gap-2">
                {files.map((pending, index) => (
                  <div key={pending.previewUrl} className="group relative">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={pending.previewUrl} alt={`Preview ${index + 1}`} className="aspect-[4/5] w-full rounded object-cover" />
                    <Button
                      type="button"
                      variant="destructive"
                      size="icon-xs"
                      onClick={() => removeFile(index)}
                      className="absolute top-1 right-1 rounded-full"
                      aria-label={`Hapus preview ${index + 1}`}
                    >
                      ×
                    </Button>
                  </div>
                ))}
              </div>
            )}
            <p className="text-xs text-muted-foreground">Semua foto di sesi ini akan terkait ke produk yang dipilih.</p>
          </div>
        </div>

        <SheetFooter>
          <Button onClick={handleSubmit} disabled={saving || !canUpload} className="w-full">
            {saving ? 'Mengunggah...' : files.length > 0 ? `Upload ${files.length} Foto` : 'Upload'}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
