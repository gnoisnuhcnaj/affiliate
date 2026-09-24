'use client'

import { useEffect, useState } from 'react'
import { useTouchedField } from '@/hooks/use-touched-field'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { ContentProductsTable } from '@/components/content-products-table'
import { ACCOUNTS_API } from '@/lib/api-paths'
import { toAccountOptions, type PickerAccountOption } from '@/lib/account-options'
import { detectPlatform } from '@/lib/api-unggahan'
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
import {
  deriveJenis,
  formatContentCode,
  isPhotoType,
  isVideoType,
  JENIS_LABELS,
  CREATION_METHODS,
  CREATION_METHOD_LABELS,
  validatePhoto,
  type CreationMethod,
  type MediaKind,
} from '@/lib/photos'
import { MAX_VIDEO_BYTES } from '@/lib/video-upload'
import {
  discardUploadedVideos,
  uploadVideoMultipart,
  type VideoUploadEndpoints,
} from '@/components/video-upload-client'

/** One file-picker filter covering both media kinds the queue accepts. */
const MEDIA_ACCEPT = 'image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime'

/** Staging endpoints for the reel multipart upload (moved out of /api/contents). */
const VIDEO_ENDPOINTS: VideoUploadEndpoints = {
  initiate: '/api/videos/initiate',
  complete: '/api/videos/complete',
  abort: '/api/videos/abort',
}

/** One queued media file: the File, its local preview URL, and what it is. */
interface MediaDraft {
  file: File
  /** Object URL — doubles as the identity key for selection/reorder. */
  url: string
  kind: MediaKind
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

  // The media queue: ONE ordered list covering every jenis. Its length and
  // contents decide the jenis — there is no separate format choice anymore.
  const [queue, setQueue] = useState<MediaDraft[]>([])
  // Which queued item the preview pane shows (strip selection follows the same
  // media across reorders — tracked by object-URL identity).
  const [previewIndex, setPreviewIndex] = useState(0)
  const [videoProgress, setVideoProgress] = useState<number | null>(null)

  // Featured products (every jenis, ADR-0008): ordered — primary first.
  const [selectedProducts, setSelectedProducts] = useState<UploadableProduct[]>([])

  /**
   * How this asset was produced. Required by POST /api/contents, so it starts
   * null (nothing pre-selected) — guessing a default would bake wrong data
   * into every asset created by an operator who just clicks through.
   */
  const [creationMethod, setCreationMethod] = useState<CreationMethod | null>(null)

  /**
   * The TikTok publication this Content came from.
   *
   * Required, and deliberately part of CREATING a Content rather than a
   * follow-up step: from inside the system, a Content that was never uploaded
   * to TikTok and one that was uploaded but never reported look IDENTICAL —
   * neither has a TikTok Unggahan. No query can separate them, so asking up
   * front is the only way to close the gap (see ADR-0021 / spec tiket 05).
   */
  const [tiktokAccountId, setTiktokAccountId] = useState<string | null>(null)
  const [tiktokLink, setTiktokLink] = useState('')
  // Blur reveals a wrong link; Upload still forces the message (2026-09-24).
  // The shared hook holds the two flags — see hooks/use-touched-field.ts for
  // why focus alone is not enough.
  const tiktokLinkField = useTouchedField(setTiktokLink)
  // Registry rows are fetched with the sheet, like Quick Report does — this
  // form has no account list of its own.
  const [tiktokAccounts, setTiktokAccounts] = useState<PickerAccountOption[]>([])

