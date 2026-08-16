'use client'

import { useRef, useState } from 'react'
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const NEW_PIC_VALUE = '__new__'
const NEW_BRAND_VALUE = '__new__'

export function NewProductDialog({ picOptions, brandOptions }: { picOptions: string[]; brandOptions: string[] }) {
  const router = useRouter()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [brandSelect, setBrandSelect] = useState<string | undefined>(undefined)
  const [newBrandName, setNewBrandName] = useState('')
  const [name, setName] = useState('')
  const [shopeeLink, setShopeeLink] = useState('')
  const [tiktokLink, setTiktokLink] = useState('')
  const [picSelect, setPicSelect] = useState<string | undefined>(undefined)
  const [newPicName, setNewPicName] = useState('')

  const hasExistingBrands = brandOptions.length > 0
  const addingNewBrand = !hasExistingBrands || brandSelect === NEW_BRAND_VALUE
  const brand = addingNewBrand ? newBrandName.trim() : (brandSelect ?? '')

  const hasExistingPics = picOptions.length > 0
  const addingNewPic = !hasExistingPics || picSelect === NEW_PIC_VALUE
  const picName = addingNewPic ? newPicName.trim() : (picSelect ?? '')

  const requiredFilled =
    file !== null && brand.trim().length > 0 && name.trim().length > 0 && shopeeLink.trim().length > 0 && picName.length > 0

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
    setBrandSelect(undefined)
    setNewBrandName('')
    setName('')
    setShopeeLink('')
    setTiktokLink('')
    setPicSelect(undefined)
    setNewPicName('')
  }

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    if (!next) resetForm()
  }

  const handleSubmit = async () => {
    if (!file) return
    setSaving(true)
    try {
      const form = new FormData()
      form.append('photo', file)
      form.append('brand', brand.trim())
      form.append('name', name.trim())
      form.append('shopeeLink', shopeeLink.trim())
      form.append('tiktokLink', tiktokLink.trim())
      form.append('picName', picName)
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
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label>Foto produk</Label>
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
          </div>
          <div className="flex flex-col gap-2">
            <Label>Nama brand</Label>
            {hasExistingBrands ? (
              <Select value={brandSelect} onValueChange={setBrandSelect}>
                <SelectTrigger>
                  <SelectValue placeholder="Pilih brand" />
                </SelectTrigger>
                <SelectContent>
                  {brandOptions.map((option) => (
                    <SelectItem key={option} value={option}>
                      {option}
                    </SelectItem>
                  ))}
                  <SelectItem value={NEW_BRAND_VALUE}>+ Brand baru…</SelectItem>
                </SelectContent>
              </Select>
            ) : (
              <Input value={newBrandName} onChange={(e) => setNewBrandName(e.target.value)} placeholder="Livou" />
            )}
            {addingNewBrand && hasExistingBrands && (
              <Input value={newBrandName} onChange={(e) => setNewBrandName(e.target.value)} placeholder="Nama brand baru" />
            )}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="name">Nama produk</Label>
            <Input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Yellow Dress" />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="shopee">Link affiliate Shopee</Label>
            <Input id="shopee" value={shopeeLink} onChange={(e) => setShopeeLink(e.target.value)} placeholder="https://shopee.co.id/..." />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="tiktok">Link affiliate TikTok (opsional)</Label>
            <Input id="tiktok" value={tiktokLink} onChange={(e) => setTiktokLink(e.target.value)} placeholder="https://www.tiktok.com/shop/..." />
          </div>
          <div className="flex flex-col gap-2">
            <Label>PIC yang meregister</Label>
            {hasExistingPics ? (
              <Select value={picSelect} onValueChange={setPicSelect}>
                <SelectTrigger>
                  <SelectValue placeholder="Pilih PIC" />
                </SelectTrigger>
                <SelectContent>
                  {picOptions.map((pic) => (
                    <SelectItem key={pic} value={pic}>
                      {pic}
                    </SelectItem>
                  ))}
                  <SelectItem value={NEW_PIC_VALUE}>+ PIC baru…</SelectItem>
                </SelectContent>
              </Select>
            ) : (
              <Input value={newPicName} onChange={(e) => setNewPicName(e.target.value)} placeholder="Nama PIC" />
            )}
            {addingNewPic && hasExistingPics && (
              <Input value={newPicName} onChange={(e) => setNewPicName(e.target.value)} placeholder="Nama PIC baru" />
            )}
          </div>
        </div>
        <DialogFooter>
          <Button onClick={handleSubmit} disabled={saving || !requiredFilled}>
            {saving ? 'Menyimpan...' : 'Daftarkan'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
