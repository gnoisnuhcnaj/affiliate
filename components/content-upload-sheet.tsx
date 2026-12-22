'use client'

import { drivePreviewUrl } from '@/lib/creator-space-types'
import { driveFolderId } from '@/lib/drive-folder'
import { CreatorSpaceMediaPreview } from './creator-space-media-preview'

import { useEffect, useRef, useState } from 'react'
import { reconcileImportStatus, IMPORT_PROGRESS_LABELS, type CreatorSpaceMediaStatus } from '@/lib/creator-space-import-types'
import { OperationProgress, type TransferProgress } from './operation-progress'
import { DrivePreview } from './drive-preview'
import { StagedMediaPreview } from './staged-media-preview'
import { postFormWithProgress } from './upload-request-client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { ContentProductsTable } from '@/components/content-products-table'
import { ContentTagPicker } from '@/components/content-tag-picker'
import { CreatorPicker } from '@/components/creator-picker'
import { NewActionButton } from '@/components/new-action-button'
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
import { Textarea } from '@/components/ui/textarea'
import { accountIdentityKey } from '@/lib/auto-schedule'
import type { AccountDeviceSlotSummary } from '@/lib/device-slot-types'
import {
  deriveJenis,
  formatContentCode,
  isPhotoType,
  isVideoType,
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

/** Client-safe template renderer mirroring lib/settings.ts#renderCaption (empty link). */
function renderAutoCaptionFromTemplate(template: string, productNames: string[]): string {
  const rendered = template
    .replaceAll('{produk}', productNames.join(', '))
    .replaceAll('{link}', '')
    .replace(/:\s*$/, '')
    .trim()
  return rendered || productNames.join(', ')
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
  tagSuggestions = [],
  creatorSpaceSource,
  onClose,
  onCreated,
}: {
  creatorSpaceSource?: { id: string; revision: number; driveUrl: string; creatorId: string; creatorName: string; brand: string }
  onClose?: () => void
  onCreated?: () => void | Promise<void>
  products: UploadableProduct[]
  picMembers: PicMemberOption[]
  /** Next free ID Content sequence number (server-computed) for the readonly preview. */
  nextNumber?: number
  /**
   * Every tag already in use, from `mergeTagSuggestions` (2026-10-07). The
   * picker still accepts anything typed — this is the suggestion list, not a
   * closed set.
   */
  tagSuggestions?: string[]
}) {
  const router = useRouter()
  const [open, setOpen] = useState(!!creatorSpaceSource)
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
  const [videoPreviewTimes, setVideoPreviewTimes] = useState<Record<string, number>>({})

  // Featured products (every jenis, ADR-0008): ordered — primary first.
  const [selectedProducts, setSelectedProducts] = useState<UploadableProduct[]>([])

  /**
   * How this asset was produced. Required by POST /api/contents, so it starts
   * null (nothing pre-selected) — guessing a default would bake wrong data
   * into every asset created by an operator who just clicks through.
   */
  const [creationMethod, setCreationMethod] = useState<CreationMethod | null>(null)
  /**
   * Free-form labels (2026-10-07). Optional — a Content may be registered
   * untagged, and the field carries no required marker.
   */
  const [tags, setTags] = useState<string[]>([])
  const [creatorId, setCreatorId] = useState(creatorSpaceSource?.creatorId ?? '')
  const [accountOptions, setAccountOptions] = useState<
    Array<{ id: string; username: string; displayLabel: string; slot?: AccountDeviceSlotSummary }> | null
  >(null)
  const [captionTemplate, setCaptionTemplate] = useState('Cek {produk} di sini: {link}')
  const [accountUsername, setAccountUsername] = useState<string | null>(null)
  const [captionDraft, setCaptionDraft] = useState('')
  const [captionTouched, setCaptionTouched] = useState(false)
  const [importMedia, setImportMedia] = useState<CreatorSpaceMediaStatus>({ status: 'idle' })
  const [checkingImport, setCheckingImport] = useState(Boolean(creatorSpaceSource))
  const [uploadingImport, setUploadingImport] = useState(false)
  const [importError, setImportError] = useState<string | null>(null)
  const importRequest = useRef(false)
  const registrationOperation = useRef<string | null>(null)
  const registrationVideoKeys = useRef(new Map<string, string>())
  const importGeneration = useRef(0)
  const [importRefresh, setImportRefresh] = useState(0)
  const [transfer, setTransfer] = useState<{ label: string; bytes?: TransferProgress; percent?: number } | null>(null)
  const activeImport = useRef(false)
  const sourceId = creatorSpaceSource?.id
  const sourceRevision = creatorSpaceSource?.revision
  const importSourceRef = useRef('')
  useEffect(() => { importSourceRef.current = open ? `${sourceId}:${sourceRevision}` : '' }, [sourceId, sourceRevision, open])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    fetch('/api/options?scope=content')
      .then((r) =>
        r.ok
          ? (r.json() as Promise<{
              accounts?: Array<{
                id: string
                username: string
                groupName?: string | null
                platform: string
              }>
              deviceSlots?: Record<string, AccountDeviceSlotSummary>
              captionTemplate?: string
            }>)
          : null,
      )
      .then((data) => {
        if (cancelled || !data) return
        const slots = data.deviceSlots ?? {}
        if (typeof data.captionTemplate === 'string') setCaptionTemplate(data.captionTemplate)
        const byIdentity = new Map<
          string,
          { id: string; username: string; displayLabel: string; slot?: AccountDeviceSlotSummary }
        >()
        for (const acc of data.accounts ?? []) {
          const identity = accountIdentityKey(acc)
          if (!identity) continue
          const foundSlot = slots[`id:${acc.id}`] ?? slots[identity] ?? slots[`legacy:${identity}`]
          const existing = byIdentity.get(identity)
          if (!existing) {
            byIdentity.set(identity, {
              id: acc.id,
              username: identity,
              displayLabel: acc.groupName?.trim() || identity,
              slot: foundSlot,
            })
          } else if (!existing.slot && foundSlot) {
            existing.slot = foundSlot
          }
        }
        setAccountOptions(
          [...byIdentity.values()].sort((a, b) => a.displayLabel.localeCompare(b.displayLabel)),
        )
      })
      .catch(() => {
        if (!cancelled) setAccountOptions([])
      })
    return () => {
      cancelled = true
    }
  }, [open])

  const templateCaptionPreview = renderAutoCaptionFromTemplate(
    captionTemplate,
    selectedProducts.map((product) => product.name),
  )
  const effectiveCaption = captionTouched ? captionDraft : templateCaptionPreview

  useEffect(() => {
    if (!sourceId || sourceRevision === undefined || !open) return
    const generation = ++importGeneration.current
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let polls = 0
    const check = async () => {
      try {
        const response = await fetch(`/api/creator-space/review/${sourceId}/import-media?expectedRevision=${sourceRevision}`, { cache: 'no-store' })
        const data = await response.json() as CreatorSpaceMediaStatus & { error?: string }
        if (!response.ok) throw new Error(data.error ?? 'Status upload belum dapat diperiksa')
        if (cancelled || generation !== importGeneration.current) return
        setImportMedia(before => reconcileImportStatus(before, data))
        setImportError(null)
        if ((data.status === 'importing' || (activeImport.current && (data.status === 'idle' || data.status === 'failed'))) && ++polls < 100) timer = setTimeout(() => void check(), 1500)
        else if (data.status === 'importing') setImportError('Proses belum terkonfirmasi. Gunakan Periksa Status sebelum melanjutkan.')
      } catch (error) {
        if (!cancelled) setImportError(error instanceof Error ? error.message : 'Status upload belum dapat diperiksa')
      } finally { if (!cancelled) setCheckingImport(false) }
    }
    void check()
    return () => { cancelled = true; if (timer) clearTimeout(timer) }
  }, [sourceId, sourceRevision, open, importRefresh])

  const startImport = async () => {
    if (!creatorSpaceSource || importRequest.current || checkingImport || importError || (importMedia.status !== 'idle' && importMedia.status !== 'failed')) return
    importRequest.current = true
    setUploadingImport(true)
    activeImport.current = true
    const source = `${creatorSpaceSource.id}:${creatorSpaceSource.revision}`
    setImportRefresh(value => value + 1)
    try {
      const response = await fetch(`/api/creator-space/review/${creatorSpaceSource.id}/import-media`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expectedRevision: creatorSpaceSource.revision }) })
      const data = await response.json() as CreatorSpaceMediaStatus & { error?: string }
      if (!response.ok) throw new Error(data.error ?? 'Upload belum dapat dimulai')
      if (importSourceRef.current === source) setImportMedia(before => reconcileImportStatus(before, data))
    } catch (error) {
      if (importSourceRef.current === source) setImportError(error instanceof Error ? error.message : 'Upload belum terkonfirmasi. Periksa status sebelum mengulangi.')
    } finally { activeImport.current = false; importRequest.current = false; setUploadingImport(false); setImportRefresh((value) => value + 1) }
  }

  // Jenis is DERIVED from the queue — never chosen, never stored as state.
  const jenis = deriveJenis(queue)

  // Required-field map — drives both gating and FieldErrors.
  const filled = {
    products: selectedProducts.length > 0,
    creationMethod: creationMethod !== null,
    pic: picMemberId !== null,
    creator: creatorId !== '',
    // No media at all → the jenis is undecidable, so the form is incomplete.
    media: creatorSpaceSource ? importMedia.status === 'ready' : queue.length > 0,
  }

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
    registrationOperation.current = null
    registrationVideoKeys.current.clear()
    // ONE queue owns every object URL — revoking is a single loop now.
    for (const item of queue) URL.revokeObjectURL(item.url)
    // Re-default PIC to the identity (or clear it when none is known).
    setPicMemberId(identityMemberId)
    setQueue([])
    setPreviewIndex(0)
    setVideoProgress(null)
    setSelectedProducts([])
    setCreationMethod(null)
    setTags([])
    setCreatorId('')
    setAccountUsername(null)
    setCaptionDraft('')
    setCaptionTouched(false)
    setAttempted(false)
  }

  const handleOpenChange = (next: boolean) => {
    if (saving) return
    setOpen(next)
    if (!next) { resetForm(); onClose?.() }
  }

  const handleSubmit = async () => {
    if (missingRequired) {
      setAttempted(true)
      return
    }
    if (saving) return
    if (creatorSpaceSource) {
      if (importMedia.status !== 'ready') return
      setSaving(true)
      try {
        const payload = {
          attemptId: importMedia.attemptId,
          expectedRevision: creatorSpaceSource.revision,
          productIds: selectedProducts.map((product) => product.id),
          picMemberId,
          creationMethod,
          tagIds: tags,
          ...(accountUsername
            ? {
                accountUsername,
                caption: effectiveCaption.trim(),
                preparePublication: true,
              }
            : {}),
        }
        const response = await fetch(`/api/creator-space/review/${creatorSpaceSource.id}/register-content`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        const data: { error?: string } = await response.json()
        if (!response.ok) throw new Error(data.error ?? 'Impor belum terkonfirmasi; periksa sebelum mengulangi')
        toast.success(
          accountUsername
            ? `Content tersimpan & langsung Siap Jadwal untuk @${accountUsername}`
            : 'Content tersimpan di library',
        )
        setOpen(false)
        await onCreated?.()
        onClose?.()
      } catch (error) { toast.error(error instanceof Error ? error.message : 'Impor belum terkonfirmasi; periksa sebelum mengulangi') }
      finally { setSaving(false) }
      return
    }
    if (!jenis || !picMemberId || creationMethod === null || !creatorId) return
    setSaving(true)
    // Declared OUTSIDE the try so the catch can still reach the ledger: videos
    // already sealed in the bucket must be discarded on the failure path too.
    const stagedVideos: string[] = []
    let registrationSent = false
    registrationOperation.current ??= crypto.randomUUID()
    try {
      const form = new FormData()
      form.append('jenis', jenis)
      form.append('operationId', registrationOperation.current)
      form.append('pic', picMemberId)
      form.append('creationMethod', creationMethod)
      form.append('creatorId', creatorId)
      // JSON string: every multipart field is a string, and the server's
      // `normalizeTags` parses this shape (and tolerates junk).
      form.append('tagIds', JSON.stringify(tags))
      // Featured products in table order — repeated fields, position 1 first.
      for (const p of selectedProducts) form.append('productIds', p.id)
      if (accountUsername) {
        form.append('accountUsername', accountUsername)
        if (effectiveCaption.trim()) form.append('caption', effectiveCaption.trim())
      }

      // Videos are staged first (a carousel may carry them): presigned parts go
      // straight client→bucket, and only the completed keys are sent.
      //
      // `stagedVideos` is the cleanup ledger: once `complete` runs, those
      // objects are real and billed whether or not the row below is ever
      // created. Every exit path that does not persist them discards them.
      const videoKeys = new Map<string, string>()
      for (const item of queue) {
        if (item.kind !== 'video') continue
        const key = registrationVideoKeys.current.get(item.url) ?? await uploadVideoMultipart(item.file, VIDEO_ENDPOINTS, setVideoProgress, (stage, bytes) => setTransfer({ label: stage === 'preparing' ? `Menyiapkan video ${item.file.name}…` : stage === 'confirming' ? `Menyelesaikan upload video ${item.file.name}…` : `Mengunggah video ${item.file.name} ke Cloudflare…`, bytes }))
        registrationVideoKeys.current.set(item.url, key)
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

      registrationSent = true
      setTransfer({ label: 'Mengirim berkas ke server…' })
      const res = await postFormWithProgress('/api/contents', form, bytes => setTransfer(bytes ? { label: 'Mengirim berkas ke server…', bytes } : { label: 'Menyimpan media dan mendaftarkan konten…' }))
      let data: { added?: unknown[]; errors?: string[]; error?: string } | null = null
      try {
        data = await res.json()
      } catch {
        // Non-JSON body (e.g. an HTML error page from a 500)
      }
      if (!res.ok) {
        // An error response does not establish that a storage/DB commit failed.
        // Keep this operation and staged keys for readback/retry.
        toast.error(data?.error ?? `Upload gagal (HTTP ${res.status})`)
        return
      }
      registrationOperation.current = null
      registrationVideoKeys.current.clear()
      toast.success('Content tersimpan')
      for (const error of data?.errors ?? []) toast.error(error)
      resetForm()
      setOpen(false)
      router.refresh()
    } catch (err) {
      // Covers a throw from the video staging loop, the fetch itself, or a
      // network drop mid-POST — in all of those the row may not exist.
      if (!registrationSent) {
        void discardUploadedVideos(stagedVideos)
        registrationVideoKeys.current.clear()
      }
      toast.error(err instanceof Error ? `Upload gagal: ${err.message}` : 'Upload gagal')
    } finally {
      setSaving(false)
      setVideoProgress(null)
      setTransfer(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      {!creatorSpaceSource && <DialogTrigger asChild>
        <NewActionButton>+ New Content</NewActionButton>
      </DialogTrigger>}

      {/* ONE dialog, ONE media queue: the left preview pane is always the same
          tree (picker + strip) whatever the media, so nothing ever shifts —
          the jenis is derived from the queue, not chosen. */}
      <DialogContent
        showCloseButton={false}
        className={`w-fit max-w-none gap-0 border-0 bg-transparent p-0 ring-0 shadow-none ${creatorSpaceSource ? 'motion-reduce:data-open:animate-none motion-reduce:data-closed:animate-none' : ''} sm:max-w-none [&>button]:hidden [&>[data-slot=dialog-overlay]]:bg-transparent`}
      >
        {/* lg+ left padding reserves the floating strip's footprint INSIDE the
            dialog (w-36 thumb column + mr-5 gap), so [strip | card | form]
            centers as one composition — same value as new-product-dialog. */}
        <div className="flex max-h-[calc(100dvh-2rem)] flex-col gap-6 overflow-y-auto lg:max-h-[min(calc(100dvh-120px),853px)] lg:flex-row lg:items-stretch lg:overflow-visible lg:pl-[10.25rem]">
          {/* Left: the media queue. Strip anchors to THIS wrapper (right-full =
              the picker card's left edge); below lg it degrades to an inline
              row under the card — see ProductPhotoStrip.

              The lg cap is NOT `max-w-none` — same Safari-only bug and same fix
              as new-product-dialog.tsx (2026-10-06): with `max-w-none` +
              `w-auto` + `shrink-0`, WebKit sized this wrapper from the picked
              file's INTRINSIC width, so a large photo pushed the card (and the
              form beside it) far to the right. The cap equals the picker's own
              lg width (`height × 9/16`, capped at 853px → 480px), so healthy
              layout is unchanged. */}
          <div className="relative flex w-full max-w-[340px] shrink-0 flex-col items-center gap-3 self-center lg:h-[min(calc(100dvh-120px),853px)] lg:w-auto lg:max-w-[min(calc((100dvh-120px)*9/16),480px)] lg:self-auto">
            {creatorSpaceSource ? <>
              <div data-slot="import-media-preview" className="relative aspect-[9/16] h-auto w-full max-w-[340px] shrink-0 self-center overflow-hidden rounded-[38px] bg-black dark:bg-white lg:h-[min(calc(100dvh-120px),853px)] lg:w-auto lg:max-w-none lg:self-auto">
                {importMedia.status === 'ready' ? importMedia.media?.length ? <div className="absolute inset-x-0 top-0 bottom-24"><CreatorSpaceMediaPreview media={importMedia.media} title="Preview carousel untuk Library" /></div> : <StagedMediaPreview src={importMedia.previewUrl} kind={importMedia.kind} onVideoPreviewFrame={(src, time) => setVideoPreviewTimes(before => before[src] === time ? before : { ...before, [src]: time })} /> : driveFolderId(creatorSpaceSource.driveUrl) ? <p className="p-4 text-sm text-muted-foreground">Carousel tersimpan pada versi kiriman. Siapkan media untuk membuka preview Library.</p> : <DrivePreview title="Preview kiriman untuk library" src={drivePreviewUrl(creatorSpaceSource.driveUrl)} sourceUrl={creatorSpaceSource.driveUrl} />}
              <div className="absolute inset-x-0 bottom-0 flex flex-col gap-2 bg-background/90 p-4 backdrop-blur-md" aria-live="polite">
                {importError && <p className="text-sm text-destructive">{importError}</p>}
                {checkingImport || uploadingImport || importMedia.status === 'importing' ? importError ? null : <OperationProgress label={importMedia.status === 'importing' && importMedia.progress ? IMPORT_PROGRESS_LABELS[importMedia.progress.stage] : checkingImport ? 'Memeriksa status upload…' : 'Menyiapkan impor media…'} bytes={importMedia.status === 'importing' && importMedia.progress?.stage === 'downloading' && importMedia.progress.loadedBytes !== undefined ? { loadedBytes: importMedia.progress.loadedBytes, totalBytes: importMedia.progress.totalBytes } : undefined} /> : importMedia.status === 'ready' ? <p className="text-sm text-muted-foreground">Upload selesai — lengkapi Register Content.</p> : importMedia.status === 'completed' ? <p className="text-sm text-muted-foreground">Content sudah tersimpan di Library.</p> : importMedia.status === 'unknown' || importMedia.status === 'stale' ? <p className="text-sm text-muted-foreground">{importMedia.error ?? 'Upload perlu diperiksa sebelum dilanjutkan.'}</p> : <Button onClick={() => void startImport()} disabled={uploadingImport || checkingImport || Boolean(importError)}>{importMedia.status === 'failed' ? 'Coba Upload Lagi' : 'Mulai Upload'}</Button>}
                {importMedia.status === 'failed' && <p className="text-sm text-destructive">{importMedia.error}</p>}
                {(importError || importMedia.status === 'unknown' || importMedia.status === 'importing' || importMedia.status === 'completed') && <Button variant="outline" disabled={checkingImport || uploadingImport} onClick={() => { setCheckingImport(true); setImportRefresh((value) => value + 1) }}>Periksa Status</Button>}
                {importError && <p className="text-sm text-muted-foreground">Periksa status sebelum mengulangi upload.</p>}
              </div>
              </div>
              {!(importMedia.status === 'ready' && importMedia.media?.length) && <ProductPhotoStrip
                items={importMedia.status === 'ready' ? [{ url: importMedia.previewUrl, kind: importMedia.kind }] : []}
                videoPreviewTimes={videoPreviewTimes}
                selectedIndex={0}
                onSelect={() => {}}
                onReorder={() => {}}
              />}
            </> : <>
            <ProductPhotoPicker
              previewUrl={queue[previewIndex]?.url ?? null}
              previewKind={queue[previewIndex]?.kind ?? 'photo'}
              onVideoPreviewFrame={(src, time) => setVideoPreviewTimes(before => before[src] === time ? before : { ...before, [src]: time })}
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
              videoPreviewTimes={videoPreviewTimes}
              selectedIndex={previewIndex}
              onSelect={setPreviewIndex}
              onReorder={reorderQueue}
            />
            </>}
          </div>

          {/* Right: THE one form pane — shell identical across jenis, fields
              switch conditionally below.

              `sm:w-[26rem]` (416px) — settled 2026-10-07, the same change and
              the same reasoning as new-product-dialog.tsx: 448px was too wide
              (wider than the photo it sits beside), 384px too narrow, and
              416px is the midpoint that keeps every placeholder readable. */}
          <div className="flex min-w-0 shrink-0 flex-col self-center overflow-hidden rounded-xl bg-popover text-popover-foreground ring-1 ring-foreground/10 shadow-lg sm:w-[26rem] lg:self-stretch">
            <div className="flex items-start justify-between gap-3 border-b p-6 pb-4">
              <div className="min-w-0">
                <DialogTitle className="text-lg">Register Content</DialogTitle>
                {/* No description: it listed the fields in order, which the
                    form below already shows, and named the auto-derived jenis
                    before the operator has chosen a file. The primitive stays,
                    empty, so its aria wiring is intact (2026-09-24). */}
                <DialogDescription className="sr-only">
                  {creatorSpaceSource ? 'Mulai upload media dari preview, lalu lengkapi dan simpan Register Content.' : 'Isi data content, lalu unggah foto atau video.'}
                </DialogDescription>
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Tutup"
                className="mt-0.5 shrink-0 text-muted-foreground hover:text-foreground"
                disabled={saving}
                onClick={() => handleOpenChange(false)}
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
                    value={creatorSpaceSource ? 'Ditentukan setelah media divalidasi' : formatContentCode(nextNumber, jenis ?? 'single_photo')}
                    readOnly
                    className="bg-muted font-mono"
                  />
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

                <Field data-invalid={attempted && !filled.creator}><FieldLabel htmlFor="content-creator">Creator</FieldLabel>{creatorSpaceSource ? <Input id="content-creator" value={creatorSpaceSource.creatorName} readOnly /> : <CreatorPicker id="content-creator" value={creatorId} onChange={setCreatorId} disabled={saving} invalid={attempted && !filled.creator} />}{attempted && !filled.creator && <FieldError>Creator wajib dipilih.</FieldError>}</Field>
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

                {/* Tag (2026-10-07): optional, and deliberately last of the
                    three small controls — Metode and PIC are required picks,
                    this one is a free-form label. Sitting after them keeps the
                    required fields in one uninterrupted run. */}
                <Field>
                  <FieldLabel htmlFor="content-tags">Tag</FieldLabel>
                  <ContentTagPicker
                    id="content-tags"
                    value={tags}
                    onChange={setTags}
                    suggestions={tagSuggestions}
                    disabled={saving}
                  />
                </Field>

                {/* Featured products — shared by every jenis (ADR-0008), last
                    field before submit. Table order matters: row 1 is the
                    primary ({link}). */}
                <Field data-invalid={(attempted && !filled.products) || undefined}>
                  <FieldLabel>Produk</FieldLabel>
                  <ContentProductsTable
                    products={creatorSpaceSource ? products.filter((product) => product.brand.trim().toLowerCase() === creatorSpaceSource.brand.trim().toLowerCase()) : products}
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

                {/* Fast-track publication setup (optional): pick Akun Konten + auto caption so the new Content enters Weekly Planner as ready immediately. */}
                <Field>
                  <FieldLabel htmlFor="register-content-account">
                    Akun Konten (Opsional · Langsung Siap Jadwal)
                  </FieldLabel>
                  <Select
                    value={accountUsername ?? '__none__'}
                    onValueChange={(next) => {
                      const nextHandle = next === '__none__' ? null : next
                      setAccountUsername(nextHandle)
                      if (!nextHandle) {
                        setCaptionDraft('')
                        setCaptionTouched(false)
                      }
                    }}
                    disabled={saving || accountOptions === null}
                  >
                    <SelectTrigger id="register-content-account" className="w-full">
                      <SelectValue
                        placeholder={
                          accountOptions === null ? 'Memuat akun…' : 'Pilih nanti di Workspace'
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Pilih nanti di Workspace</SelectItem>
                      {(accountOptions ?? []).map((option) => (
                        <SelectItem key={option.id} value={option.username}>
                          {option.slot
                            ? `${option.displayLabel} · ${option.slot.deviceName} (Slot ${option.slot.slotNumber}/2)`
                            : option.displayLabel}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    {accountUsername
                      ? 'Begitu disimpan, Content otomatis siap masuk Auto-Fill Seminggu di Planner Mingguan.'
                      : 'Biarkan kosong bila ingin menentukan akun dan caption nanti di Workspace.'}
                  </p>
                </Field>

                {accountUsername && (
                  <Field>
                    <div className="flex items-center justify-between gap-2">
                      <FieldLabel htmlFor="register-content-caption">Caption Publikasi</FieldLabel>
                      {captionTouched && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          disabled={saving}
                          onClick={() => {
                            setCaptionTouched(false)
                            setCaptionDraft('')
                          }}
                        >
                          Isi dari Template
                        </Button>
                      )}
                    </div>
                    <Textarea
                      id="register-content-caption"
                      rows={3}
                      value={effectiveCaption}
                      onChange={(event) => {
                        setCaptionTouched(true)
                        setCaptionDraft(event.target.value)
                      }}
                      placeholder="Caption otomatis dari template produk..."
                      disabled={saving}
                    />
                  </Field>
                )}

                {attempted && !filled.media && (
                  <FieldError>{creatorSpaceSource ? 'Klik Mulai Upload dan tunggu upload selesai sebelum Simpan Register.' : 'Unggah minimal satu foto atau video.'}</FieldError>
                )}
              </FieldGroup>
            </div>
            <DialogFooter className="flex-col sm:flex-col border-t p-6 pt-4">
              {saving && <OperationProgress label={creatorSpaceSource ? 'Mendaftarkan konten ke Library…' : transfer?.label ?? 'Menyiapkan upload…'} bytes={transfer?.bytes} />}
              <Button onClick={handleSubmit} disabled={saving || uploadingImport || (creatorSpaceSource !== undefined && importMedia.status === 'importing')}>
                {saving ? (creatorSpaceSource ? 'Menambahkan…' : 'Mengunggah...') : creatorSpaceSource ? 'Simpan Register' : 'Upload'}
              </Button>
            </DialogFooter>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
