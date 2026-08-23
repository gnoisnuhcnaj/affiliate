'use client'

import { useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Autocomplete } from '@/components/autocomplete-combobox'
import { Button } from '@/components/ui/button'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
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
  const [attempted, setAttempted] = useState(false)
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
  const brandFilled = brand !== null
  const productFilled = selectedProduct !== null
  const picFilled = picName !== null && picName.trim().length > 0
  const filesFilled = files.length > 0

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
    setAttempted(false)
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
    if (!canUpload) {
      setAttempted(true)
      return
    }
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
      let data: { added?: unknown[]; errors?: string[]; error?: string } | null = null
      try {
        data = await res.json()
      } catch {
        // Non-JSON body (e.g. an HTML error page from a 500)
      }
      if (!res.ok) {
        toast.error(data?.error ?? `Upload gagal (HTTP ${res.status})`)
        return
      }
      if (data?.added?.length) toast.success(`${data.added.length} foto masuk gallery`)
      for (const error of data?.errors ?? []) toast.error(error)
      resetForm()
      setOpen(false)
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? `Upload gagal: ${err.message}` : 'Upload gagal')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetTrigger asChild>
        <Button>+ Upload Foto</Button>
      </SheetTrigger>
      <SheetContent
        side="right"
        className="sm:max-w-md"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <SheetHeader>
          <SheetTitle>Upload Foto</SheetTitle>
          <SheetDescription>
            Pilih brand dan produk terlebih dahulu — link affiliate terisi otomatis dari registry produk.
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-1 flex-col overflow-y-auto p-4 pt-0">
          <FieldGroup>
            <Field data-invalid={attempted && !brandFilled}>
              <FieldLabel>Brand</FieldLabel>
              <Autocomplete
                options={brandOptions}
                value={brand}
                onChange={handleBrandChange}
                placeholder="Pilih brand"
                invalid={attempted && !brandFilled}
              />
              {brandOptions.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  Belum ada produk terdaftar.{' '}
                  <Link href="/brand-product" className="text-primary underline-offset-2 hover:underline">
                    Register produk dulu
                  </Link>
                  .
                </p>
              )}
              {attempted && !brandFilled && <FieldError>Pilih brand terlebih dahulu.</FieldError>}
            </Field>

            <Field data-invalid={attempted && !productFilled}>
              <FieldLabel>Nama produk</FieldLabel>
              <Autocomplete
                options={productOptions}
                value={productName}
                onChange={setProductName}
                placeholder={brand ? 'Pilih produk' : 'Pilih brand dulu'}
                invalid={attempted && !productFilled}
              />
              {brand && productOptions.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  Brand ini belum punya produk terdaftar.{' '}
                  <Link href="/brand-product" className="text-primary underline-offset-2 hover:underline">
                    Register produk dulu
                  </Link>
                  .
                </p>
              )}
              {attempted && !productFilled && <FieldError>Pilih produk terlebih dahulu.</FieldError>}
            </Field>

            <Field>
              <FieldLabel>Link affiliate</FieldLabel>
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
            </Field>

            <Field data-invalid={attempted && !picFilled}>
              <FieldLabel>Nama PIC</FieldLabel>
              <Autocomplete
                options={picOptions}
                value={picName}
                onChange={setPicName}
                placeholder="Pilih PIC atau ketik yang baru"
                allowCreate
                invalid={attempted && !picFilled}
              />
              {attempted && !picFilled && (
                <FieldError>Pilih PIC dari daftar, atau ketik nama baru lalu pilih “Baru: …”.</FieldError>
              )}
            </Field>

            <Field data-invalid={attempted && !filesFilled}>
              <FieldLabel>Foto</FieldLabel>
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
              {attempted && !filesFilled && <FieldError>Pilih minimal satu foto.</FieldError>}
            </Field>
          </FieldGroup>
        </div>

        <SheetFooter>
          <Button onClick={handleSubmit} disabled={saving} className="w-full">
            {saving ? 'Mengunggah...' : files.length > 0 ? `Upload ${files.length} Foto` : 'Upload'}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