  // TikTok accounts for the new field. Fetched once per mount alongside the
  // identity check — same pattern the Quick Report form uses.
  useEffect(() => {
    let cancelled = false
    fetch(ACCOUNTS_API)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled) return
        setTiktokAccounts(toAccountOptions((data?.accounts ?? []) as [], ['tiktok']))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  // Jenis is DERIVED from the queue — never chosen, never stored as state.
  const jenis = deriveJenis(queue)
  const videoCount = queue.filter((q) => q.kind === 'video').length

  /**
   * The pasted link must belong to TikTok.
   *
   * `detectPlatform` matches subdomains too, so the short links staff actually
   * copy from the app (vt.tiktok.com, vm.tiktok.com) pass — verified directly
   * against the helper rather than assumed.
   */
  const tiktokLinkValue = tiktokLink.trim()
  const tiktokLinkValid =
    tiktokLinkValue !== '' && detectPlatform(tiktokLinkValue) === 'tiktok'

  // Required-field map — drives both gating and FieldErrors.
  const filled = {
    products: selectedProducts.length > 0,
    creationMethod: creationMethod !== null,
    pic: picMemberId !== null,
    // No media at all → the jenis is undecidable, so the form is incomplete.
    media: queue.length > 0,
    tiktokAccount: tiktokAccountId !== null,
    tiktokLink: tiktokLinkValid,
  }

  /**
   * Whether to SHOW the link error. The verdict is always live; this only
   * decides when the operator is allowed to see it — after they leave the
   * field, or after pressing Upload, never on first paint.
   */
  const showTiktokLinkError = tiktokLinkField.show(!filled.tiktokLink, attempted)
  // Produk ≥1, Metode Creation, and PIC are required for EVERY jenis; media is
  // universal now. The TikTok pair is required because Auto Schedule copies
  // FROM that publication — see the comment on tiktokAccountId above.
  const missingRequired = Object.values(filled).some((ok) => !ok)

  /**
   * One pick handler for every media kind: each file is routed by its MIME type
   * into the shared queue. Unsupported types are skipped with a toast and never
   * enter the queue (same per-file behaviour the old slide picker had).
   */
  const handlePickFiles = (picked: FileList | null) => {
    if (!picked) return
    const added: MediaDraft[] = []
    for (const f of picked) {
      if (isPhotoType(f.type)) {
        const photoError = validatePhoto(f.type, f.size)
        if (photoError) {
          toast.error(`${f.name}: ${photoError}`)
          continue
        }
        added.push({ file: f, url: URL.createObjectURL(f), kind: 'photo' })
      } else if (isVideoType(f.type)) {
        if (f.size > MAX_VIDEO_BYTES) {
          toast.error(`${f.name}: ukuran video maksimal 500MB`)
          continue
        }
        added.push({ file: f, url: URL.createObjectURL(f), kind: 'video' })
      } else {
        toast.error(`${f.name}: format harus JPG, PNG, WebP, MP4, WebM, atau MOV`)
      }
    }
    if (added.length === 0) return
    // The newest media becomes the previewed one.
    setPreviewIndex(queue.length)
    setVideoProgress(null)
    setQueue([...queue, ...added])
  }

  // Delete the PREVIEWED media; the index clamps so the next one shows.
  const deletePreviewed = () => {
    const victim = queue[previewIndex]
    if (!victim) return
    URL.revokeObjectURL(victim.url)
    const next = queue.filter((_, i) => i !== previewIndex)
    setPreviewIndex(Math.max(0, Math.min(previewIndex, next.length - 1)))
    setVideoProgress(null)
    setQueue(next)
  }

  // Motion Reorder hands back the finished queue. The preview follows the SAME
  // media (object-URL identity), not the same position — otherwise a reorder
  // followed by delete would hit the wrong file.
  const reorderQueue = (next: MediaDraft[]) => {
    const currentUrl = queue[previewIndex]?.url
    setVideoProgress(null)
    setQueue(next)
    setPreviewIndex(Math.max(0, next.findIndex((s) => s.url === currentUrl)))
  }

  const resetForm = () => {
    // ONE queue owns every object URL — revoking is a single loop now.
    for (const item of queue) URL.revokeObjectURL(item.url)
    // Re-default PIC to the identity (or clear it when none is known).
    setPicMemberId(identityMemberId)
    setQueue([])
    setPreviewIndex(0)
    setVideoProgress(null)
    setSelectedProducts([])
    setCreationMethod(null)
    setAttempted(false)
    tiktokLinkField.reset()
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
    if (!jenis || !picMemberId || creationMethod === null || !tiktokAccountId || !tiktokLinkValid) return
    setSaving(true)
    // Declared OUTSIDE the try so the catch can still reach the ledger: videos
    // already sealed in the bucket must be discarded on the failure path too.
    const stagedVideos: string[] = []
    try {
      const form = new FormData()
      form.append('jenis', jenis)
      form.append('pic', picMemberId)
      form.append('creationMethod', creationMethod)
      // The TikTok publication this Content came from. Sent with the item so
      // the Unggahan is created in the same request — there is no follow-up
      // "report your TikTok upload" step to forget.
      form.append('tiktokAccountId', tiktokAccountId)
      form.append('tiktokLink', tiktokLinkValue)
      // Featured products in table order — repeated fields, position 1 first.
      for (const p of selectedProducts) form.append('productIds', p.id)

      // Videos are staged first (a carousel may carry them): presigned parts go
      // straight client→bucket, and only the completed keys are sent.
      //
      // `stagedVideos` is the cleanup ledger: once `complete` runs, those
      // objects are real and billed whether or not the row below is ever
      // created. Every exit path that does not persist them discards them.
      const videoKeys = new Map<string, string>()
      for (const item of queue) {
        if (item.kind !== 'video') continue
        const key = await uploadVideoMultipart(item.file, VIDEO_ENDPOINTS, setVideoProgress)
        videoKeys.set(item.url, key)
        stagedVideos.push(key)
      }

      // Queue order IS the payload order (cover first). Three parallel, ordered
      // fields let the server rebuild the exact sequence: the kind of every
      // slot, then the photo files, then the video keys — each in queue order.
      form.append('mediaKinds', queue.map((item) => item.kind).join(','))
      for (const item of queue) {
        if (item.kind === 'photo') form.append('contents', item.file)
      }
      for (const item of queue) {
        if (item.kind === 'video') form.append('videoKeys', videoKeys.get(item.url) ?? '')
      }

      const res = await fetch('/api/contents', { method: 'POST', body: form })
      let data: { added?: unknown[]; errors?: string[]; error?: string } | null = null
      try {
        data = await res.json()
      } catch {
        // Non-JSON body (e.g. an HTML error page from a 500)
      }
      if (!res.ok) {
        // The row was never created, so no content references these keys.
        void discardUploadedVideos(stagedVideos)
        toast.error(data?.error ?? `Upload gagal (HTTP ${res.status})`)
        return
      }
      toast.success('Content tersimpan')
      for (const error of data?.errors ?? []) toast.error(error)
      resetForm()
      setOpen(false)
      router.refresh()
    } catch (err) {
      // Covers a throw from the video staging loop, the fetch itself, or a
      // network drop mid-POST — in all of those the row may not exist.
      void discardUploadedVideos(stagedVideos)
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

      {/* ONE dialog, ONE media queue: the left preview pane is always the same
          tree (picker + strip) whatever the media, so nothing ever shifts —
          the jenis is derived from the queue, not chosen. */}
      <DialogContent
        showCloseButton={false}
        className="w-fit max-w-none gap-0 border-0 bg-transparent p-0 ring-0 shadow-none sm:max-w-none [&>button]:hidden [&>[data-slot=dialog-overlay]]:bg-transparent"
      >
        {/* lg+ left padding reserves the floating strip's footprint INSIDE the
            dialog (w-36 thumb column + mr-5 gap), so [strip | card | form]
            centers as one composition — same value as new-product-dialog. */}
        <div className="flex max-h-[calc(100dvh-2rem)] flex-col gap-6 overflow-y-auto lg:max-h-[min(calc(100dvh-120px),853px)] lg:flex-row lg:items-stretch lg:overflow-visible lg:pl-[10.25rem]">
          {/* Left: the media queue. Strip anchors to THIS wrapper (right-full =
              the picker card's left edge); below lg it degrades to an inline
              row under the card — see ProductPhotoStrip. */}
          <div className="relative flex w-full max-w-[340px] shrink-0 flex-col items-center gap-3 self-center lg:h-[min(calc(100dvh-120px),853px)] lg:w-auto lg:max-w-none lg:self-auto">
            <ProductPhotoPicker
              previewUrl={queue[previewIndex]?.url ?? null}
              previewKind={queue[previewIndex]?.kind ?? 'photo'}
              accept={MEDIA_ACCEPT}
              onPickFiles={handlePickFiles}
              invalid={attempted && !filled.media}
              label="foto atau video"
              multiple
              fileCount={queue.length}
              progress={videoProgress}
              onDelete={queue.length > 0 ? deletePreviewed : undefined}
            />
            <ProductPhotoStrip
              items={queue}
              selectedIndex={previewIndex}
              onSelect={setPreviewIndex}
              onReorder={reorderQueue}
            />
          </div>

          {/* Right: THE one form pane — shell identical across jenis, fields
              switch conditionally below. */}
          <div className="flex min-w-0 shrink-0 flex-col self-center overflow-hidden rounded-xl bg-popover text-popover-foreground ring-1 ring-foreground/10 shadow-lg sm:w-md lg:self-stretch">
            <div className="flex items-start justify-between gap-3 border-b p-6 pb-4">
              <div className="min-w-0">
                <DialogTitle className="text-lg">+ New Content</DialogTitle>
                {/* No description: it listed the fields in order, which the
                    form below already shows, and named the auto-derived jenis
                    before the operator has chosen a file. The primitive stays,
                    empty, so its aria wiring is intact (2026-09-24). */}
                <DialogDescription className="sr-only">
                  Isi data content, lalu unggah foto atau video.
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
                    DERIVED jenis (S/C/R), so the user sees the format the
                    upload will produce — it is never chosen explicitly. The
                    real number is assigned server-side on submit. */}
                <Field>
                  <FieldLabel htmlFor="new-content-code">ID Content</FieldLabel>
                  <Input
                    id="new-content-code"
                    value={formatContentCode(nextNumber, jenis ?? 'single_photo')}
                    readOnly
                    className="bg-muted font-mono"
                  />
                  {/* The "unggah dulu" case is left silent (2026-09-24): with no
                      file picked there is nothing to say, and the empty drop
                      zone already says it. Once a file exists the line carries
                      real information — what the upload will become. */}
                  {jenis !== null && (
                    <p className="text-xs text-muted-foreground">
                      {`Jenis: ${JENIS_LABELS[jenis]} — ${queue.length} media (${videoCount} video). Nomor final ditetapkan otomatis saat upload.`}
                    </p>
                  )}
                </Field>

                {/* Metode creation — an attribute of the asset itself, so it
                    sits with the content identity above PIC/product (which are
                    assignment metadata). Required by the API, but the button
                    stays enabled: submit sets `attempted` and the FieldError
                    below appears, per the repo's validation convention. */}
                <Field data-invalid={(attempted && !filled.creationMethod) || undefined}>
                  <FieldLabel>Metode Creation</FieldLabel>
                  <Select
                    value={creationMethod ?? undefined}
                    onValueChange={(v) => setCreationMethod(v as CreationMethod)}
                  >
                    <SelectTrigger
                      aria-invalid={attempted && !filled.creationMethod}
                      className="w-full"
                    >
                      <SelectValue placeholder="Pilih metode creation" />
                    </SelectTrigger>
                    <SelectContent>
                      {CREATION_METHODS.map((m) => (
                        <SelectItem key={m} value={m}>
                          {CREATION_METHOD_LABELS[m]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {attempted && !filled.creationMethod && (
                    <FieldError>Metode creation wajib dipilih.</FieldError>
                  )}
                </Field>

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
                    showEmptyHint={false}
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

                {attempted && !filled.media && (
                  <FieldError>Unggah minimal satu foto atau video.</FieldError>
                )}

                {/* The TikTok publication this Content came from — last in the
                    form, after everything it depends on is settled. Required:
                    Auto Schedule copies FROM this publication, and a Content
                    with no TikTok Unggahan is invisible to it. */}
                <Field data-invalid={(attempted && !filled.tiktokAccount) || undefined}>
                  <FieldLabel>Akun TikTok</FieldLabel>
                  <Select
                    value={tiktokAccountId ?? undefined}
                    onValueChange={setTiktokAccountId}
                  >
                    <SelectTrigger
                      className="w-full"
                      aria-invalid={(attempted && !filled.tiktokAccount) || undefined}
                    >
                      <SelectValue placeholder="Pilih akun TikTok" />
                    </SelectTrigger>
                    <SelectContent>
                      {tiktokAccounts.map((a) => (
                        <SelectItem key={a.id} value={a.id}>
                          {a.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {tiktokAccounts.length === 0 && (
                    <p className="text-xs text-muted-foreground">
                      Belum ada akun TikTok di Registry Akun.{' '}
                      <Link href="/accounts" className="text-primary underline-offset-2 hover:underline">
                        Daftarkan dulu
                      </Link>
                      .
                    </p>
                  )}
                  {attempted && !filled.tiktokAccount && (
                    <FieldError>Akun TikTok wajib dipilih.</FieldError>
                  )}
                </Field>

                {/* Shown once the operator leaves the field, or after Upload is
                    pressed — whichever comes first. `showTiktokLinkError` gates
                    both so the form never greets an untouched field. */}
                <Field data-invalid={showTiktokLinkError || undefined}>
                  <FieldLabel htmlFor="new-content-tiktok-link">Link TikTok</FieldLabel>
                  <Input
                    id="new-content-tiktok-link"
                    value={tiktokLink}
                    onChange={(e) => tiktokLinkField.handlers.onChange(e.target.value)}
                    onBlur={tiktokLinkField.handlers.onBlur}
                    placeholder="Tempel URL postingan TikTok..."
                    aria-invalid={showTiktokLinkError || undefined}
                  />
                  {showTiktokLinkError && (
                    <FieldError>
                      {tiktokLinkValue === ''
                        ? 'Link TikTok wajib diisi.'
                        : 'Link harus berasal dari TikTok.'}
                    </FieldError>
                  )}
                </Field>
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
