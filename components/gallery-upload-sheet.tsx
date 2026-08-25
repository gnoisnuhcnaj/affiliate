'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowDown, ArrowUp, X } from 'lucide-react'
import { toast } from 'sonner'
import { Autocomplete } from '@/components/autocomplete-combobox'
import { GlowEffect } from '@/components/core/glow-effect'
import { ProductPhotoPicker } from '@/components/product-photo-picker'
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
import { Progress } from '@/components/ui/progress'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { JENIS_LABELS } from '@/lib/photos'
import { MAX_VIDEO_BYTES } from '@/lib/video-upload'
import { uploadVideoMultipart, type VideoUploadEndpoints } from '@/components/video-upload-client'

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp']

/** Staging endpoints for the reel multipart upload (moved out of /api/contents). */
const VIDEO_ENDPOINTS: VideoUploadEndpoints = {
  initiate: '/api/videos/initiate',
  complete: '/api/videos/complete',
  abort: '/api/videos/abort',
}

type Jenis = 'single_photo' | 'carousel' | 'reel'
const JENIS_OPTIONS: Jenis[] = ['single_photo', 'carousel', 'reel']

/** One picked carousel slide: the File plus its local preview URL. */
interface SlideDraft {
  file: File
  url: string
}

export interface UploadableProduct {
  id: string
  brand: string
  name: string
  shopeeLink: string
  tiktokLink: string | null
}

/**
 * "+ New Content" registration dialog. One library item per submit:
 * - single photo keeps the classic brand/product/PIC batch flow,
 * - carousel uploads ordered slides (first = cover),
 * - reel stages a video via presigned multipart then references its key.
 */
