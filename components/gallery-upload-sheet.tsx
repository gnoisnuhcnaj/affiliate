'use client'

import { useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTheme } from 'next-themes'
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
  // Which slide the preview pane shows (strip selection follows the same
  // photo across reorders — tracked by object-URL identity).
  const [previewIndex, setPreviewIndex] = useState(0)

  // Reel media: picked file + staged storage key after the multipart upload.
  const [videoFile, setVideoFile] = useState<File | null>(null)
  const [stagedKey, setStagedKey] = useState<string | null>(null)
  const [videoProgress, setVideoProgress] = useState<number | null>(null)
  // Local playback URL for the reel preview card — created/revoked in the
  // pick handlers, same ownership pattern as the single-photo previewUrl.
  const [videoUrl, setVideoUrl] = useState<string | null>(null)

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
    if (added.length === 0) return
    setSlides((prev) => {
      setPreviewIndex(prev.length) // the newest slide becomes the previewed one
      return [...prev, ...added]
    })
  }

  // Delete the PREVIEWED slide; the index clamps so the next slide shows.
  const deleteSelectedSlide = () => {
    setSlides((prev) => {
      const victim = prev[previewIndex]
      if (!victim) return prev
      URL.revokeObjectURL(victim.url)
      const next = prev.filter((_, i) => i !== previewIndex)
      setPreviewIndex(Math.max(0, Math.min(previewIndex, next.length - 1)))
      return next
    })
  }

  // Motion Reorder hands back the finished queue. The preview follows the SAME
  // photo (object-URL identity), not the same position — otherwise a reorder
  // followed by delete would hit the wrong file.
  const reorderSlides = (next: SlideDraft[]) => {
    const currentUrl = slides[previewIndex]?.url
    setSlides(next)
    setPreviewIndex(Math.max(0, next.findIndex((s) => s.url === currentUrl)))
  }

  const handlePickVideo = (picked: FileList | null) => {
    const pickedFile = picked?.[0] ?? null
    if (!pickedFile) return
    if (stagedKey) setStagedKey(null) // a new pick invalidates any staged upload
    if (pickedFile.size > MAX_VIDEO_BYTES) {
      toast.error('Ukuran video maksimal 500MB')
      return
    }
    if (videoUrl) URL.revokeObjectURL(videoUrl)
    setVideoFile(pickedFile)
    setVideoUrl(URL.createObjectURL(pickedFile))
  }

  const resetForm = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    for (const s of slides) URL.revokeObjectURL(s.url)
    setJenis('single_photo')
    setJudul('')
    setGdriveLink('')
    setPicName(null)
    setSlides([])
    setPreviewIndex(0)
    if (videoUrl) URL.revokeObjectURL(videoUrl)
    setVideoFile(null)
    setVideoUrl(null)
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
          previewIndex={previewIndex}
          videoFile={videoFile}
          videoUrl={videoUrl}
          videoProgress={videoProgress}
          onJenisChange={setJenis}
          onJudulChange={setJudul}
          onGdriveChange={setGdriveLink}
          onPicChange={setPicName}
          onPickSlides={handlePickSlides}
          onSelectSlide={setPreviewIndex}
          onReorderSlides={reorderSlides}
          onDeleteSlide={deleteSelectedSlide}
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

/**
 * Carousel/reel layout: the SAME split composition as Register Produk /
 * Single Photo — preview card left, form card right. Carousel adds the
 * ProductPhotoStrip (identical design to /brand-product registration)
 * hanging beside the card and owns selection/reorder via the strip; reel
 * gets a plain video preview pane with no strip.
 */
