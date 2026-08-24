'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Autocomplete } from '@/components/autocomplete-combobox'
import { ProductPhotoPicker } from '@/components/product-photo-picker'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'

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
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button>+ Upload Foto</Button>
      </DialogTrigger>
      <DialogContent
        showCloseButton={false}
        className="w-fit max-w-none gap-0 border-0 bg-transparent p-0 ring-0 shadow-none sm:max-w-none [&>button]:hidden [&>[data-slot=dialog-overlay]]:bg-transparent"
      >
        {/* Same split composition as Register Produk: the standalone 9:16
            picker card outside the form card, stacked below lg. */}
        <div className="flex max-h-[calc(100dvh-2rem)] flex-col gap-6 overflow-y-auto lg:max-h-[min(calc(100dvh-120px),853px)] lg:flex-row lg:items-stretch lg:overflow-visible">
          <ProductPhotoPicker
            previewUrl={files.at(-1)?.previewUrl ?? null}
            onPickFiles={handlePickFiles}
            invalid={attempted && !filesFilled}
            multiple
            fileCount={files.length}
            label="foto"
          />

        {/* Right: the form card, stretched to match the photo card's height.
            Header lives INSIDE the form pane: title row with the close
            button, then the description. */}
        <div className="flex min-w-0 flex-col self-center overflow-hidden rounded-xl bg-popover text-popover-foreground ring-1 ring-foreground/10 shadow-lg sm:w-md lg:self-stretch">
          <div className="flex items-start justify-between gap-3 border-b p-6 pb-4">
            <div className="min-w-0">
              <DialogTitle className="text-lg">Upload Foto</DialogTitle>
              <DialogDescription>
                Pilih brand dan produk — link afiliasi terisi otomatis dari registry produk.
              </DialogDescription>
            </div>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Tutup"
              className="mt-0.5 shrink-0 text-muted-foreground hover:text-foreground"
              onClick={() => setOpen(false)}
            >
              ✕
            </Button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-6">
          <FieldGroup>
            <Field data-invalid={(attempted && !brandFilled) || undefined}>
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

            <Field data-invalid={(attempted && !productFilled) || undefined}>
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
              <FieldLabel>Link produk terdaftar</FieldLabel>
              {selectedProduct ? (
                <div className="flex flex-col gap-1 rounded-md border bg-muted/40 p-3 text-xs">
                  <span className="truncate" title={selectedProduct.shopeeLink}>
                    <span className="font-medium">Shopee:</span> {selectedProduct.shopeeLink}
                  </span>
                  <span className="truncate text-muted-foreground" title={selectedProduct.tiktokLink ?? ''}>
                    <span className="font-medium">TikTok:</span> {selectedProduct.tiktokLink ?? '—'}
                  </span>
                  <span className="text-muted-foreground">Komentar selalu memakai link live dari produk ini.</span>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">Pilih produk untuk melihat link-nya.</p>
              )}
            </Field>

            <Field data-invalid={(attempted && !picFilled) || undefined}>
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

            <Field data-invalid={(attempted && !filesFilled) || undefined}>
              <FieldLabel>Foto terpilih ({files.length})</FieldLabel>
              {files.length > 0 ? (
                <div className="grid grid-cols-4 gap-2">
                  {files.map((pending, index) => (
                    <button
                      type="button"
                      key={pending.previewUrl}
                      onClick={() => removeFile(index)}
                      title="Klik untuk hapus foto ini"
                      className="group relative cursor-pointer overflow-hidden rounded-lg ring-1 ring-transparent transition-shadow hover:ring-destructive/60"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={pending.previewUrl} alt={`Preview ${index + 1}`} className="aspect-square w-full object-cover" />
                      <span className="absolute top-1 right-1 hidden rounded-full bg-destructive px-1.5 py-0.5 text-[10px] font-semibold text-white group-hover:block">
                        ×
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">Belum ada foto — pilih lewat kartu 9:16 di kiri.</p>
              )}
              <p className="text-xs text-muted-foreground">Semua foto akan terkait ke produk yang dipilih. Klik thumbnail untuk menghapus.</p>
              {attempted && !filesFilled && <FieldError>Pilih minimal satu foto.</FieldError>}
            </Field>
          </FieldGroup>
          </div>
          <DialogFooter className="border-t p-6 pt-4">
            <Button onClick={handleSubmit} disabled={saving}>
              {saving ? 'Mengunggah...' : files.length > 0 ? `Upload ${files.length} Foto` : 'Upload'}
            </Button>
          </DialogFooter>
        </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