export function NewContentSheet({ products, picOptions }: { products: UploadableProduct[]; picOptions: string[] }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [attempted, setAttempted] = useState(false)

  // Shared fields
  const [jenis, setJenis] = useState<Jenis>('single_photo')
  const [judul, setJudul] = useState('')
  const [gdriveLink, setGdriveLink] = useState('')
  const [picName, setPicName] = useState<string | null>(null)

  // Carousel media: ordered drafts, first entry becomes the cover.
  const [slides, setSlides] = useState<SlideDraft[]>([])

  // Reel media: picked file + staged storage key after the multipart upload.
  const [videoFile, setVideoFile] = useState<File | null>(null)
  const [stagedKey, setStagedKey] = useState<string | null>(null)
  const [videoProgress, setVideoProgress] = useState<number | null>(null)

  // Single-photo fields (classic flow)
  const [brand, setBrand] = useState<string | null>(null)
  const [productName, setProductName] = useState<string | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)

  // Only brands that have at least one registered product can be picked.
  const brandOptions = useMemo(() => [...new Set(products.map((p) => p.brand))].sort(), [products])
  const productsOfBrand = useMemo(
    () => (brand ? products.filter((p) => p.brand === brand) : []),
    [products, brand],
  )
  const productOptions = useMemo(() => productsOfBrand.map((p) => p.name).sort(), [productsOfBrand])
  const selectedProduct = productsOfBrand.find((p) => p.name === productName) ?? null

  // Required-field map per jenis — drives both gating and FieldErrors.
  const filled = {
    brand: brand !== null,
    product: selectedProduct !== null,
    pic: picName !== null && picName.trim().length > 0,
    file: file !== null,
    judul: judul.trim().length > 0,
    slides: slides.length > 0,
    video: videoFile !== null || stagedKey !== null,
  }
  const requiredFor = (j: Jenis) =>
    j === 'single_photo'
      ? ['brand', 'product', 'pic', 'file'] as const
      : j === 'carousel'
        ? ['judul', 'slides'] as const
        : ['judul', 'video'] as const
  const missingRequired = requiredFor(jenis).some((key) => !filled[key])

  /** Single-photo pick: a new pick replaces the previous one (Register Produk semantics). */
  const handlePickFiles = (picked: FileList | null) => {
    const pickedFile = picked?.[0] ?? null
    if (!pickedFile) return
    if (!ALLOWED_TYPES.includes(pickedFile.type)) {
      toast.error('Format foto harus JPG, PNG, atau WebP')
      return
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setFile(pickedFile)
    setPreviewUrl(URL.createObjectURL(pickedFile))
  }

  const handlePickSlides = (picked: FileList | null) => {
    if (!picked) return
    const added: SlideDraft[] = []
    for (const f of picked) {
      if (!ALLOWED_TYPES.includes(f.type)) {
        toast.error(`${f.name}: format harus JPG, PNG, atau WebP`)
        continue
      }
      added.push({ file: f, url: URL.createObjectURL(f) })
    }
    setSlides((prev) => [...prev, ...added])
  }

  const moveSlide = (index: number, delta: -1 | 1) => {
    setSlides((prev) => {
      const next = [...prev]
      const target = index + delta
      if (target < 0 || target >= next.length) return prev
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
  }

  const removeSlide = (index: number) => {
    setSlides((prev) => {
      URL.revokeObjectURL(prev[index].url)
      return prev.filter((_, i) => i !== index)
    })
  }

  const handlePickVideo = (picked: FileList | null) => {
    const pickedFile = picked?.[0] ?? null
    if (!pickedFile) return
    if (stagedKey) setStagedKey(null) // a new pick invalidates any staged upload
    if (pickedFile.size > MAX_VIDEO_BYTES) {
      toast.error('Ukuran video maksimal 500MB')
      return
    }
    setVideoFile(pickedFile)
  }

  const resetForm = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    for (const s of slides) URL.revokeObjectURL(s.url)
    setJenis('single_photo')
    setJudul('')
    setGdriveLink('')
    setPicName(null)
    setSlides([])
    setVideoFile(null)
    setStagedKey(null)
    setVideoProgress(null)
    setFile(null)
    setPreviewUrl(null)
    setBrand(null)
    setProductName(null)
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
    if (missingRequired) {
      setAttempted(true)
      return
    }
    setSaving(true)
    try {
      const form = new FormData()
      form.append('jenis', jenis)
      if (jenis !== 'single_photo') {
        form.append('judul', judul.trim())
        if (gdriveLink.trim()) form.append('gdriveLink', gdriveLink.trim())
        if (picName?.trim()) form.append('pic', picName.trim())
      }

      if (jenis === 'single_photo') {
        if (!selectedProduct || !picName) return
        form.append('productId', selectedProduct.id)
        form.append('photos', file!)
        form.append('pics', picName.trim())
      } else if (jenis === 'carousel') {
        for (const slide of slides) form.append('photos', slide.file)
      } else {
        let key = stagedKey
        if (!key && videoFile) {
          // Stage first: presigned parts go straight client→bucket; only a
          // completed key is referenced by POST /api/photos.
          key = await uploadVideoMultipart(videoFile, VIDEO_ENDPOINTS, setVideoProgress)
          setStagedKey(key)
        }
        if (!key) {
          toast.error('Video belum selesai diunggah')
          return
        }
        form.append('videoFilename', key)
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
      toast.success(jenis === 'single_photo' ? 'Foto masuk gallery' : 'Content tersimpan')
      for (const error of data?.errors ?? []) toast.error(error)
      resetForm()
      setOpen(false)
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? `Upload gagal: ${err.message}` : 'Upload gagal')
    } finally {
      setSaving(false)
      setVideoProgress(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        {/* relative wrapper + backdrop GlowEffect — same recipe as the
            "+ New Product" trigger in new-product-dialog.tsx. */}
        <span className="relative inline-flex">
          <GlowEffect
            colors={['#FF5733', '#33FF57', '#3357FF', '#F1C40F']}
            mode="colorShift"
            blur="soft"
            duration={3}
            scale={0.9}
          />
          <Button className="relative">+ New Content</Button>
        </span>
      </DialogTrigger>

      {jenis === 'single_photo' ? (
        <SinglePhotoContent
          open={open}
          saving={saving}
          attempted={attempted}
          filled={filled}
          brandOptions={brandOptions}
          productOptions={productOptions}
          selectedProduct={selectedProduct}
          picOptions={picOptions}
          previewUrl={previewUrl}
          brand={brand}
          productName={productName}
          picName={picName}
          jenis={jenis}
          onJenisChange={setJenis}
          onClose={() => setOpen(false)}
          onSubmit={handleSubmit}
          onPickFiles={handlePickFiles}
          onBrandChange={handleBrandChange}
          onProductNameChange={setProductName}
          onPicChange={setPicName}
        />
      ) : (
        <MediaItemContent
          jenis={jenis}
          saving={saving}
          attempted={attempted}
          filled={filled}
          judul={judul}
          gdriveLink={gdriveLink}
          picOptions={picOptions}
          picName={picName}
          slides={slides}
          videoFile={videoFile}
          videoProgress={videoProgress}
          onJenisChange={setJenis}
          onJudulChange={setJudul}
          onGdriveChange={setGdriveLink}
          onPicChange={setPicName}
          onPickSlides={handlePickSlides}
          onMoveSlide={moveSlide}
          onRemoveSlide={removeSlide}
          onPickVideo={handlePickVideo}
          onClose={() => setOpen(false)}
          onSubmit={handleSubmit}
        />
      )}
    </Dialog>
  )
}

/** Shared Jenis selector rendered inside every dialog variant. */
function JenisField({ value, onChange }: { value: Jenis; onChange: (j: Jenis) => void }) {
  return (
    <Field>
      <FieldLabel>Jenis konten</FieldLabel>
      <Select value={value} onValueChange={(v) => onChange(v as Jenis)}>
        <SelectTrigger className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {JENIS_OPTIONS.map((j) => (
            <SelectItem key={j} value={j}>
              {JENIS_LABELS[j]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  )
}

interface CommonProps {
  open: boolean
  saving: boolean
  attempted: boolean
  jenis: Jenis
  filled: Record<string, boolean>
  onJenisChange: (j: Jenis) => void
  onClose: () => void
  onSubmit: () => void
}

/** Classic single-photo layout: split composition with the 9:16 picker card. */
function SinglePhotoContent(
  props: CommonProps & {
    brandOptions: string[]
    productOptions: string[]
    selectedProduct: UploadableProduct | null
    picOptions: string[]
    previewUrl: string | null
    brand: string | null
    productName: string | null
    picName: string | null
    onPickFiles: (files: FileList | null) => void
    onBrandChange: (b: string | null) => void
    onProductNameChange: (p: string | null) => void
    onPicChange: (p: string | null) => void
  },
) {
  const { attempted, filled, brandOptions, productOptions, selectedProduct, picOptions, previewUrl } = props
  return (
    <DialogContent
      showCloseButton={false}
      className="w-fit max-w-none gap-0 border-0 bg-transparent p-0 ring-0 shadow-none sm:max-w-none [&>button]:hidden [&>[data-slot=dialog-overlay]]:bg-transparent"
    >
      {/* Same split composition as Register Produk: the standalone 9:16
          picker card outside the form card, stacked below lg. */}
      <div className="flex max-h-[calc(100dvh-2rem)] flex-col gap-6 overflow-y-auto lg:max-h-[min(calc(100dvh-120px),853px)] lg:flex-row lg:items-stretch lg:overflow-visible">
        <ProductPhotoPicker
          previewUrl={previewUrl}
          onPickFiles={props.onPickFiles}
          invalid={attempted && !filled.file}
          label="foto"
        />

      {/* Right: the form card, stretched to match the photo card's height.
          Header lives INSIDE the form pane: title row with the close
          button, then the description. */}
      {/* shrink-0: in the stacked (<lg) column the flex algorithm would
          otherwise crush this card to its header (overflow-hidden then
          swallows every field) to satisfy the wrapper's max-h. */}
      <div className="flex min-w-0 shrink-0 flex-col self-center overflow-hidden rounded-xl bg-popover text-popover-foreground ring-1 ring-foreground/10 shadow-lg sm:w-md lg:self-stretch">
        <div className="flex items-start justify-between gap-3 border-b p-6 pb-4">
          <div className="min-w-0">
            <DialogTitle className="text-lg">+ New Content</DialogTitle>
            <DialogDescription>
              Pilih brand dan produk lalu unggah satu foto 9:16.
            </DialogDescription>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Tutup"
            className="mt-0.5 shrink-0 text-muted-foreground hover:text-foreground"
            onClick={props.onClose}
          >
            ✕
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-6">
        <FieldGroup>
          <JenisField value={props.jenis} onChange={props.onJenisChange} />

          <Field data-invalid={(attempted && !filled.brand) || undefined}>
            <FieldLabel>Brand</FieldLabel>
            <Autocomplete
              options={brandOptions}
              value={props.brand}
              onChange={props.onBrandChange}
              placeholder="Pilih brand"
              invalid={attempted && !filled.brand}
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
            {attempted && !filled.brand && <FieldError>Pilih brand terlebih dahulu.</FieldError>}
          </Field>

          <Field data-invalid={(attempted && !filled.product) || undefined}>
            <FieldLabel>Nama produk</FieldLabel>
            <Autocomplete
              options={productOptions}
              value={props.productName}
              onChange={props.onProductNameChange}
              placeholder={brandOptions.length > 0 ? 'Pilih produk' : 'Pilih brand dulu'}
              invalid={attempted && !filled.product}
            />
            {attempted && !filled.product && <FieldError>Pilih produk terlebih dahulu.</FieldError>}
          </Field>

          <Field>
            <FieldLabel>Link katalog langsung</FieldLabel>
            {selectedProduct ? (
              <div className="flex flex-col gap-1 rounded-md border bg-muted/40 p-3 text-xs">
                <span className="truncate" title={selectedProduct.shopeeLink}>
                  <span className="font-medium">Shopee:</span> {selectedProduct.shopeeLink}
                </span>
                <span className="truncate text-muted-foreground" title={selectedProduct.tiktokLink ?? ''}>
                  <span className="font-medium">TikTok:</span> {selectedProduct.tiktokLink ?? '—'}
                </span>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Pilih produk untuk melihat link-nya.</p>
            )}
          </Field>

          <Field data-invalid={(attempted && !filled.pic) || undefined}>
            <FieldLabel>Nama PIC</FieldLabel>
            <Autocomplete
              options={picOptions}
              value={props.picName}
              onChange={props.onPicChange}
              placeholder="Pilih PIC atau ketik yang baru"
              allowCreate
              invalid={attempted && !filled.pic}
            />
            {attempted && !filled.pic && (
              <FieldError>Pilih PIC dari daftar, atau ketik nama baru lalu pilih “Baru: …”.</FieldError>
            )}
          </Field>

          {attempted && !filled.file && <FieldError>Pilih foto terlebih dahulu.</FieldError>}
        </FieldGroup>
        </div>
        <DialogFooter className="border-t p-6 pt-4">
          <Button onClick={props.onSubmit} disabled={props.saving}>
            {props.saving ? 'Mengunggah...' : 'Upload'}
          </Button>
        </DialogFooter>
      </div>
      </div>
    </DialogContent>
  )
}

/** Carousel/reel layout: one compact form card. */
function MediaItemContent(
  props: Omit<CommonProps, 'open'> & {
    judul: string
    gdriveLink: string
    picOptions: string[]
    picName: string | null
    slides: SlideDraft[]
    videoFile: File | null
    videoProgress: number | null
    onJudulChange: (v: string) => void
    onGdriveChange: (v: string) => void
    onPicChange: (p: string | null) => void
    onPickSlides: (files: FileList | null) => void
    onMoveSlide: (index: number, delta: -1 | 1) => void
    onRemoveSlide: (index: number) => void
    onPickVideo: (files: FileList | null) => void
  },
) {
  const { jenis, attempted, filled } = props
  const isCarousel = jenis === 'carousel'

  return (
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>+ New Content</DialogTitle>
        <DialogDescription>
          {isCarousel
            ? 'Unggah slide berurutan — foto pertama menjadi cover.'
            : 'Unggah satu file video untuk reels.'}
        </DialogDescription>
      </DialogHeader>
      <FieldGroup>
        <JenisField value={jenis} onChange={props.onJenisChange} />

        <Field data-invalid={attempted && !filled.judul ? true : undefined}>
          <FieldLabel htmlFor="new-content-judul">Judul</FieldLabel>
          <Input
            id="new-content-judul"
            value={props.judul}
            onChange={(e) => props.onJudulChange(e.target.value)}
            placeholder="Nama konten untuk identifikasi"
            aria-invalid={attempted && !filled.judul ? true : undefined}
          />
          {attempted && !filled.judul && <FieldError>Judul wajib diisi untuk carousel dan reel.</FieldError>}
        </Field>

        {isCarousel ? (
          <Field data-invalid={attempted && !filled.slides ? true : undefined}>
            <FieldLabel htmlFor="new-content-slides">Slide ({props.slides.length} dipilih)</FieldLabel>
            <Input
              id="new-content-slides"
              type="file"
              accept={ALLOWED_TYPES.join(',')}
              multiple
              onChange={(e) => {
                props.onPickSlides(e.target.files)
                e.target.value = ''
              }}
              aria-invalid={attempted && !filled.slides ? true : undefined}
            />
            {props.slides.length > 0 && (
              <ol className="flex flex-col gap-2">
                {props.slides.map((slide, i) => (
                  <li key={slide.url} className="flex items-center gap-2 rounded-md border p-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={slide.url} alt={`Slide ${i + 1}`} className="h-10 w-10 rounded object-cover" />
                    <span className="min-w-0 flex-1 truncate text-sm">
                      {i === 0 ? 'Cover' : `Slide ${i + 1}`} — {slide.file.name}
                    </span>
                    <Button variant="ghost" size="icon-sm" aria-label="Naikkan urutan" disabled={i === 0} onClick={() => props.onMoveSlide(i, -1)}>
                      <ArrowUp />
                    </Button>
                    <Button variant="ghost" size="icon-sm" aria-label="Turunkan urutan" disabled={i === props.slides.length - 1} onClick={() => props.onMoveSlide(i, 1)}>
                      <ArrowDown />
                    </Button>
                    <Button variant="ghost" size="icon-sm" aria-label="Hapus slide" onClick={() => props.onRemoveSlide(i)}>
                      <X />
                    </Button>
                  </li>
                ))}
              </ol>
            )}
            {attempted && !filled.slides && <FieldError>Pilih minimal satu slide.</FieldError>}
          </Field>
        ) : (
          <Field data-invalid={attempted && !filled.video ? true : undefined}>
            <FieldLabel htmlFor="new-content-video">File video</FieldLabel>
            <Input
              id="new-content-video"
              type="file"
              accept="video/mp4,video/webm,video/quicktime"
              onChange={(e) => {
                props.onPickVideo(e.target.files)
                e.target.value = ''
              }}
              aria-invalid={attempted && !filled.video ? true : undefined}
            />
            {props.videoFile && (
              <p className="text-xs text-muted-foreground">
                {props.videoFile.name} — {(props.videoFile.size / (1024 * 1024)).toFixed(1)}MB (maks 500MB)
              </p>
            )}
            {props.videoProgress !== null && (
              <Progress value={props.videoProgress} aria-label="Progres unggah video" />
            )}
            {attempted && !filled.video && <FieldError>Pilih file video terlebih dahulu.</FieldError>}
          </Field>
        )}

        <Field>
          <FieldLabel htmlFor="new-content-gdrive">Link GDrive (opsional)</FieldLabel>
          <Input
            id="new-content-gdrive"
            value={props.gdriveLink}
            onChange={(e) => props.onGdriveChange(e.target.value)}
            placeholder="Arsip mentahan / file editan"
          />
        </Field>

        <Field>
          <FieldLabel>PIC (opsional)</FieldLabel>
          <Autocomplete
            options={props.picOptions}
            value={props.picName}
            onChange={props.onPicChange}
            placeholder="Pilih PIC atau ketik yang baru"
            allowCreate
          />
        </Field>
      </FieldGroup>
      <DialogFooter>
        <Button onClick={props.onSubmit} disabled={props.saving}>
          {props.saving ? 'Menyimpan...' : 'Simpan'}
        </Button>
      </DialogFooter>
    </DialogContent>
  )
}
