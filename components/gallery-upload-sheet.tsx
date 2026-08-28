'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTheme } from 'next-themes'
import { Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { ContentProductsTable } from '@/components/content-products-table'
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
import { formatContentCode, JENIS_LABELS } from '@/lib/photos'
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

/** A pickable PIC — active human team member (agents never carry content). */
export interface PicMemberOption {
  id: string
  name: string
}

/**
 * "+ New Content" registration dialog. One library item per submit:
 * - single photo keeps the classic PIC-per-file batch flow,
 * - carousel uploads ordered slides (first = cover),
 * - reel stages a video via presigned multipart then references its key.
 * Every jenis features ≥1 registered product (ADR-0008) via the ordered
 * ContentProductsTable — position 1 is the primary ({link}) product.
 * PIC is a team member, pre-filled from the logged-in identity and editable.
 */
export function NewContentSheet({
  products,
  picMembers,
  nextNumber = 1,
}: {
  products: UploadableProduct[]
  picMembers: PicMemberOption[]
  /** Next free ID Content sequence number (server-computed) for the readonly preview. */
  nextNumber?: number
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [attempted, setAttempted] = useState(false)

  // Shared fields
  const [jenis, setJenis] = useState<Jenis>('single_photo')
  const [picMemberId, setPicMemberId] = useState<string | null>(null)
  // Default PIC = the logged-in identity (attribution only — editable).
  const [identityMemberId, setIdentityMemberId] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    fetch('/api/auth/identity')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data?.member?.id && picMembers.some((m) => m.id === data.member.id)) {
          setIdentityMemberId(data.member.id)
          setPicMemberId((current) => current ?? data.member.id)
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [picMembers])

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

  // Featured products (every jenis, ADR-0008): ordered — primary first.
  const [selectedProducts, setSelectedProducts] = useState<UploadableProduct[]>([])

  // Single-photo fields (classic flow)
  const [file, setFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)

  // Required-field map per jenis — drives both gating and FieldErrors.
  const filled = {
    products: selectedProducts.length > 0,
    pic: picMemberId !== null,
    file: file !== null,
    slides: slides.length > 0,
    video: videoFile !== null || stagedKey !== null,
  }
  // Produk ≥1 and PIC are required for EVERY jenis; media stays jenis-specific.
  const requiredFor = (j: Jenis) =>
    j === 'single_photo'
      ? ['products', 'pic', 'file'] as const
      : j === 'carousel'
        ? ['products', 'pic', 'slides'] as const
        : ['products', 'pic', 'video'] as const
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

  // Single-photo delete: back to the empty state; replacement = pick again.
  const deleteSelectedFile = () => {
    if (!file) return
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setFile(null)
    setPreviewUrl(null)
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

  // Reel delete: clear the pick AND any staged key — a deleted video must not
  // be submitted via its old storage reference.
  const deleteVideo = () => {
    if (!videoFile) return
    if (videoUrl) URL.revokeObjectURL(videoUrl)
    setVideoFile(null)
    setVideoUrl(null)
    setStagedKey(null)
    setVideoProgress(null)
  }

  const resetForm = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    for (const s of slides) URL.revokeObjectURL(s.url)
    setJenis('single_photo')
    // Re-default PIC to the identity (or clear it when none is known).
    setPicMemberId(identityMemberId)
    setSlides([])
    setPreviewIndex(0)
    if (videoUrl) URL.revokeObjectURL(videoUrl)
    setVideoFile(null)
    setVideoUrl(null)
    setStagedKey(null)
    setVideoProgress(null)
    setFile(null)
    setPreviewUrl(null)
    setSelectedProducts([])
    setAttempted(false)
  }

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    if (!next) resetForm()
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
      if (jenis !== 'single_photo' && picMemberId) form.append('pic', picMemberId)
      // Featured products in table order — repeated fields, position 1 first.
      for (const p of selectedProducts) form.append('productIds', p.id)

      if (jenis === 'single_photo') {
        if (!file || !picMemberId) return
        form.append('contents', file)
        form.append('pics', picMemberId)
      } else if (jenis === 'carousel') {
        for (const slide of slides) form.append('contents', slide.file)
      } else {
        let key = stagedKey
        if (!key && videoFile) {
          // Stage first: presigned parts go straight client→bucket; only a
          // completed key is referenced by POST /api/contents.
          key = await uploadVideoMultipart(videoFile, VIDEO_ENDPOINTS, setVideoProgress)
          setStagedKey(key)
        }
        if (!key) {
          toast.error('Video belum selesai diunggah')
          return
        }
        form.append('videoFilename', key)
      }

      const res = await fetch('/api/contents', { method: 'POST', body: form })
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

      {/* ONE dialog for all three jenis: the left preview pane switches per
          jenis (single picker / picker + strip / reel card), while the form
          pane on the right is a single shared composition with conditional
          fields — same inline pattern as new-product-dialog.tsx. */}
      <DialogContent
        showCloseButton={false}
        className="w-fit max-w-none gap-0 border-0 bg-transparent p-0 ring-0 shadow-none sm:max-w-none [&>button]:hidden [&>[data-slot=dialog-overlay]]:bg-transparent"
      >
        {/* No jenis-specific padding: the carousel strip floats ABSOLUTE at
            lg+ (out of layout flow), so all three jenis keep the exact same
            card/form position — switching jenis never shifts the dialog. */}
        <div className="flex max-h-[calc(100dvh-2rem)] flex-col gap-6 overflow-y-auto lg:max-h-[min(calc(100dvh-120px),853px)] lg:flex-row lg:items-stretch lg:overflow-visible">
          {/* Left: preview pane per jenis */}
          {jenis === 'single_photo' && (
            <ProductPhotoPicker
              previewUrl={previewUrl}
              onPickFiles={handlePickFiles}
              invalid={attempted && !filled.file}
              label="foto"
              onDelete={file ? deleteSelectedFile : undefined}
            />
          )}
          {jenis === 'carousel' && (
            /* Strip anchors to THIS wrapper (right-full = the picker card's
                left edge); below lg it degrades to an inline row under the
                card — see ProductPhotoStrip. */
            <div className="relative flex w-full max-w-[340px] shrink-0 flex-col items-center gap-3 self-center lg:h-[min(calc(100dvh-120px),853px)] lg:w-auto lg:max-w-none lg:self-auto">
              <ProductPhotoPicker
                previewUrl={slides[previewIndex]?.url ?? null}
                onPickFiles={handlePickSlides}
                invalid={attempted && !filled.slides}
                label="slide"
                multiple
                fileCount={slides.length}
                onDelete={slides.length > 0 ? deleteSelectedSlide : undefined}
              />
              <ProductPhotoStrip
                items={slides}
                selectedIndex={previewIndex}
                onSelect={setPreviewIndex}
                onReorder={reorderSlides}
              />
            </div>
          )}
          {jenis === 'reel' && (
            <ReelPreviewCard
              file={videoFile}
              url={videoUrl}
              progress={videoProgress}
              invalid={attempted && !filled.video}
              onPick={handlePickVideo}
              onDelete={videoFile ? deleteVideo : undefined}
            />
          )}

          {/* Right: THE one form pane — shell identical across jenis, fields
              switch conditionally below. */}
          <div className="flex min-w-0 shrink-0 flex-col self-center overflow-hidden rounded-xl bg-popover text-popover-foreground ring-1 ring-foreground/10 shadow-lg sm:w-md lg:self-stretch">
            <div className="flex items-start justify-between gap-3 border-b p-6 pb-4">
              <div className="min-w-0">
                <DialogTitle className="text-lg">+ New Content</DialogTitle>
                <DialogDescription>
                  {jenis === 'single_photo'
                    ? 'Pilih produk dan PIC lalu unggah satu foto 9:16.'
                    : jenis === 'carousel'
                      ? 'Unggah slide berurutan — foto pertama menjadi cover.'
                      : 'Unggah satu file video untuk reels.'}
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
                {/* ID Content first: readonly preview whose letter follows the
                    chosen jenis; the real number is assigned server-side on
                    submit (form here only previews this request's slot). */}
                <Field>
                  <FieldLabel htmlFor="new-content-code">ID Content</FieldLabel>
                  <Input
                    id="new-content-code"
                    value={formatContentCode(nextNumber, jenis)}
                    readOnly
                    className="bg-muted font-mono"
                  />
                  <p className="text-xs text-muted-foreground">
                    Nomor final ditetapkan otomatis saat upload — huruf mengikuti jenis konten.
                  </p>
                </Field>

                <JenisField value={jenis} onChange={setJenis} />

                <Field data-invalid={(attempted && !filled.pic) || undefined}>
                  <FieldLabel>PIC</FieldLabel>
                  <Select value={picMemberId ?? undefined} onValueChange={setPicMemberId}>
                    <SelectTrigger aria-invalid={attempted && !filled.pic} className="w-full">
                      <SelectValue placeholder="Pilih PIC" />
                    </SelectTrigger>
                    <SelectContent>
                      {picMembers.map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {attempted && !filled.pic && <FieldError>PIC wajib dipilih.</FieldError>}
                </Field>

                {/* Featured products — shared by every jenis (ADR-0008), last
                    field before submit. Table order matters: row 1 is the
                    primary ({link}). */}
                <Field data-invalid={(attempted && !filled.products) || undefined}>
                  <FieldLabel>Produk</FieldLabel>
                  <ContentProductsTable
                    products={products}
                    selected={selectedProducts}
                    onChange={setSelectedProducts}
                  />
                  {products.length === 0 && (
                    <p className="text-xs text-muted-foreground">
                      Belum ada produk terdaftar.{' '}
                      <Link href="/brand-product" className="text-primary underline-offset-2 hover:underline">
                        Register produk dulu
                      </Link>
                      .
                    </p>
                  )}
                  {attempted && !filled.products && (
                    <FieldError>Pilih minimal satu produk lewat “Tambah produk”.</FieldError>
                  )}
                </Field>

                {jenis === 'single_photo' && attempted && !filled.file && (
                  <FieldError>Pilih foto terlebih dahulu.</FieldError>
                )}
              </FieldGroup>
            </div>
            <DialogFooter className="border-t p-6 pt-4">
              <Button onClick={handleSubmit} disabled={saving}>
                {saving ? 'Mengunggah...' : 'Upload'}
              </Button>
            </DialogFooter>
          </div>
        </div>
      </DialogContent>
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

/**
 * Reel preview pane — the same 9:16 card language as ProductPhotoPicker but
 * playing the picked video instead of an image. Empty state is a click-to-
 * pick surface; once filled it shows the local playback URL with a trash
 * icon top-right (same corner/metrics as the photo pickers), the file caption
 * and the upload progress overlay. Replacement = delete then pick again.
 */
function ReelPreviewCard({
  file,
  url,
  progress,
  invalid,
  onPick,
  onDelete,
}: {
  file: File | null
  url: string | null
  progress: number | null
  invalid?: boolean
  onPick: (files: FileList | null) => void
  onDelete?: () => void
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
          {/* Top-right: delete the picked video — same corner, inset and
              icon-button metrics as the photo pickers' Hapus control. */}
          {onDelete && (
            <Button
              variant="ghost"
              size="icon-lg"
              aria-label="Hapus video"
              className={`absolute top-6 right-6 z-20 rounded-full border shadow-lg backdrop-blur-md backdrop-saturate-150 transition-colors ${glass}`}
              onClick={onDelete}
            >
              <Trash2 className="text-destructive" />
            </Button>
          )}
        </>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          aria-label="Pilih video"
          className="flex h-full w-full cursor-pointer items-center justify-center text-white transition-colors hover:bg-white/10 dark:text-black dark:hover:bg-black/5"
        >
          {/* Icon-only affordance — the card itself reads as clickable. */}
          <span className="text-3xl">＋</span>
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
