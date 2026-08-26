'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Autocomplete } from '@/components/autocomplete-combobox'
import { GlowEffect } from '@/components/core/glow-effect'
import { ProductPhotoPicker } from '@/components/product-photo-picker'
import { ProductPhotoStrip } from '@/components/product-photo-strip'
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
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp']

export function NewProductDialog({ picOptions, brandOptions }: { picOptions: string[]; brandOptions: string[] }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [attempted, setAttempted] = useState(false)
  // Ordered photo queue: slot 0 is the Cover (products.photoFilename), the
  // rest become extraPhotos slides 2..N. `url` is a blob object URL for
  // preview/thumbnails; revoked on delete/reset.
  const [photos, setPhotos] = useState<Array<{ file: File; url: string }>>([])
  const [previewIndex, setPreviewIndex] = useState(0)
  const [brand, setBrand] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [shopeeLink, setShopeeLink] = useState('')
  const [tiktokLink, setTiktokLink] = useState('')
  const [picName, setPicName] = useState<string | null>(null)
  const [affiliateOptions, setAffiliateOptions] = useState<Array<{ id: string; name: string; platform: string }>>([])
  const [affiliateShopeeLink, setAffiliateShopeeLink] = useState('')
  const [affiliateShopeeAccountId, setAffiliateShopeeAccountId] = useState<string | null>(null)
  const [affiliateTiktokLink, setAffiliateTiktokLink] = useState('')
  const [affiliateTiktokAccountId, setAffiliateTiktokAccountId] = useState<string | null>(null)

  // Load registry Akun (shopee/tiktok owners, ADR-0009) while the dialog is open.
  useEffect(() => {
    if (!open) return
    let cancelled = false
    fetch('/api/accounts')
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return
        setAffiliateOptions(
          ((data.accounts ?? []) as Array<{ id: string; username: string; platform: string; archivedAt: string | null }>)
            .filter((a) => !a.archivedAt && (a.platform === 'shopee' || a.platform === 'tiktok'))
            .map((a) => ({ id: a.id, name: a.username, platform: a.platform })),
        )
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [open])

  const previewUrl = photos[previewIndex]?.url ?? null
  const photoFilled = photos.length > 0
  const brandFilled = brand !== null && brand.trim().length > 0
  const nameFilled = name.trim().length > 0
  const shopeeFilled = shopeeLink.trim().length > 0
  const picFilled = picName !== null && picName.trim().length > 0
  const requiredFilled = photoFilled && brandFilled && nameFilled && shopeeFilled && picFilled
  // Optional affiliate entries are pairwise: a link always needs its owner account.
  const shopeeAffiliateValid = Boolean(affiliateShopeeLink.trim()) === Boolean(affiliateShopeeAccountId)
  const tiktokAffiliateValid = Boolean(affiliateTiktokLink.trim()) === Boolean(affiliateTiktokAccountId)

  // Every pick APPENDS to the queue and the preview jumps to the newest slide.
  const handlePickFiles = useCallback((picked: FileList | null) => {
    if (!picked || picked.length === 0) return
    const accepted: Array<{ file: File; url: string }> = []
    for (const file of picked) {
      if (!ALLOWED_TYPES.includes(file.type)) {
        toast.error(`${file.name}: format foto harus JPG, PNG, atau WebP`)
        continue
      }
      accepted.push({ file, url: URL.createObjectURL(file) })
    }
    if (accepted.length === 0) return
    setPhotos((prev) => {
      setPreviewIndex(prev.length) // first appended slot becomes the previewed slide
      return [...prev, ...accepted]
    })
  }, [])

  // Remove the previewed slide; the index clamps so the next slide shows.
  const handleDeletePhoto = () => {
    setPhotos((prev) => {
      const victim = prev[previewIndex]
      if (!victim) return prev
      URL.revokeObjectURL(victim.url)
      const next = prev.filter((_, i) => i !== previewIndex)
      setPreviewIndex(Math.max(0, Math.min(previewIndex, next.length - 1)))
      return next
    })
  }

  // Motion Reorder hands us the finished queue. The preview follows the SAME
  // photo (tracked by object URL identity), not the same position — otherwise
  // a reorder followed by delete hits the wrong file.
  const handleReorder = (next: Array<{ file: File; url: string }>) => {
    const currentUrl = photos[previewIndex]?.url
    setPhotos(next)
    setPreviewIndex(Math.max(0, next.findIndex((p) => p.url === currentUrl)))
  }

  // Dialog-level arrow support: ↑/← previews the PREVIOUS slide, ↓/→ the
  // next — pure navigation, clamped at both ends. Reordering stays a drag &
  // drop affair on the strip. Skipped while typing or navigating a
  // combobox/select — their own arrow semantics win.
  const handleDialogKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowLeft' && e.key !== 'ArrowDown' && e.key !== 'ArrowRight') return
    if (photos.length < 2) return
    const target = e.target as HTMLElement | null
    if (target?.closest('input, textarea, select, [role="combobox"], [role="listbox"], [role="option"], [cmdk-input]')) return
    e.preventDefault()
    const delta = e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 1
    setPreviewIndex(Math.max(0, Math.min(photos.length - 1, previewIndex + delta)))
  }

  const resetForm = () => {
    for (const { url } of photos) URL.revokeObjectURL(url)
    setPhotos([])
    setPreviewIndex(0)
    setBrand(null)
    setName('')
    setShopeeLink('')
    setTiktokLink('')
    setPicName(null)
    setAffiliateShopeeLink('')
    setAffiliateShopeeAccountId(null)
    setAffiliateTiktokLink('')
    setAffiliateTiktokAccountId(null)
    setAttempted(false)
  }

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    if (!next) resetForm()
  }

  const handleSubmit = async () => {
    if (!requiredFilled || !shopeeAffiliateValid || !tiktokAffiliateValid) {
      setAttempted(true)
      return
    }
    if (photos.length === 0 || !brand || !picName) return
    setSaving(true)
    try {
      const form = new FormData()
      // Slot 0 is the Cover; the rest ride along as repeated extraPhotos
      // fields, appended in queue order (= slide order).
      form.append('photo', photos[0].file)
      for (const photo of photos.slice(1)) form.append('extraPhotos', photo.file)
      form.append('brand', brand.trim())
      form.append('name', name.trim())
      form.append('shopeeLink', shopeeLink.trim())
      form.append('tiktokLink', tiktokLink.trim())
      form.append('picName', picName.trim())
      if (affiliateShopeeLink.trim() && affiliateShopeeAccountId) {
        form.append('affiliateShopeeLink', affiliateShopeeLink.trim())
        form.append('affiliateShopeeAccountId', affiliateShopeeAccountId)
      }
      if (affiliateTiktokLink.trim() && affiliateTiktokAccountId) {
        form.append('affiliateTiktokLink', affiliateTiktokLink.trim())
        form.append('affiliateTiktokAccountId', affiliateTiktokAccountId)
      }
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
        {/* relative wrapper: the glow paints behind, the Button (relative)
            paints above it; Radix's trigger props land here and clicks on the
            button bubble up. */}
        <span className="relative inline-flex">
          <GlowEffect
            colors={['#FF5733', '#33FF57', '#3357FF', '#F1C40F']}
            mode="colorShift"
            blur="soft"
            duration={3}
            scale={0.9}
          />
          <Button className="relative">+ New Product</Button>
        </span>
      </DialogTrigger>
      <DialogContent
        onKeyDown={handleDialogKeyDown}
        showCloseButton={false}
        className="w-fit max-w-none gap-0 border-0 bg-transparent p-0 ring-0 shadow-none sm:max-w-none [&>button]:hidden [&>[data-slot=dialog-overlay]]:bg-transparent"
      >
        {/* Two SEPARATE cards: the standalone 9:16 photo picker (its own
            component, carousel-card look) and the form card. Side by side on
            wide screens, stacked (scrollable page) when the viewport is too
            narrow to fit both. */}
        {/* lg+ left padding reserves the floating strip's full footprint
            (w-36 thumb column + mr-5 gap = 10.25rem) INSIDE the dialog box,
            so the centered dialog centers [strip | card | form] as one
            composition — a smaller pad lets the strip hang outside and the
            whole thing reads shifted left. */}
        <div className="flex max-h-[calc(100dvh-2rem)] flex-col gap-6 overflow-y-auto lg:max-h-[min(calc(100dvh-120px),853px)] lg:flex-row lg:items-stretch lg:overflow-visible lg:pl-[10.25rem]">
          {/* The strip anchors to THIS wrapper (right-full = the picker card's
              left edge), not the two-card row. Below lg it degrades to an
              inline row under the picker — see ProductPhotoStrip. */}
          <div className="relative flex w-full max-w-[340px] shrink-0 flex-col items-center gap-3 self-center lg:h-[min(calc(100dvh-120px),853px)] lg:w-auto lg:max-w-none lg:self-auto">
          <ProductPhotoPicker
            previewUrl={previewUrl}
            onPickFiles={handlePickFiles}
            invalid={attempted && !photoFilled}
            label="foto produk"
            multiple
            fileCount={photos.length}
            onDelete={photos.length > 0 ? handleDeletePhoto : undefined}
          />
          <ProductPhotoStrip
            items={photos}
            selectedIndex={previewIndex}
            onSelect={setPreviewIndex}
            onReorder={handleReorder}
          />
          </div>

        {/* Right: the form card, stretched to match the photo card's height.
            Header lives INSIDE the form pane: title row with the close
            button, then the description. */}
        {/* shrink-0: in the stacked (<lg) column the flex algorithm would
            otherwise crush this card to its header (overflow-hidden then
            swallows every field) to satisfy the wrapper's max-h. */}
        <div className="flex min-w-0 shrink-0 flex-col self-center overflow-hidden rounded-xl bg-popover text-popover-foreground ring-1 ring-foreground/10 shadow-lg sm:w-md lg:self-stretch">
          <div className="flex items-start justify-between gap-3 border-b p-6 pb-4">
            <div className="min-w-0">
              <DialogTitle className="text-lg">Register Produk</DialogTitle>
              <DialogDescription>
                Daftarkan produk beserta foto 9:16 dan link. Link afiliasi opsional — isi bersama akun pemiliknya.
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
          <div className="min-h-0 flex-1 overflow-y-auto p-6 pb-2">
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
            <FieldLabel htmlFor="shopee">Link produk Shopee</FieldLabel>
            <Input
              id="shopee"
              value={shopeeLink}
              onChange={(e) => setShopeeLink(e.target.value)}
              placeholder="https://shopee.co.id/..."
              aria-invalid={(attempted && !shopeeFilled) || undefined}
            />
            {attempted && !shopeeFilled && <FieldError>Link produk Shopee wajib diisi.</FieldError>}
          </Field>
          <Field>
            <FieldLabel htmlFor="tiktok">Link produk TikTok (opsional)</FieldLabel>
            <Input
              id="tiktok"
              value={tiktokLink}
              onChange={(e) => setTiktokLink(e.target.value)}
              placeholder="https://www.tiktok.com/shop/..."
            />
          </Field>

          {/* Optional affiliate links with their owner account — pairwise: link needs its account */}
          <Field data-invalid={attempted && !shopeeAffiliateValid}>
            <FieldLabel htmlFor="affiliate-shopee">Link affiliate Shopee (opsional)</FieldLabel>
            <Input
              id="affiliate-shopee"
              value={affiliateShopeeLink}
              onChange={(e) => setAffiliateShopeeLink(e.target.value)}
              placeholder="https://s.shopee.co.id/..."
              aria-invalid={attempted && !shopeeAffiliateValid ? true : undefined}
            />
            <Select
              value={affiliateShopeeAccountId ?? undefined}
              onValueChange={setAffiliateShopeeAccountId}
            >
              <SelectTrigger className="w-full" aria-invalid={attempted && !shopeeAffiliateValid ? true : undefined}>
                <SelectValue placeholder="Akun affiliate pemilik link" />
              </SelectTrigger>
              <SelectContent>
                {affiliateOptions
                  .filter((a) => a.platform === 'shopee')
                  .map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
            {affiliateOptions.filter((a) => a.platform === 'shopee').length === 0 && (
              <p className="text-xs text-muted-foreground">
                Belum ada Akun Affiliate Shopee — daftarkan dulu di halaman Akun.
              </p>
            )}
            {attempted && !shopeeAffiliateValid && (
              <FieldError>Link dan akun affiliate harus diisi berpasangan.</FieldError>
            )}
          </Field>
          <Field data-invalid={attempted && !tiktokAffiliateValid}>
            <FieldLabel htmlFor="affiliate-tiktok">Link affiliate TikTok (opsional)</FieldLabel>
            <Input
              id="affiliate-tiktok"
              value={affiliateTiktokLink}
              onChange={(e) => setAffiliateTiktokLink(e.target.value)}
              placeholder="https://vt.tiktok.com/..."
              aria-invalid={attempted && !tiktokAffiliateValid ? true : undefined}
            />
            <Select
              value={affiliateTiktokAccountId ?? undefined}
              onValueChange={setAffiliateTiktokAccountId}
            >
              <SelectTrigger className="w-full" aria-invalid={attempted && !tiktokAffiliateValid ? true : undefined}>
                <SelectValue placeholder="Akun affiliate pemilik link" />
              </SelectTrigger>
              <SelectContent>
                {affiliateOptions
                  .filter((a) => a.platform === 'tiktok')
                  .map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
            {affiliateOptions.filter((a) => a.platform === 'tiktok').length === 0 && (
              <p className="text-xs text-muted-foreground">
                Belum ada Akun Affiliate TikTok — daftarkan dulu di halaman Akun.
              </p>
            )}
            {attempted && !tiktokAffiliateValid && (
              <FieldError>Link dan akun affiliate harus diisi berpasangan.</FieldError>
            )}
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
          </div>
          <DialogFooter className="border-t p-6 pt-4">
            <Button onClick={handleSubmit} disabled={saving}>
              {saving ? 'Menyimpan...' : 'Daftarkan'}
            </Button>
          </DialogFooter>
        </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