function MediaItemContent(
  props: Omit<CommonProps, 'open'> & {
    judul: string
    gdriveLink: string
    picOptions: string[]
    picName: string | null
    slides: SlideDraft[]
    previewIndex: number
    videoFile: File | null
    videoUrl: string | null
    videoProgress: number | null
    onJudulChange: (v: string) => void
    onGdriveChange: (v: string) => void
    onPicChange: (p: string | null) => void
    onPickSlides: (files: FileList | null) => void
    onSelectSlide: (index: number) => void
    onReorderSlides: (next: SlideDraft[]) => void
    onDeleteSlide: () => void
    onPickVideo: (files: FileList | null) => void
  },
) {
  const { jenis, attempted, filled } = props
  const isCarousel = jenis === 'carousel'

  return (
    <DialogContent
      showCloseButton={false}
      className="w-fit max-w-none gap-0 border-0 bg-transparent p-0 ring-0 shadow-none sm:max-w-none [&>button]:hidden [&>[data-slot=dialog-overlay]]:bg-transparent"
    >
      <div
        className={`flex max-h-[calc(100dvh-2rem)] flex-col gap-6 overflow-y-auto lg:max-h-[min(calc(100dvh-120px),853px)] lg:flex-row lg:items-stretch lg:overflow-visible ${
          // Reserve the floating strip's footprint inside the dialog box,
          // same recipe as Register Produk (w-36 column + mr-5 gap).
          isCarousel ? 'lg:pl-[10.25rem]' : ''
        }`}
      >
        {isCarousel ? (
          /* Strip anchors to THIS wrapper (right-full = the picker card's
              left edge); below lg it degrades to an inline row under the
              card — see ProductPhotoStrip. */
          <div className="relative flex w-full max-w-[340px] shrink-0 flex-col items-center gap-3 self-center lg:h-[min(calc(100dvh-120px),853px)] lg:w-auto lg:max-w-none lg:self-auto">
            <ProductPhotoPicker
              previewUrl={props.slides[props.previewIndex]?.url ?? null}
              onPickFiles={props.onPickSlides}
              invalid={attempted && !filled.slides}
              label="slide"
              multiple
              fileCount={props.slides.length}
              onDelete={props.slides.length > 0 ? props.onDeleteSlide : undefined}
            />
            <ProductPhotoStrip
              items={props.slides}
              selectedIndex={props.previewIndex}
              onSelect={props.onSelectSlide}
              onReorder={props.onReorderSlides}
            />
          </div>
        ) : (
          <ReelPreviewCard
            file={props.videoFile}
            url={props.videoUrl}
            progress={props.videoProgress}
            invalid={attempted && !filled.video}
            onPick={props.onPickVideo}
          />
        )}

        {/* Right: the form card — same shell as SinglePhotoContent. */}
        <div className="flex min-w-0 shrink-0 flex-col self-center overflow-hidden rounded-xl bg-popover text-popover-foreground ring-1 ring-foreground/10 shadow-lg sm:w-md lg:self-stretch">
          <div className="flex items-start justify-between gap-3 border-b p-6 pb-4">
            <div className="min-w-0">
              <DialogTitle className="text-lg">+ New Content</DialogTitle>
              <DialogDescription>
                {isCarousel
                  ? 'Unggah slide berurutan — foto pertama menjadi cover.'
                  : 'Unggah satu file video untuk reels.'}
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
          </div>
          <DialogFooter className="border-t p-6 pt-4">
            <Button onClick={props.onSubmit} disabled={props.saving}>
              {props.saving ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </DialogFooter>
        </div>
      </div>
    </DialogContent>
  )
}

/**
 * Reel preview pane — the same 9:16 card language as ProductPhotoPicker but
 * playing the picked video instead of an image. Empty state is a click-to-
 * pick surface; once filled it shows the local playback URL with a glass
 * "Ganti video" pill, the file caption and the upload progress overlay.
 */
function ReelPreviewCard({
  file,
  url,
  progress,
  invalid,
  onPick,
}: {
  file: File | null
  url: string | null
  progress: number | null
  invalid?: boolean
  onPick: (files: FileList | null) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  // Same theme-driven glass pair as ProductPhotoPicker's iOS controls.
  const { resolvedTheme } = useTheme()
  const isDarkTheme = resolvedTheme === 'dark'
  const glass = isDarkTheme
    ? 'border-black/10 bg-black/25 text-white hover:bg-black/35 hover:text-white!'
    : 'border-white/60 bg-white/45 text-black hover:bg-white/55 hover:text-black!'

  return (
    <div className="relative aspect-[9/16] h-auto w-full max-w-[340px] shrink-0 self-center overflow-hidden rounded-[38px] bg-black group dark:bg-white lg:h-[min(calc(100dvh-120px),853px)] lg:w-auto lg:max-w-none lg:self-auto">
      <input
        ref={inputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime"
        className="hidden"
        onChange={(e) => {
          onPick(e.target.files)
          if (inputRef.current) inputRef.current.value = ''
        }}
      />
      {url ? (
        <>
          {/* key: a fresh pick gets a fresh element so playback resets. */}
          <video key={url} src={url} controls playsInline className="h-full w-full object-contain" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-black/70 to-transparent" />
          {file && (
            <p className="absolute inset-x-6 bottom-14 z-10 truncate text-center text-xs font-medium text-white drop-shadow">
              {file.name} — {(file.size / (1024 * 1024)).toFixed(1)}MB (maks 500MB)
            </p>
          )}
          {progress !== null && (
            <div className="absolute inset-x-6 bottom-24 z-20">
              <Progress value={progress} aria-label="Progres unggah video" />
            </div>
          )}
          <Button
            variant="ghost"
            className={`absolute right-6 bottom-6 z-20 h-auto rounded-full border px-4 py-2 text-sm font-medium shadow-lg backdrop-blur-md backdrop-saturate-150 transition-colors ${glass}`}
            onClick={() => inputRef.current?.click()}
          >
            Ganti video
          </Button>
        </>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          aria-label="Pilih video"
          className="flex h-full w-full cursor-pointer flex-col items-center justify-center gap-2 text-white transition-colors hover:bg-white/10 dark:text-black dark:hover:bg-black/5"
        >
          <span className="text-3xl">＋</span>
          <span className="text-sm font-medium">Pilih video</span>
        </button>
      )}
      {invalid && (
        <p className="absolute inset-x-0 top-3 text-center text-sm font-medium text-red-500 drop-shadow">
          Pilih video terlebih dahulu.
        </p>
      )}
    </div>
  )
}
