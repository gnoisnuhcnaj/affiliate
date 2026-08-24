'use client'

import { useEffect, useState } from 'react'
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
} from '@/components/ui/dialog'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

export interface EditableProduct {
  id: string
  brand: string
  name: string
  shopeeLink: string
  tiktokLink: string | null
  picName: string
}

export function EditProductDialog({
  product,
  open,
  onClose,
  brandOptions,
  picOptions,
}: {
  product: EditableProduct | null
  open: boolean
  onClose: () => void
  brandOptions: string[]
  picOptions: string[]
}) {
  const router = useRouter()
  const [saving, setSaving] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [brand, setBrand] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [shopeeLink, setShopeeLink] = useState('')
  const [tiktokLink, setTiktokLink] = useState('')
  const [picName, setPicName] = useState<string | null>(null)

  // Re-seed the form each time a different product is opened.
  useEffect(() => {
    if (product && open) {
      setBrand(product.brand)
      setName(product.name)
      setShopeeLink(product.shopeeLink ?? '')
      setTiktokLink(product.tiktokLink ?? '')
      setPicName(product.picName || null)
      setAttempted(false)
    }
  }, [product, open])

  const nameFilled = name.trim().length > 0
  const brandFilled = brand !== null && brand.trim().length > 0
  const shopeeFilled = shopeeLink.trim().length > 0
  const picFilled = picName !== null && picName.trim().length > 0

  const handleSubmit = async () => {
    if (!product) return
    if (!nameFilled || !brandFilled || !shopeeFilled || !picFilled) {
      setAttempted(true)
      return
    }
    setSaving(true)
    try {
      const res = await fetch(`/api/products/${product.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          brand: brand!.trim(),
          shopeeLink: shopeeLink.trim(),
          tiktokLink: tiktokLink.trim(),
          picName: picName!.trim(),
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Gagal menyimpan produk')
        return
      }
      toast.success('Produk disimpan')
      onClose()
      router.refresh()
    } catch {
      toast.error('Gagal menyimpan produk')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit Produk</DialogTitle>
          <DialogDescription>
            Ubah data registry dan link produk langsung. Link afiliasi dikelola di detail produk.
          </DialogDescription>
        </DialogHeader>
        <FieldGroup>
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
            <FieldLabel htmlFor="edit-name">Nama produk</FieldLabel>
            <Input
              id="edit-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-invalid={(attempted && !nameFilled) || undefined}
            />
            {attempted && !nameFilled && <FieldError>Nama produk wajib diisi.</FieldError>}
          </Field>
          <Field data-invalid={attempted && !shopeeFilled}>
            <FieldLabel htmlFor="edit-shopee">Link produk Shopee</FieldLabel>
            <Input
              id="edit-shopee"
              value={shopeeLink}
              onChange={(e) => setShopeeLink(e.target.value)}
              placeholder="https://shopee.co.id/..."
              aria-invalid={(attempted && !shopeeFilled) || undefined}
            />
            {attempted && !shopeeFilled && <FieldError>Link produk Shopee wajib diisi.</FieldError>}
          </Field>
          <Field>
            <FieldLabel htmlFor="edit-tiktok">Link produk TikTok (opsional)</FieldLabel>
            <Input
              id="edit-tiktok"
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
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button onClick={handleSubmit} disabled={saving}>
            {saving ? 'Menyimpan...' : 'Simpan'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
