'use client'

import { driveThumbnailUrl } from '@/lib/creator-space-types'

import { useEffect, useRef, useState } from 'react'
import { reconcileImportStatus, IMPORT_PROGRESS_LABELS, type CreatorSpaceMediaStatus } from '@/lib/creator-space-import-types'
import { OperationProgress, type TransferProgress } from './operation-progress'
import { StagedMediaPreview } from './staged-media-preview'
import { postFormWithProgress } from './upload-request-client'
import Link from 'next/link'
import { X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { ContentProductsTable } from '@/components/content-products-table'
import { ContentTagPicker } from '@/components/content-tag-picker'
import { CreatorPicker } from '@/components/creator-picker'
import { NewActionButton } from '@/components/new-action-button'
import { ProductPhotoPicker } from '@/components/product-photo-picker'
import { ProductPhotoStrip } from '@/components/product-photo-strip'
import {
  RegisterPlatformsField,
  RegisterSecondCaptionField, PLATFORM_LABELS } from '@/components/register-publication-fields'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Field, FieldContent, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { RegisterScheduleField } from '@/components/register-schedule-field'
import { accountIdentityKey } from '@/lib/auto-schedule'
import {
  needsSecondCaption,
  planRegisterPlatforms,
  type CrossPostSetting,
  type RegisterAccount,
  type RegisterPlatform,
} from '@/lib/register-publication-plan'
import { BUSINESS_TIMEZONE } from '@/lib/day-window'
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
import {
  SETTINGS_BOTTOM_BAR,
  SETTINGS_CARD,
  SETTINGS_HEADING,
  SETTINGS_HINT,
  SETTINGS_LABEL,
  SETTINGS_ROUND_BUTTON,
  SETTINGS_ROW,
  SETTINGS_TEXTAREA,
  SETTINGS_TOP_BAR,
  SETTINGS_TRIGGER,
  SETTINGS_VALUE,
} from '@/lib/settings-list-styles'
import { cn } from '@/lib/utils'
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

/** One slide of a Creator submission; the Drive picture shows until our own copy is ready. */
interface ImportSlide {
  url: string
  kind: MediaKind
  thumbnailUrl?: string
}

function importSlides(source: { driveUrl: string; mediaLinks?: string[] }, status: CreatorSpaceMediaStatus): ImportSlide[] {
  const pictures = (source.mediaLinks?.length ? source.mediaLinks : [source.driveUrl]).map((link) => {
    const fileId = /\/file\/d\/([\w-]+)/.exec(link)?.[1]
    return fileId ? driveThumbnailUrl(fileId) : undefined
  })
  if (status.status !== 'ready') return pictures.flatMap((url) => (url ? [{ url, kind: 'photo' as const, thumbnailUrl: url }] : []))
  const media = status.media?.length ? status.media : [{ url: status.previewUrl, kind: status.kind }]
  return media.map(({ url, kind }, index) => ({ url, kind, thumbnailUrl: pictures[index] }))
}

/** One Akun identity, with every platform row it owns. */
interface RegisterAccountOption {
  id: string
  username: string
  displayLabel: string
  slot?: AccountDeviceSlotSummary
  members: RegisterAccount[]
}

const scheduleStamp = new Intl.DateTimeFormat('id-ID', {
  timeZone: BUSINESS_TIMEZONE,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
})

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
  creatorSpaceSource?: { id: string; revision: number; driveUrl: string; mediaLinks?: string[]; creatorId: string; creatorName: string; brand: string }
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
    RegisterAccountOption[] | null
  >(null)
  const [captionTemplate, setCaptionTemplate] = useState('Cek {produk} di sini: {link}')
  const [accountUsername, setAccountUsername] = useState<string | null>(null)
  const [captionDraft, setCaptionDraft] = useState('')
  const [captionTouched, setCaptionTouched] = useState(false)
  const [secondCaption, setSecondCaption] = useState('')
  /** Affiliate link per product; null means only the direct catalog link exists, which is never posted. */
  const [affiliateLinks, setAffiliateLinks] = useState<ReadonlyMap<string, string | null>>(new Map())
  const [photoPhones, setPhotoPhones] = useState<ReadonlySet<string>>(new Set())
  const [deviceSlots, setDeviceSlots] = useState<Record<string, AccountDeviceSlotSummary>>({})
  const [excludedPlatforms, setExcludedPlatforms] = useState<ReadonlySet<RegisterPlatform>>(new Set())
  const [crossPostPrefs, setCrossPostPrefs] = useState<Record<string, CrossPostSetting>>({})
  /** Null follows the nearest free hour, which the server recomputes on save. */
  const [scheduleSlot, setScheduleSlot] = useState<string | null>(null)
  const [scheduleLater, setScheduleLater] = useState(false)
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
  const autoStarted = useRef('')
  /** What a save that is waiting for the media looks at. */
  const importState = useRef<{ media: CreatorSpaceMediaStatus; error: string | null }>({ media: importMedia, error: importError })
  useEffect(() => { importState.current = { media: importMedia, error: importError } }, [importMedia, importError])
  const [waitingForMedia, setWaitingForMedia] = useState(false)
  const stopWaiting = useRef(false)
  useEffect(() => {
    stopWaiting.current = false
    return () => { stopWaiting.current = true }
  }, [])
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
                tiktokCartStatus?: string
                bufferReady?: boolean
              }>
              deviceSlots?: Record<string, AccountDeviceSlotSummary>
              captionTemplate?: string
              crossPostPrefs?: Record<string, CrossPostSetting>
              photoPhones?: string[]
              options?: Array<{ id: string; affiliateShopeeLink: string | null }>
            }>)
          : null,
      )
      .then((data) => {
        if (cancelled || !data) return
        const slots = data.deviceSlots ?? {}
        setCrossPostPrefs(data.crossPostPrefs ?? {})
        setDeviceSlots(slots)
        setPhotoPhones(new Set(data.photoPhones))
        setAffiliateLinks(new Map((data.options ?? []).map((option) => [option.id, option.affiliateShopeeLink])))
        if (typeof data.captionTemplate === 'string') setCaptionTemplate(data.captionTemplate)
        const byIdentity = new Map<
          string,
          RegisterAccountOption
        >()
        for (const acc of data.accounts ?? []) {
          const identity = accountIdentityKey(acc)
          if (!identity) continue
          const member: RegisterAccount = {
            id: acc.id,
            platform: acc.platform,
            username: acc.username,
            tiktokCartStatus: acc.tiktokCartStatus,
            bufferReady: acc.bufferReady,
          }
          const foundSlot = slots[`id:${acc.id}`] ?? slots[identity] ?? slots[`legacy:${identity}`]
          const existing = byIdentity.get(identity)
          if (!existing) {
            byIdentity.set(identity, {
              id: acc.id,
              username: identity,
              displayLabel: acc.groupName?.trim() || identity,
              slot: foundSlot,
              members: [member],
            })
          } else {
            existing.members.push(member)
            if (!existing.slot && foundSlot) existing.slot = foundSlot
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

  // The copy to our own storage needs no decision, so nobody has to start it (ADR-0108).
  useEffect(() => {
    const source = `${sourceId}:${sourceRevision}`
    if (!sourceId || !open || checkingImport || importError || importMedia.status !== 'idle' || autoStarted.current === source) return
    autoStarted.current = source
    void startImport()
  })

  /** Saving never needs a second click: it waits for the rest of the copy. Null when the panel was closed. */
  const waitForMedia = async () => {
    if (importMedia.status === 'failed') {
      await startImport()
      await new Promise((resolve) => setTimeout(resolve, 300))
    }
    while (!stopWaiting.current) {
      const { media, error } = importState.current
      if (media.status === 'ready') return media
      if (error) throw new Error(error)
      if (media.status === 'completed') throw new Error('Content sudah tersimpan di Library.')
      if (media.status !== 'idle' && media.status !== 'importing') throw new Error(media.error ?? 'Media perlu diperiksa sebelum disimpan.')
      await new Promise((resolve) => setTimeout(resolve, 300))
    }
    return null
  }

  // Jenis is DERIVED from the queue — never chosen, never stored as state.
  const jenis = deriveJenis(queue)
  const slides = creatorSpaceSource ? importSlides(creatorSpaceSource, importMedia) : []
  const slide = slides[Math.min(previewIndex, slides.length - 1)]

  const selectedAccount = accountOptions?.find((option) => option.username === accountUsername)
  const platformPlans = planRegisterPlatforms({
    accounts: selectedAccount?.members ?? [],
    deviceSlots,
    crossPost: accountUsername && Object.hasOwn(crossPostPrefs, accountUsername) ? crossPostPrefs[accountUsername] : undefined,
    excluded: excludedPlatforms,
    carousel: creatorSpaceSource ? slides.length > 1 : jenis === 'carousel',
    photoPhones,
  })
  const targetPlans = platformPlans.filter((plan) => plan.selected)
  const secondCaptionTargets = targetPlans
    .filter(needsSecondCaption)
    .map((plan) => (plan.platform === 'facebook' ? 'komentar Facebook' : 'Threads'))
    .join(' dan ')
  const wantsSchedule = accountUsername !== null && !scheduleLater
  const unlinkedProducts = wantsSchedule
    ? selectedProducts.filter((product) => !affiliateLinks.get(product.id)).map((product) => product.name)
    : []
  const scheduleBlocked = wantsSchedule && (targetPlans.length === 0 || unlinkedProducts.length > 0)

  // Required-field map — drives both gating and FieldErrors.
  const filled = {
    products: selectedProducts.length > 0,
    creationMethod: creationMethod !== null,
    pic: picMemberId !== null,
    creator: creatorId !== '',
    // No media at all → the jenis is undecidable, so the form is incomplete.
    // A Creator submission brings its own media, so there is nothing to fill in.
    ...(creatorSpaceSource ? {} : { media: queue.length > 0 }),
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
    setSecondCaption('')
    setExcludedPlatforms(new Set())
    setScheduleSlot(null)
    setScheduleLater(false)
    setAttempted(false)
  }

  const handleOpenChange = (next: boolean) => {
    if (saving && !waitingForMedia) return
    setOpen(next)
    if (!next) { stopWaiting.current = true; resetForm(); onClose?.() }
  }

  /**
   * Runs after the Content is safely stored, so nothing here may read as a
   * failed upload: a clash or an outage leaves a Content that can be scheduled
   * from the Workspace.
   */
  const scheduleSaved = async (contentId: string) => {
    setTransfer({ label: 'Menjadwalkan ke platform…' })
    try {
      const response = await fetch('/api/auto-schedule/schedule-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contentId,
          // Cross-posted platforms are published by Instagram itself.
          platforms: targetPlans.filter((plan) => !plan.linked).map((plan) => plan.platform),
          ...(scheduleSlot ? { startScheduledAt: scheduleSlot } : {}),
        }),
      })
      const data = (await response.json()) as {
        error?: string
        blockStartAt?: string
        scheduled?: unknown[]
        skippedPlatforms?: { platform: RegisterPlatform; reason: string }[]
      }
      if (!response.ok || !data.blockStartAt) {
        toast.error(`Content tersimpan, tapi belum terjadwal: ${data.error ?? 'jadwal ditolak'}. Atur lagi di Workspace.`)
        return
      }
      toast.success(`Content tersimpan dan terjadwal ${scheduleStamp.format(new Date(data.blockStartAt))} WIB`)
      for (const skipped of data.skippedPlatforms ?? []) toast.warning(`${PLATFORM_LABELS[skipped.platform]} belum terjadwal: ${skipped.reason}`)
    } catch {
      toast.warning('Content tersimpan, tapi jadwalnya belum terkonfirmasi. Periksa di Workspace.')
    }
  }

  const handleSubmit = async () => {
    if (missingRequired || scheduleBlocked) {
      setAttempted(true)
      return
    }
    if (saving) return
    if (creatorSpaceSource) {
      setSaving(true)
      stopWaiting.current = false
      try {
        setWaitingForMedia(true)
        const media = await waitForMedia().finally(() => setWaitingForMedia(false))
        if (!media) return
        const payload = {
          attemptId: media.attemptId,
          expectedRevision: creatorSpaceSource.revision,
          productIds: selectedProducts.map((product) => product.id),
          picMemberId,
          creationMethod,
          tagIds: tags,
          ...(accountUsername
            ? {
                accountUsername,
                caption: effectiveCaption.trim(),
                ...(secondCaptionTargets && secondCaption.trim() ? { secondCaption: secondCaption.trim() } : {}),
                preparePublication: true,
              }
            : {}),
        }
        const response = await fetch(`/api/creator-space/review/${creatorSpaceSource.id}/register-content`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        const data: { error?: string; contentId?: string } = await response.json()
        if (!response.ok) throw new Error(data.error ?? 'Impor belum terkonfirmasi; periksa sebelum mengulangi')
        if (wantsSchedule && data.contentId) await scheduleSaved(data.contentId)
        else toast.success(
          accountUsername
            ? `Content tersimpan & langsung Siap Jadwal untuk @${accountUsername}`
            : 'Content tersimpan di library',
        )
        setOpen(false)
        await onCreated?.()
        onClose?.()
      } catch (error) { toast.error(error instanceof Error ? error.message : 'Impor belum terkonfirmasi; periksa sebelum mengulangi') }
      finally { setSaving(false); setTransfer(null) }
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
        if (secondCaptionTargets && secondCaption.trim()) form.append('secondCaption', secondCaption.trim())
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
      let data: { added?: { id: string }[]; errors?: string[]; error?: string } | null = null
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
      const contentId = data?.added?.[0]?.id
      if (wantsSchedule && contentId) await scheduleSaved(contentId)
      else toast.success('Content tersimpan')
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

  const closeButton = (
    <Button
      variant="outline"
      className={SETTINGS_ROUND_BUTTON}
      aria-label="Tutup"
      disabled={saving && !waitingForMedia}
      onClick={() => handleOpenChange(false)}
    >
      <X />
    </Button>
  )
  const requiredTotal = Object.keys(filled).length
  const requiredDone = Object.values(filled).filter(Boolean).length
  const requiredRing = (
    <span className="absolute right-4 flex items-center gap-1.5 text-sm" aria-hidden="true" title="Data wajib yang sudah terisi">
      <svg viewBox="0 0 20 20" className="size-4.5! -rotate-90" fill="none" strokeWidth="3">
        <circle cx="10" cy="10" r="8" className="stroke-current opacity-20" />
        <circle
          cx="10"
          cy="10"
          r="8"
          pathLength={requiredTotal}
          strokeDasharray={`${requiredDone} ${requiredTotal}`}
          className="stroke-sky-500 transition-[stroke-dasharray] duration-300 motion-reduce:transition-none"
        />
      </svg>
      <span className="tabular-nums">{requiredDone}/{requiredTotal}</span>
    </span>
  )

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
        className={`w-[calc(100vw-2rem)] max-h-none max-w-none gap-0 overflow-visible rounded-none border-0 bg-transparent p-0 dark:bg-transparent lg:grid-cols-[auto] max-sm:h-dvh max-sm:w-screen max-sm:rounded-none max-sm:bg-muted max-sm:dark:bg-background lg:w-fit ring-0 shadow-none ${creatorSpaceSource ? 'motion-reduce:data-open:animate-none motion-reduce:data-closed:animate-none' : ''} sm:max-w-none [&>button]:hidden [&>[data-slot=dialog-overlay]]:bg-transparent`}
      >
        {/* lg+ left padding reserves the floating strip's footprint INSIDE the
            dialog (w-36 thumb column + mr-5 gap), so [strip | card | form]
            centers as one composition — same value as new-product-dialog. */}
        {/* Below sm the dialog is a full screen: title bar, one scroller, and a
            submit button that stays in reach (2026-12-25). */}
        <div className="flex max-h-[calc(100dvh-2rem)] flex-col gap-6 overflow-y-auto scroll-py-24 max-sm:h-dvh max-sm:max-h-none max-sm:gap-0 lg:max-h-[min(calc(100dvh-120px),853px)] lg:flex-row lg:items-stretch lg:overflow-visible lg:pl-[10.25rem]">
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
          <div className={cn(SETTINGS_TOP_BAR, 'sticky top-0 shrink-0 sm:hidden')}>
            <p aria-hidden="true" className="min-w-0 flex-1 truncate pl-2 text-base font-medium">Register Content</p>
            {closeButton}
          </div>
          <div className="relative flex w-full max-w-[340px] shrink-0 flex-col items-center gap-3 self-center max-sm:max-w-none max-sm:gap-0 max-sm:px-4 max-sm:pt-1 lg:h-[min(calc(100dvh-120px),853px)] lg:w-auto lg:max-w-[min(calc((100dvh-120px)*9/16),480px)] lg:self-auto">
            {creatorSpaceSource ? <>
              <div data-slot="import-media-preview" className="relative aspect-[9/16] h-auto w-full max-w-[340px] shrink-0 self-center overflow-hidden rounded-[38px] bg-black max-sm:aspect-auto max-sm:h-[38dvh] max-sm:max-w-none max-sm:rounded-[1.625rem] dark:bg-muted lg:h-[min(calc(100dvh-120px),853px)] lg:w-auto lg:max-w-none lg:self-auto">
                {slide
                  ? <StagedMediaPreview src={slide.url} kind={slide.kind} onVideoPreviewFrame={(src, time) => setVideoPreviewTimes(before => before[src] === time ? before : { ...before, [src]: time })} />
                  : <p className="p-4 text-sm text-muted-foreground">Media kiriman sedang disiapkan.</p>}
              <div className={cn('absolute inset-x-0 bottom-0 flex flex-col gap-2 bg-background/90 p-4 backdrop-blur-md', importMedia.status === 'ready' && !importError && 'hidden')} aria-live="polite">
                {importError && <p className="text-sm text-destructive">{importError}</p>}
                {checkingImport || uploadingImport || importMedia.status === 'importing' ? importError ? null : <OperationProgress label={importMedia.status === 'importing' && importMedia.progress ? IMPORT_PROGRESS_LABELS[importMedia.progress.stage] : checkingImport ? 'Memeriksa status upload…' : 'Menyiapkan impor media…'} bytes={importMedia.status === 'importing' && importMedia.progress?.stage === 'downloading' && importMedia.progress.loadedBytes !== undefined ? { loadedBytes: importMedia.progress.loadedBytes, totalBytes: importMedia.progress.totalBytes } : undefined} /> : importMedia.status === 'ready' || importMedia.status === 'idle' ? null : importMedia.status === 'completed' ? <p className="text-sm text-muted-foreground">Content sudah tersimpan di Library.</p> : importMedia.status === 'unknown' || importMedia.status === 'stale' ? <p className="text-sm text-muted-foreground">{importMedia.error ?? 'Upload perlu diperiksa sebelum dilanjutkan.'}</p> : <Button onClick={() => void startImport()} disabled={uploadingImport || checkingImport || Boolean(importError)}>Coba Lagi</Button>}
                {importMedia.status === 'failed' && <p className="text-sm text-destructive">{importMedia.error}</p>}
                {(importError || importMedia.status === 'unknown' || importMedia.status === 'completed') && <Button variant="outline" disabled={checkingImport || uploadingImport} onClick={() => { setCheckingImport(true); setImportRefresh((value) => value + 1) }}>Periksa Status</Button>}
                {importError && <p className="text-sm text-muted-foreground">Periksa status sebelum mengulangi upload.</p>}
              </div>
              </div>
              <div className={cn('contents', slides.length < 2 && 'max-sm:hidden')}>
                <ProductPhotoStrip items={slides} videoPreviewTimes={videoPreviewTimes} selectedIndex={previewIndex} onSelect={setPreviewIndex} />
              </div>
            </> : <>
            <ProductPhotoPicker
              previewUrl={queue[previewIndex]?.url ?? null}
              previewKind={queue[previewIndex]?.kind ?? 'photo'}
              onVideoPreviewFrame={(src, time) => setVideoPreviewTimes(before => before[src] === time ? before : { ...before, [src]: time })}
              accept={MEDIA_ACCEPT}
              onPickFiles={handlePickFiles}
              invalid={attempted && !filled.media}
              label="foto atau video"
              className="max-sm:aspect-auto max-sm:h-[38dvh] max-sm:max-w-none max-sm:rounded-[1.625rem] dark:bg-muted dark:[&_button]:text-white dark:[&_label]:text-white"
              multiple
              fileCount={queue.length}
              progress={videoProgress}
              onDelete={queue.length > 0 ? deletePreviewed : undefined}
            />
            <div className={cn('contents', queue.length < 2 && 'max-sm:hidden')}>
              <ProductPhotoStrip
                items={queue}
                videoPreviewTimes={videoPreviewTimes}
                selectedIndex={previewIndex}
                onSelect={setPreviewIndex}
                onReorder={reorderQueue}
              />
            </div>
            </>}
          </div>

          {/* Right: THE one form pane — shell identical across jenis, fields
              switch conditionally below.

              `sm:w-[26rem]` (416px) — settled 2026-10-07, the same change and
              the same reasoning as new-product-dialog.tsx: 448px was too wide
              (wider than the photo it sits beside), 384px too narrow, and
              416px is the midpoint that keeps every placeholder readable. */}
          <div className="flex w-full min-w-0 shrink-0 flex-col self-center overflow-clip rounded-[2rem] bg-muted text-popover-foreground dark:bg-background ring-1 ring-foreground/10 shadow-lg max-sm:grow max-sm:overflow-visible max-sm:rounded-none max-sm:shadow-none max-sm:ring-0 sm:w-[26rem] lg:self-stretch">
            {/* One scroller for bar, form and submit: both bars float over the
                rows as they pass underneath (2026-12-25). */}
            <div className="flex min-h-0 flex-1 scroll-py-24 flex-col lg:overflow-y-auto">
            <div className={cn(SETTINGS_TOP_BAR, 'sticky top-0 shrink-0 max-sm:static max-sm:p-0 max-sm:before:hidden')}>
              <DialogTitle className="min-w-0 flex-1 truncate pl-2 text-base max-sm:sr-only">Register Content</DialogTitle>
              {/* No visible description: it only listed the fields the form
                  already shows. Kept for its aria wiring (2026-09-24). */}
              <DialogDescription className="sr-only">
                {creatorSpaceSource ? 'Lengkapi data content, lalu simpan ke Library. Media kiriman disalin otomatis.' : 'Isi data content, lalu unggah foto atau video.'}
              </DialogDescription>
              <span className="contents max-sm:hidden">{closeButton}</span>
            </div>
            <div className="px-4 pt-1 max-sm:pt-5">
              <fieldset disabled={saving} className="contents">
              <FieldGroup className="settings-plain gap-6">
                <FieldGroup className={SETTINGS_CARD}>
                {/* ID Content first: readonly preview whose letter follows the
                    DERIVED jenis (S/C/R), so the user sees the format the
                    upload will produce — it is never chosen explicitly. The
                    real number is assigned server-side on submit. */}
                <Field orientation="horizontal" className={SETTINGS_ROW}>
                  <FieldLabel htmlFor="new-content-code" className={SETTINGS_LABEL}>ID Content</FieldLabel>
                  <Input
                    id="new-content-code"
                    value={creatorSpaceSource ? 'Otomatis' : formatContentCode(nextNumber, jenis ?? 'single_photo')}
                    readOnly
                    className="h-13 rounded-none border-0 bg-transparent p-0 text-right text-base text-muted-foreground shadow-none focus-visible:ring-0 sm:text-[15px] dark:bg-transparent"
                  />
                </Field>

                {/* Metode creation — an attribute of the asset itself, so it
                    sits with the content identity above PIC/product (which are
                    assignment metadata). Required by the API, but the button
                    stays enabled: submit sets `attempted` and the FieldError
                    below appears, per the repo's validation convention. */}
                <Field orientation="horizontal" className={cn(SETTINGS_ROW, 'settings-required')} data-invalid={(attempted && !filled.creationMethod) || undefined}>
                  <FieldContent className="flex-none gap-0">
                    <FieldLabel className={SETTINGS_LABEL}>Metode Creation</FieldLabel>
                    {attempted && !filled.creationMethod && <FieldError className="text-xs">Wajib dipilih.</FieldError>}
                  </FieldContent>
                  <Select
                    value={creationMethod ?? undefined}
                    onValueChange={(v) => setCreationMethod(v as CreationMethod)}
                  >
                    <SelectTrigger
                      aria-label="Metode Creation"
                      aria-invalid={attempted && !filled.creationMethod}
                      className={SETTINGS_TRIGGER}
                    >
                      <SelectValue placeholder="Pilih" />
                    </SelectTrigger>
                    <SelectContent align="end">
                      {CREATION_METHODS.map((m) => (
                        <SelectItem key={m} value={m}>
                          {CREATION_METHOD_LABELS[m]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>

                <Field orientation="horizontal" className={cn(SETTINGS_ROW, 'settings-required')} data-invalid={(attempted && !filled.creator) || undefined}>
                  <FieldContent className="flex-none gap-0">
                    <FieldLabel htmlFor="content-creator" className={SETTINGS_LABEL}>Creator</FieldLabel>
                    {attempted && !filled.creator && <FieldError className="text-xs">Wajib dipilih.</FieldError>}
                  </FieldContent>
                  {creatorSpaceSource
                    ? <span id="content-creator" className={SETTINGS_VALUE}>{creatorSpaceSource.creatorName}</span>
                    : <CreatorPicker id="content-creator" row value={creatorId} onChange={setCreatorId} disabled={saving} invalid={attempted && !filled.creator} />}
                </Field>
                <Field orientation="horizontal" className={cn(SETTINGS_ROW, 'settings-required')} data-invalid={(attempted && !filled.pic) || undefined}>
                  <FieldContent className="flex-none gap-0">
                    <FieldLabel className={SETTINGS_LABEL}>PIC</FieldLabel>
                    {attempted && !filled.pic && <FieldError className="text-xs">Wajib dipilih.</FieldError>}
                  </FieldContent>
                  <Select value={picMemberId ?? undefined} onValueChange={setPicMemberId}>
                    <SelectTrigger aria-label="PIC" aria-invalid={attempted && !filled.pic} className={SETTINGS_TRIGGER}>
                      <SelectValue placeholder="Pilih" />
                    </SelectTrigger>
                    <SelectContent align="end">
                      {picMembers.map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>

                {/* Tag (2026-10-07): optional, and deliberately last of the
                    three small controls — Metode and PIC are required picks,
                    this one is a free-form label. Sitting after them keeps the
                    required fields in one uninterrupted run. */}
                <Field orientation="horizontal" className={SETTINGS_ROW}>
                  <FieldLabel htmlFor="content-tags" className={SETTINGS_LABEL}>Tag</FieldLabel>
                  <ContentTagPicker
                    id="content-tags"
                    row
                    value={tags}
                    onChange={setTags}
                    suggestions={tagSuggestions}
                    disabled={saving}
                  />
                </Field>
                </FieldGroup>

                {/* Featured products — shared by every jenis (ADR-0008), last
                    field before submit. Table order matters: row 1 is the
                    primary ({link}). */}
                <Field data-invalid={(attempted && (!filled.products || unlinkedProducts.length > 0)) || undefined}>
                  <FieldLabel className={SETTINGS_HEADING}>Produk</FieldLabel>
                  <div className={SETTINGS_CARD}>
                  <ContentProductsTable
                    list
                    products={creatorSpaceSource ? products.filter((product) => product.brand.trim().toLowerCase() === creatorSpaceSource.brand.trim().toLowerCase()) : products}
                    selected={selectedProducts}
                    onChange={setSelectedProducts}
                    showEmptyHint={false}
                  />
                  </div>
                  {products.length === 0 && (
                    <p className={SETTINGS_HINT}>
                      Belum ada produk terdaftar.{' '}
                      <Link href="/brand-product" className="text-primary underline-offset-2 hover:underline">
                        Register produk dulu
                      </Link>
                      .
                    </p>
                  )}
                  {attempted && !filled.products && (
                    <FieldError className="px-5">Pilih minimal satu produk lewat “Tambah produk”.</FieldError>
                  )}
                  {attempted && unlinkedProducts.length > 0 && (
                    <FieldError className="px-5">
                      Belum ada link affiliate Shopee untuk {unlinkedProducts.join(', ')}. Tambahkan di Brand Product, atau pilih Simpan tanpa jadwal.
                    </FieldError>
                  )}
                </Field>

                {/* Fast-track publication setup (optional): pick Akun Konten + auto caption so the new Content enters Weekly Planner as ready immediately. */}
                <Field>
                  <FieldGroup className={SETTINGS_CARD}>
                  <Field orientation="horizontal" className={SETTINGS_ROW}>
                  <FieldLabel htmlFor="register-content-account" className={SETTINGS_LABEL}>
                    Akun Konten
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
                      setExcludedPlatforms(new Set())
                      setScheduleSlot(null)
                    }}
                    disabled={saving || accountOptions === null}
                  >
                    <SelectTrigger id="register-content-account" className={SETTINGS_TRIGGER}>
                      <SelectValue
                        placeholder={
                          accountOptions === null ? 'Memuat akun…' : 'Pilih nanti'
                        }
                      />
                    </SelectTrigger>
                    <SelectContent align="end">
                      <SelectItem value="__none__">Pilih nanti</SelectItem>
                      {(accountOptions ?? []).map((option) => (
                        <SelectItem key={option.id} value={option.username}>
                          {option.slot
                            ? `${option.displayLabel} · ${option.slot.deviceName} (Slot ${option.slot.slotNumber}/2)`
                            : option.displayLabel}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  </Field>
                  </FieldGroup>
                  {!accountUsername && (
                    <p className={SETTINGS_HINT}>
                      Biarkan kosong bila ingin menentukan akun dan jadwal nanti di Workspace.
                    </p>
                  )}
                </Field>

                {accountUsername && (
                  <RegisterPlatformsField
                    plans={platformPlans}
                    disabled={saving}
                    invalid={attempted && !scheduleLater && targetPlans.length === 0}
                    onToggle={(platform, on) =>
                      setExcludedPlatforms((before) => {
                        const next = new Set(before)
                        if (on) next.delete(platform)
                        else next.add(platform)
                        return next
                      })
                    }
                  />
                )}

                {accountUsername && (
                  <Field>
                    <div className="flex items-center justify-between gap-2 pr-3">
                      <FieldLabel htmlFor="register-content-caption" className={SETTINGS_HEADING}>Caption Publikasi</FieldLabel>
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
                      className={cn(SETTINGS_TEXTAREA, 'min-h-24 rounded-[1.625rem] border bg-card dark:bg-muted/70')}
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

                {accountUsername && secondCaptionTargets && (
                  <RegisterSecondCaptionField
                    value={secondCaption}
                    onChange={setSecondCaption}
                    links={selectedProducts.map((product) => ({ id: product.id, name: product.name, link: affiliateLinks.get(product.id) ?? null }))}
                    targets={secondCaptionTargets}
                    disabled={saving}
                  />
                )}

                {accountUsername && (
                  <RegisterScheduleField
                    account={accountUsername}
                    accountLabel={selectedAccount?.displayLabel ?? accountUsername}
                    slot={scheduleSlot}
                    onSlotChange={setScheduleSlot}
                    later={scheduleLater}
                    onLaterChange={setScheduleLater}
                    disabled={saving}
                  />
                )}

                {attempted && filled.media === false && (
                  <FieldError className="px-5">Unggah minimal satu foto atau video.</FieldError>
                )}
              </FieldGroup>
              </fieldset>
            </div>
            <DialogFooter className={cn(SETTINGS_BOTTOM_BAR, 'max-sm:pb-[max(1rem,env(safe-area-inset-bottom))]')}>
              {saving && <div className="rounded-3xl border border-foreground/10 bg-card/70 px-5 py-3 backdrop-blur-xl"><OperationProgress label={waitingForMedia ? 'Menunggu media selesai disalin…' : transfer?.label ?? (creatorSpaceSource ? 'Mendaftarkan konten ke Library…' : 'Menyiapkan upload…')} bytes={transfer?.bytes} /></div>}
              <Button className="relative h-12 rounded-full shadow-lg hover:bg-primary hover:brightness-90 disabled:opacity-100 disabled:brightness-75 text-base sm:text-[15px]" onClick={handleSubmit} aria-describedby="register-content-progress" disabled={saving}>
                {saving ? 'Menyimpan…' : wantsSchedule ? targetPlans.length ? `Simpan & Jadwalkan ${targetPlans.length} Platform` : 'Simpan & Jadwalkan' : 'Simpan ke Library'}
                {!saving && requiredDone < requiredTotal && requiredRing}
              </Button>
              <span id="register-content-progress" className="sr-only">{requiredDone} dari {requiredTotal} data wajib terisi</span>
            </DialogFooter>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
