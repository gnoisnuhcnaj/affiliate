'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Autocomplete } from '@/components/autocomplete-combobox'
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
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp']

export function NewProductDialog({ picOptions, brandOptions }: { picOptions: string[]; brandOptions: string[] }) {
  const router = useRouter()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [brand, setBrand] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [shopeeLink, setShopeeLink] = useState('')
  const [tiktokLink, setTiktokLink] = useState('')
  const [picName, setPicName] = useState<string | null>(null)

  const photoFilled = file !== null
  const brandFilled = brand !== null && brand.trim().length > 0
  const nameFilled = name.trim().length > 0
  const shopeeFilled = shopeeLink.trim().length > 0
  const picFilled = picName !== null && picName.trim().length > 0
  const requiredFilled = photoFilled && brandFilled && nameFilled && shopeeFilled && picFilled

  const handlePickFile = (picked: File | null) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    if (!picked) {
      setFile(null)
      setPreviewUrl(null)
      return
    }
    if (!ALLOWED_TYPES.includes(picked.type)) {
      toast.error('Format foto harus JPG, PNG, atau WebP')
      return
    }
    setFile(picked)
    setPreviewUrl(URL.createObjectURL(picked))
  }

  const resetForm = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setFile(null)
    setPreviewUrl(null)
    setBrand(null)
    setName('')
    setShopeeLink('')
    setTiktokLink('')
    setPicName(null)
    setAttempted(false)
  }

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    if (!next) resetForm()
  }

  const handleSubmit = async () => {
    if (!requiredFilled) {
      setAttempted(true)
      return
    }
    if (!file || !brand || !picName) return
    setSaving(true)
    try {
      const form = new FormData()
      form.append('photo', file)
      form.append('brand', brand.trim())
      form.append('name', name.trim())
      form.append('shopeeLink', shopeeLink.trim())
      form.append('tiktokLink', tiktokLink.trim())
      form.append('picName', picName.trim())
      const res = await fetch('/api/products', { method: 'POST', body: form })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Gagal mendaftarkan produk')
        return
      }
      toast.success(`${brand.trim()} — ${name.trim()} terdaftar`)
      resetForm()
      setOpen(false)
      router.refresh()
    } catch {
      toast.error('Gagal mendaftarkan produk')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button>+ Register Produk</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Register Produk</DialogTitle>
          <DialogDescription>
            Daftarkan produk brand beserta foto dan link affiliate. Link akan dipakai otomatis saat foto produk masuk Gallery.
          </DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <Field data-invalid={attempted && !photoFilled}>
            <FieldLabel>Foto produk</FieldLabel>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => handlePickFile(e.target.files?.[0] ?? null)}
            />
            {previewUrl ? (
              <div className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={previewUrl} alt="Preview foto produk" className="aspect-[4/5] w-20 rounded object-cover" />
                <Button
                  variant="outline"
                  onClick={() => {
                    handlePickFile(null)
                    if (fileInputRef.current) fileInputRef.current.value = ''
                  }}
                >
                  Ganti foto
                </Button>
              </div>
            ) : (
              <Button variant="outline" onClick={() => fileInputRef.current?.click()}>
                Pilih foto
              </Button>
            )}
            {attempted && !photoFilled && <FieldError>Pilih foto produk terlebih dahulu.</FieldError>}
          </Field>
          <Field data-invalid={attempted && !brandFilled}>
            <FieldLabel>Nama brand</FieldLabel>
            <Autocomplete
              options={brandOptions}
              value={brand}
              onChange={setBrand}
              placeholder="Pilih brand atau ketik yang baru"
              allowCreate
              invalid={attempted && !brandFilled}
            />
            {attempted && !brandFilled && (
              <FieldError>Pilih brand dari daftar, atau ketik nama baru lalu pilih “Baru: …”.</FieldError>
            )}
          </Field>
          <Field data-invalid={attempted && !nameFilled}>
            <FieldLabel htmlFor="name">Nama produk</FieldLabel>
            <Input
              id="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Yellow Dress"
              aria-invalid={(attempted && !nameFilled) || undefined}
            />
            {attempted && !nameFilled && <FieldError>Nama produk wajib diisi.</FieldError>}
          </Field>
          <Field data-invalid={attempted && !shopeeFilled}>
            <FieldLabel htmlFor="shopee">Link affiliate Shopee</FieldLabel>
            <Input
              id="shopee"
              value={shopeeLink}
              onChange={(e) => setShopeeLink(e.target.value)}
              placeholder="https://shopee.co.id/..."
              aria-invalid={(attempted && !shopeeFilled) || undefined}
            />
            {attempted && !shopeeFilled && <FieldError>Link affiliate Shopee wajib diisi.</FieldError>}
          </Field>
          <Field>
            <FieldLabel htmlFor="tiktok">Link affiliate TikTok (opsional)</FieldLabel>
            <Input
              id="tiktok"
              value={tiktokLink}
              onChange={(e) => setTiktokLink(e.target.value)}
              placeholder="https://www.tiktok.com/shop/..."
            />
          </Field>
          <Field data-invalid={attempted && !picFilled}>
            <FieldLabel>PIC yang meregister</FieldLabel>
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
        </FieldGroup>
        <DialogFooter>
          <Button onClick={handleSubmit} disabled={saving}>
            {saving ? 'Menyimpan...' : 'Daftarkan'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
