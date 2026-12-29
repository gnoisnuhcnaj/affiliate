'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useTheme } from 'next-themes'
import { Trash2 } from 'lucide-react'
import { Reorder } from 'motion/react'
import { toast } from 'sonner'
import { BorderTrail } from '@/components/core/border-trail'
import { Button } from '@/components/ui/button'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  type CarouselApi,
} from '@/components/ui/carousel'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { FreshnessBadge, useBusinessNow } from './use-business-now'
import { freshnessLabel } from '@/lib/day-window'
import { cn } from '@/lib/utils'
import { alignStripThumb } from '@/lib/strip-align'
import { STRIP_SPRING, useStripSelectGuard } from '@/lib/strip-reorder'
import {
  validatePhoto,
  CREATION_METHOD_LABELS,
  JENIS_LABELS,
  mediaKindFor,
  mediaProxyUrl,
} from '@/lib/photos'
import { CAROUSEL_DRAWER_WIDTH, ProductDetailDrawer } from './product-detail-drawer'
import { keepOpenDuringRadixDropdown } from '@/lib/dismiss-guard'
import { ProductEditPanel, type EditPhoto } from './product-edit-panel'
import { ProductPhotoStrip } from './product-photo-strip'
import type { PicMemberOption } from './content-upload-sheet'
import type { ContentItem } from './content-grid'

export interface ProductForCarousel extends ContentItem {
  productName: string
  brand: string
  picName: string
  /** FK to team_members (null on legacy rows) — for the edit drawer's PIC Select. */
  picMemberId?: string | null
  /** Product-OWNED extra slides after the cover (reorderable via PATCH photoOrder). */
  extraFilenames?: string[]
}

/**
 * Overlay text spec for the 9:16 carousel card (agreed 2026-08-22):
 *
 * - Text anchors to the CARD edges (not the painted photo) — stable across
 *   slides regardless of each photo's letterboxing.
 * - Two flex groups with a uniform 24px inset (p-6):
 *   • Bottom-left group: product name, brand flows under it — occupying
 *     the old PIC slot.
 *   • Top-right: close button (also 24px). Bottom-right: Edit button.
 *   • Floating RIGHT of the card (top-aligned, OUTSIDE the photo):
 *     Quick Report + Auto Schedule text-only column (2026-08-29 revision) —
 *     revealed with the card hover, hidden on phones (no hover there).
 * - Type scale: product name 24px bold, brand 16px regular (original
 *   casing); readability over photos comes from the drop-shadow.
 */
export interface ProductCarouselModalProps {
  products: ProductForCarousel[]
  initialIndex: number
  onClose: () => void
  onPhotoDeleted?: (photo: ContentItem) => void
  /**
   * Bottom-left overlay identity: 'code' shows ID Content + jenis (Content
   * page default); 'product' shows product name + brand (Brand Product
   * registry, which has no content code).
   */
  overlay?: 'code' | 'product'
  /**
   * Drawer the Edit button opens for the current slide. Defaults to the
   * photo drawer (Content page); Brand Product injects the registry drawer
   * so its Edit shows Shopee/TikTok links instead of a comment.
   */
  renderDrawer?: (product: ProductForCarousel, open: boolean, onClose: () => void) => ReactNode
  /**
   * Ref to the floating action column. The Radix shell passes it so it can
   * ignore outside-clicks that land there — the column sits outside
   * DialogContent by design. Optional: the morph shell has no overlay to
   * close on outside clicks.
   */
  actionsRef?: React.RefObject<HTMLDivElement | null>
  /**
   * Registry-only edit panel (overlay === 'product'). Its own props live here
   * rather than through `renderDrawer` because it renders in the action column
   * beside the photo, not as an overlay on top of it.
   */
  registryEdit?: {
    brandOptions: string[]
    picMembers: PicMemberOption[]
  }
  /**
   * Content-page modes (ADR-0028), additive and off by default so the Brand
   * Product surfaces are untouched.
   */
  chrome?: {
    /**
     * Draw the card at the panel's own height instead of a fixed viewport
     * calculation. The Workspace centre pane is sized by its layout, not by the
     * window, so `100dvh` would overflow it.
     */
    fillHeight?: boolean
    /** Hide the arrows and the pagination pill. */
    hideNavigation?: boolean
  }
}

/**
 * The carousel composition WITHOUT any dialog shell: strip + slide row +
 * pagination pill + detail drawer. Two shells host it — ProductCarouselModal
 * below (Radix, for row-triggered surfaces) and product-carousel-morph.tsx
 * (shared-layout morph, for photo-card surfaces).
 */
export function CarouselBody({
  products,
  initialIndex,
  onClose,
  onPhotoDeleted,
  overlay = 'code',
  renderDrawer,
  actionsRef,
  registryEdit,
  chrome,
}: ProductCarouselModalProps) {
  const [api, setApi] = useState<CarouselApi | null>(null)
  const [currentSlide, setCurrentSlide] = useState(initialIndex)
  // Null until the client settles "today" — see useBusinessNow.
  const now = useBusinessNow()
  const [drawerOpen, setDrawerOpen] = useState(false)
  // Registry edit opens as a SIDE PANEL in the action column, not a drawer:
  // a drawer covered the photo, leaving no way to see the image being edited.
  const [editOpen, setEditOpen] = useState(false)
  // Which slot of the current product's photo strip is shown. Resets to the
  // main photo whenever the product slide changes.
  const [variantIndex, setVariantIndex] = useState(0)
  // Drag & drop reorder of the product's slots (cover + extras — every slot
  // is product-owned) via Motion Reorder. The override holds the curated
  // order optimistically while PATCH persists it. Resets on product switch.
  const [slotOrder, setSlotOrder] = useState<string[] | null>(null)
  // Synchronous mirror of the order being dragged — Motion's live swaps call
  // onReorder mid-gesture; persist reads from here, not async React state.
  const orderRef = useRef<string[] | null>(null)
  // Whether THIS gesture actually moved a slot: Reorder fires onDragEnd even
  // for a stationary grab, and persisting an unchanged order would spam a
  // "tersimpan" toast + router.refresh for nothing.
  const didMoveRef = useRef(false)
  // Lifted-thumb feedback (z-index/ring classes) keyed by filename.
  const [draggingFilename, setDraggingFilename] = useState<string | null>(null)
  // Pure-iOS Liquid Glass styling (agreed 2026-08-23): every control follows
  // the THEME, not the photo content — light theme → milky glass, dark theme
  // → charcoal glass. No luminance sampling; readability comes from blur +
  // saturate + hairline + shadow, as on iOS.
  const { resolvedTheme } = useTheme()
  const isDarkTheme = resolvedTheme === 'dark'
  const router = useRouter()

  // Track current slide
  useEffect(() => {
    if (!api) return
    const onSelect = () => {
      setCurrentSlide(api.selectedScrollSnap())
      setVariantIndex(0)
      setSlotOrder(null)
      orderRef.current = null
    }
    api.on('select', onSelect)
    return () => {
      api.off('select', onSelect)
    }
  }, [api])

  // Reopen on a different photo: remount via key handles the fresh index,
  // but keep the tracked slide in sync if initialIndex ever changes in place.
  useEffect(() => {
    setCurrentSlide(initialIndex)
    setVariantIndex(0)
    setSlotOrder(null)
    orderRef.current = null
    if (api) api.scrollTo(initialIndex, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialIndex])

  // Slots of the product currently on screen: cover first, then its owned
  // extras — or the drag-curated order while it is in flight. Every slot is
  // product-owned and draggable; gallery-linked photos are NOT slides here.
  // Strip + keyboard nav only appear when there is more than one slot.
  const baseSlots = [
    products[currentSlide]?.filename,
    ...(products[currentSlide]?.extraFilenames ?? []),
  ].filter((f): f is string => Boolean(f))
  const slots = slotOrder ?? baseSlots
  const hasVariants = slots.length > 1

  // The registry edit panel edits the PRODUCT row behind the slide, so it needs
  // the same identity fields the registry drawer used to receive. Null unless
  // the caller opted in (Brand Product), which keeps Content's behaviour as-is.
  const active = products[currentSlide]
  const registryProduct =
    registryEdit && active
      ? {
          id: active.id,
          productName: active.productName,
          brand: active.brand,
          picName: active.picName,
          picMemberId: active.picMemberId ?? null,
          shopeeLink: active.products[0]?.shopeeLink ?? null,
          tiktokLink: active.products[0]?.tiktokLink ?? null,
          uploadedAt: active.uploadedAt,
        }
      : null
  const brandOptions = registryEdit?.brandOptions ?? []
  const picMembers = registryEdit?.picMembers ?? []

  /**
   * Photo queue for the registry edit panel. Owned here, not in the panel:
   * the strip renders beside the photo (outside the panel), so the host has to
   * hold the list. Seeded from the product's slides — slot 0 is the cover.
   *
   * Freshly picked entries carry `filename: null` and a blob URL; they are
   * uploaded when the panel saves.
   */
  const [editPhotos, setEditPhotos] = useState<EditPhoto[]>(
    slots.map((f) => ({ url: mediaProxyUrl(f), filename: f })),
  )
  const [seededPhotosFor, setSeededPhotosFor] = useState('')
  /** Set when the editor reorders the queue; committed on Simpan. */
  const [photoOrderDirty, setPhotoOrderDirty] = useState(false)
  const photoInputRef = useRef<HTMLInputElement | null>(null)
  /**
   * Files picked in this session. They live here — next to the preview pane
   * whose "+ Tambah" control picks them — and are only uploaded when the edit
   * panel saves.
   */
  const [pendingFiles, setPendingFiles] = useState<File[]>([])
  const [mediaSaving, setMediaSaving] = useState(false)
  const [removePhotoOpen, setRemovePhotoOpen] = useState(false)

  const resetEditPhotos = () => {
    for (const photo of editPhotos) {
      if (photo.file) URL.revokeObjectURL(photo.url)
    }
    setPendingFiles([])
    setEditPhotos(slots.map((filename) => ({ url: mediaProxyUrl(filename), filename })))
    setPhotoOrderDirty(false)
    setVariantIndex(0)
  }

  // While editing, the preview follows the editor's queue so photos picked in
  // this session (still local blobs) are visible. Otherwise it follows the
  // saved slots.
  const previewIndex = Math.min(variantIndex, Math.max(0, editPhotos.length - 1))
  const previewPhoto = editOpen ? editPhotos[previewIndex] : undefined
  const savedPreviewKey = slots[variantIndex] ?? active?.filename ?? ''
  const previewUrl = previewPhoto ? previewPhoto.url : mediaProxyUrl(savedPreviewKey)
  const previewIsVideo = previewPhoto
    ? false
    : mediaKindFor(savedPreviewKey) === 'video'

  /** Append picked files as local blobs; upload happens on Simpan. */
  const addPendingFiles = (picked: FileList | null) => {
    if (!picked || picked.length === 0) return
    const accepted: File[] = []
    for (const file of picked) {
      const error = validatePhoto(file.type, file.size)
      if (error || file.size === 0) {
        toast.error(`${file.name}: ${error ?? 'Foto kosong'}`)
        continue
      }
      accepted.push(file)
    }
    if (accepted.length === 0) return
    setPendingFiles((prev) => [...prev, ...accepted])
    setEditPhotos((prev) => {
      // Jump the preview to the FIRST newly appended slot, so picking a photo
      // shows it immediately instead of leaving the pane on the old slide
      // (the new one is off-screen at the bottom of the strip). Same rule as
      // new-product-dialog: "the newest media becomes the previewed one".
      // Index is read from `prev` inside the updater — never from `slots`,
      // which is the PRE-append list at this point.
      setVariantIndex(prev.length)
      return [
        ...prev,
        ...accepted.map((file) => ({ url: URL.createObjectURL(file), filename: null, file })),
      ]
    })
  }

  /** Remove from the draft only; stored objects are deleted on Simpan. */
  const discardPhoto = () => {
    const index = Math.min(variantIndex, editPhotos.length - 1)
    if (mediaSaving || index < 0 || editPhotos.length <= 1) return
    const victim = editPhotos[index]
    if (victim.file) URL.revokeObjectURL(victim.url)
    setEditPhotos((prev) => prev.filter((_, i) => i !== index))
    setPendingFiles((prev) => prev.filter((f) => f !== victim.file))
    setPhotoOrderDirty(true)
    setVariantIndex((i) => Math.max(0, Math.min(i, editPhotos.length - 2)))
  }
  const photoSeedKey = `${products[currentSlide]?.id ?? ''}:${slots.join(',')}`
  if (seededPhotosFor !== photoSeedKey) {
    setSeededPhotosFor(photoSeedKey)
    setEditPhotos(slots.map((f) => ({ url: mediaProxyUrl(f), filename: f })))
    setPhotoOrderDirty(false)
  }

  // Persist a curated order: slot 0 becomes the cover server-side, the rest
  // get positions 1..N. On failure drop the override so the strip snaps back
  // to the last known-good server order.
  const persistOrder = async (order: string[]) => {
    const productId = products[currentSlide]?.id
    if (!productId) return
    try {
      const res = await fetch(`/api/products/${productId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        // Every slot is product-owned, so the whole order goes to the server;
        // its validation expects exactly this set (order[0] becomes the cover).
        body: JSON.stringify({ photoOrder: order }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null
        toast.error(data?.error ?? 'Gagal menyimpan urutan foto')
        setSlotOrder(null)
        return
      }
      toast.success('Urutan foto tersimpan')
      router.refresh()
    } catch {
      toast.error('Gagal menyimpan urutan foto')
      setSlotOrder(null)
    }
  }

  // Motion Reorder owns the gesture and the gap-opening animation (same feel
  // as the Register Produk strip via STRIP_SPRING); the guard only suppresses
  // the phantom click browsers fire after a drop.
  const { markDragStart, markDragEnd, consumeClick } = useStripSelectGuard()

  // ↑/↓ cycles through the current product's photo slots (wraps around);
  // ←/→ switches PRODUCTS. Both live on WINDOW: shadcn's Carousel only owns
  // ←/→ via onKeyDownCapture on its own subtree, and with a variant strip
  // Radix's initial focus lands on a strip thumb — OUTSIDE that subtree — so
  // the capture handler never fired and ←/→ went dead. Guards: skip events
  // already handled (focus inside Carousel → its handler ran first, avoid
  // double-scroll) and keys typed into editable fields (the Edit drawer's
  // inputs keep their caret/arrow semantics).
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      const target = event.target as HTMLElement | null
      if (target?.closest?.('input, textarea, select, [contenteditable="true"]')) return
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        if (!api) return
        event.preventDefault()
        if (event.key === 'ArrowLeft') api.scrollPrev()
        else api.scrollNext()
        return
      }
      if (!hasVariants) return
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
      event.preventDefault()
      setVariantIndex((prev) =>
        event.key === 'ArrowUp'
          ? (prev - 1 + slots.length) % slots.length
          : (prev + 1) % slots.length,
      )
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [api, hasVariants, slots.length])

  // Same embla alignment as the Register Produk strip (lib/strip-align.ts):
  // slot 1 start-aligns, slides 2..N land dead-center — smooth. Re-runs on
  // product switches and slot-count changes too: variantIndex can still be 0
  // after them, yet the strip must realign to the new queue.
  const stripRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const container = stripRef.current
    if (!container) return // strip renders only when there are variants
    alignStripThumb(container, variantIndex)
  }, [variantIndex, currentSlide, slots.length])

  return (
    <>
        {/* One row: [floating strip | carousel | floating actions]; the strip
            and the action column are absolute, so this row's box is identical
            with or without variants. min-w-0:
            this is a grid item of DialogContent and grid items default to
            min-width:auto — without this the row cannot shrink below the
            embla track's min-content (SUM of every product slide), so with
            2+ photo products the whole composition overflowed the dialog
            and the active card hung far outside it. */}
        <div className={cn('relative flex min-w-0 items-center', chrome?.fillHeight && 'h-full')}>
        {/* Registry action column: the Brand Product page's Edit, floating
            OUTSIDE the photo and top-aligned with the card — mirrored from the
            variant strip that floats LEFT.

            Content-page actions used to live here too (Quick Report, Auto
            Schedule). They moved into the Workspace's right pane (ADR-0028), so
            this column is registry-only now and the centre pane is left for
            looking at the Content. */}
        {registryEdit && (
          // Wrapper carrying actionsRef for BOTH branches (the panel and the
          // button column). The Radix shell reads it to ignore outside-clicks
          // here — the whole column intentionally sits outside DialogContent.
          // The wrapper's box IS the guard zone: it spans the column's width
          // and the card's full height, so clicks in the gaps around the
          // buttons are protected too. pointer-events-none keeps it from
          // swallowing clicks meant for the card underneath.
          <div
            ref={actionsRef}
            // 416px, matching the Register Produk / Register Content dialogs
            // (2026-10-07) — the panel and the dialog are the same surface at
            // two moments, so a reader who registers and then edits must not
            // land on a narrower column. The `calc` still clamps it on short
            // windows, where the carousel's own width shrinks first.
            className={`absolute top-0 left-full z-20 ml-[4.25rem] hidden h-full lg:block w-[min(416px,calc(50vw-50dvh*9/16-4.25rem))] pointer-events-none ${isDarkTheme ? 'text-white' : 'text-black'}`}
          >
          {editOpen && registryProduct ? (
          <div
            // Inner box is now plain: the width clamp lives on the wrapper
            // above so the guard zone covers the whole column.
            className={`pointer-events-auto h-full w-full ${isDarkTheme ? 'text-white' : 'text-black'}`}
          >
            <ProductEditPanel
              product={registryProduct}
              brandOptions={brandOptions}
              picMembers={picMembers}
              photos={editPhotos}
              onPhotosChange={(next) => {
                setEditPhotos(next)
                setPhotoOrderDirty(true)
              }}
              photoOrderDirty={photoOrderDirty}
              originalPhotos={slots}
              onResetPhotos={resetEditPhotos}
              onSavingChange={setMediaSaving}
              pendingFiles={pendingFiles}
              onPendingFilesChange={setPendingFiles}
              onSaved={() => {
                setPhotoOrderDirty(false)
                setEditOpen(false)
              }}
              onClose={() => {
                if (mediaSaving) return
                resetEditPhotos()
                setEditOpen(false)
              }}
            />
          </div>
        ) : (
          <div
            // gap-5 (20px) + larger buttons: the two targets sit far enough
            // apart that a mis-aimed cursor lands on empty space instead of
            // the neighbouring control — and the tooltip can't cover the
            // button you are reaching for.
            className={`pointer-events-auto flex flex-col items-start gap-5 ${isDarkTheme ? 'text-white' : 'text-black'}`}
          >
            {/* Registry surfaces lead with Edit, in the SAME slot Quick Report
                occupies on /content — a column floating right of the photo, not
                a control pasted onto it. It opens the panel here, beside the
                photo: the old drawer covered the very image being edited. */}
            {registryEdit && (
              <Button
                variant="ghost"
                className="h-auto rounded-full border px-6 py-3 text-base font-medium shadow-lg backdrop-blur-md backdrop-saturate-150 hover:bg-white/55 hover:text-black! dark:hover:bg-black/35 dark:hover:text-white!"
                aria-pressed={editOpen}
                onClick={() => setEditOpen(true)}
              >
                Edit
              </Button>
            )}
          </div>
          )}
          </div>
        )}

        {/* Edit strip: shows the editor's queue, so photos picked in this
            session (still local blobs) appear beside the photo too. Reordering
            is staged and committed on Simpan, since a new photo has no server
            position until it has been uploaded.

            Three rules here, each learned the hard way:

            1. It must render OUTSIDE <CarouselContent>. Inside, embla's
               `overflow-hidden` viewport clipped it and its transformed track
               became the containing block, so `right-full` resolved against the
               wrong box — the strip measured fine but was invisible, and clicks
               fell through to the dialog overlay behind it.

            2. ProductPhotoStrip positions ITSELF (lg:absolute lg:top-0
               lg:right-full on its own root), so it must be a DIRECT child of
               the anchor. Wrapping it in another POSITIONED box made the strip
               escape that inner box and resolve against the anchor's parent,
               which hung it ~390px below the card. The inner wrapper below is
               deliberately unpositioned.

            3. Distance from the card. The strip carries `lg:mr-5` (20px), which
               assumes + New Product's `px-12` gutter. The idle variant strip
               sits at `mr-8` (32px), so the anchor adds the measured 12px
               difference instead of editing the shared component — that margin
               also positions + New Product's strip. */}
        {registryEdit && editOpen && (
          // ZERO-WIDTH anchor — see rule 2 above. ProductPhotoStrip positions
          // ITSELF (lg:absolute lg:top-0 lg:right-full lg:mr-5), so whatever
          // boxes it makes its containing block must leave no footprint: a
          // w-36 wrapper became that containing block, so `right-full` resolved
          // against the wrapper's own 144px-wide LEFT edge and `top-0` against
          // its vertically-centered zero-height box — the strip landed 144px
          // further left and ~390px lower than the idle strip. top-0 (not the
          // idle strip's centered top-1/2) because the strip's own top edge is
          // what we can anchor; its max-h cap equals the card's height, so both
          // positions coincide whenever the queue fills the column.
          // Margin is mode-dependent, matching the idle strip's column in each
          // (2026-10-06). Dialog: mr-[3rem] (48px) + the strip's own lg:mr-5
          // (20px) = 68px — the idle strip's mr-[4.25rem] — which also clears
          // the -left-12 arrow sitting in the gutter. At the previous 32px the
          // strip's right edge ran 16px under that arrow. Workspace: mr-3 + 20
          // = 32px, matching that pane's `pl-44` reservation (arrows are hidden
          // there). The two must keep summing to the same number PER MODE: they
          // are the same visual column, just with a different strip inside it.
          <div className={`pointer-events-none absolute top-0 right-full z-10 hidden w-0 lg:block ${chrome?.fillHeight ? 'mr-3' : 'mr-[3rem]'}`}>
            <div className="pointer-events-auto overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <ProductPhotoStrip
                items={editPhotos}
                selectedIndex={Math.min(variantIndex, Math.max(0, editPhotos.length - 1))}
                onSelect={(i) => setVariantIndex(i)}
                onReorder={(next) => {
                  if (mediaSaving) return
                  setEditPhotos(next)
                  setPhotoOrderDirty(true)
                }}
              />
            </div>
          </div>
        )}

        {/* Variant slots: a single column of thumbnails FLOATING left of the
            9:16 card — absolutely positioned so its presence never moves the
            card from the dialog's exact center. Height capped at the card's;
            overflow-y-auto + hidden scrollbar when slots exceed it.
            Click a slot to swap the card's photo without leaving this product
            (←/→ still switch products). gap-3 = the agreed 12px rhythm.

            The cap has two sources, and which one applies is decided by the
            host. In a DIALOG the card is sized from the viewport, so the cap is
            the same viewport formula. In the Workspace (`chrome.fillHeight`)
            the card is sized from its PANE, so the cap has to be the pane's
            content box — `--workspace-pane-content`, set by the pane. */}
        {hasVariants && !editOpen && (
          // Motion Reorder.Group IS the strip column: every slot is
          // product-owned and draggable; touch-none keeps a finger drag from
          // turning into container scroll. Live swaps call onReorder mid-gesture
          // — we commit them straight into the optimistic override so the card
          // and neighbors track the cursor in real time.
          <Reorder.Group
            as="div"
            ref={stripRef}
            axis="y"
            values={slots}
            onReorder={(next) => {
              didMoveRef.current = true
              orderRef.current = next
              setSlotOrder(next)
            }}
            className={`absolute top-1/2 right-full flex w-36 -translate-y-1/2 flex-col gap-3 overflow-y-auto [scrollbar-width:none] ${chrome?.fillHeight ? 'mr-8' : 'mr-[4.25rem]'} ${chrome?.fillHeight ? '[--strip-cap:var(--workspace-pane-content)]' : '[--strip-cap:min(calc(100dvh-120px),853px)]'} [&::-webkit-scrollbar]:hidden ${
              // The cap is a HEIGHT, not a max-height.
              //
              // `max-h` looked right and did nothing: the strip is absolutely
              // positioned with `top-1/2 -translate-y-1/2`, so its height came
              // from its content, and the bottom-only padding trick below then
              // inflated it past the pane — measured 8px poking above AND below
              // the padding, then 48px short once that was half-fixed. A real
              // height makes the cap the thing that decides, and the strip
              // scrolls inside it.
              slots.length > 2
                ? 'h-[var(--strip-cap)] pb-[calc(var(--strip-cap)/2-8rem)]'
                : 'h-[var(--strip-cap)]'
            }`}
          >
            {slots.map((filename, index) => (
              // The Item owns POSITION + gesture: Reorder animates neighbors
              // aside and carries the grabbed thumb under the cursor;
              // whileDrag plays the grab "lift". Appearance stays in plain CSS
              // on the inner button below — transforms never fight.
              <Reorder.Item
                key={filename}
                value={filename}
                as="div"
                transition={STRIP_SPRING}
                whileDrag={{ scale: 1.07 }}
                onDragStart={() => {
                  didMoveRef.current = false
                  orderRef.current ??= slots
                  markDragStart()
                  setDraggingFilename(filename)
                }}
                onDragEnd={() => {
                  markDragEnd()
                  setDraggingFilename(null)
                  // Persist only when this gesture actually reordered
                  // something — a stationary grab must not fire PATCH.
                  if (!didMoveRef.current) return
                  const final = orderRef.current
                  orderRef.current = null
                  if (final) void persistOrder(final)
                }}
                data-strip-slot
                data-strip-index={index}
                onClick={(e) => {
                  consumeClick(e)
                  setVariantIndex(index)
                }}
                className={`shrink-0 touch-none cursor-grab active:cursor-grabbing ${
                  draggingFilename === filename ? 'z-20' : ''
                }`}
              >
                <button
                  type="button"
                  aria-label={`Foto varian ${index + 1} dari ${slots.length}`}
                  aria-current={index === variantIndex}
                  onClick={() => setVariantIndex(index)}
                  // `block`, not the UA's `inline-block`: an inline-level box
                  // sits ON the text baseline, so every slot carried ~6.5px of
                  // descender below the card. The gap-3 rhythm (12px) was
                  // intact, but the eye saw 18.5px between cards — visibly
                  // looser than the edit strip, whose <img> is already block.
                  // cursor-grab lives HERE, not just on the wrapper: the UA
                  // stylesheet gives <button> `cursor: default`, which beats
                  // the inherited grab — the strip then reads as non-draggable.
                  // No theme-contrast border (same decision as the Register
                  // Produk strip): selection reads through dim/blur + comet.
                  className={`relative block aspect-[9/16] w-full overflow-hidden bg-black dark:bg-muted rounded-xl shadow-md transition-[box-shadow,opacity,filter] cursor-grab ${
                    draggingFilename === filename ? 'cursor-grabbing shadow-2xl ring-2 ring-primary' : ''
                  } ${
                    index === variantIndex
                      ? ''
                      : // Unselected neighbors sit back: dimmed AND slightly blurred,
                        // same recipe as the Register Produk strip. The carried thumb
                        // escapes the blur — a blurred drag looks broken.
                        `opacity-60 ${draggingFilename === filename ? '' : 'blur-[1px]'} hover:opacity-100 hover:blur-none`
                  }`}
                >
                  {mediaKindFor(filename) === 'video' ? (
                    <video
                      src={mediaProxyUrl(filename)}
                      muted
                      playsInline
                      preload="metadata"
                      aria-hidden
                      className="pointer-events-none h-full w-full object-contain"
                    />
                  ) : (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img src={mediaProxyUrl(filename)} alt="" loading="lazy" decoding="async" className="pointer-events-none h-full w-full object-contain" />
                  )}
                  {index === variantIndex && (
                    // Selected-slot beacon, same recipe as the Register Produk
                    // strip: one comet per strip, glow scaled to thumb size.
                    <BorderTrail
                      size={64}
                      transition={{ duration: 3 }}
                      style={{
                        boxShadow: isDarkTheme
                          ? '0 0 8px 1px rgb(255 255 255 / 30%)'
                          : '0 0 8px 1px rgb(0 0 0 / 20%)',
                      }}
                    />
                  )}
                  {/* Slot 0 is the cover (products.photoFilename) — same pill
                      semantics as the Register Produk strip. */}
                  {index === 0 && (
                    <span className="absolute left-2 top-2 rounded bg-background/80 px-1.5 text-xs font-medium">
                      Cover
                    </span>
                  )}
                </button>
              </Reorder.Item>
            ))}
          </Reorder.Group>
        )}
        {/* The dialog's width is DEFINITE in every mode (card formula above),
            so the carousel can simply fill it: w-full inside the px-12
            gutters renders slides exactly at the card's 9:16 width.
            min-w-0 lets it shrink instead of letting the embla track's
            min-content force the region wider than the dialog. */}
        <Carousel
          setApi={setApi}
          // startIndex makes embla land on the clicked photo natively;
          // seeding currentSlide alone never scrolls the track (snap 0 wins).
          // `watchDrag: false` while the Quick Report form is open: a stray
          // drag/click on the card otherwise fired embla's 'select', which
          // moved the slide out from under the form. Keyboard nav (←/→) is
          // unaffected — it goes through the window listener above.
          opts={{
            align: 'center',
            loop: false,
            startIndex: initialIndex,
            watchDrag: true,
          }}
          className={cn('w-full min-w-0', chrome?.fillHeight && 'h-full')}
        >
          <CarouselContent wrapperClassName={chrome?.fillHeight ? 'h-full' : undefined} className={chrome?.fillHeight ? 'h-full' : undefined}>
            {products.map((product) => (
              <CarouselItem key={product.id} className="basis-full">
                {/* Card container */}
                {/* 9:16 card, sized by viewport height so it never overflows the screen.
                    Letterbox backdrop flips per theme: black gap on light, white on dark
                    (the contained img leaves these bands transparent). */}
                <div
                  className={cn(
                    'relative mx-auto aspect-[9/16] max-w-full overflow-hidden rounded-[38px] bg-black group dark:bg-white',
                    // The Workspace centre pane is sized by its layout, not by
                    // the window: `100dvh` there would overflow the panel it was
                    // placed in. `h-full` lets the aspect ratio set the width.
                    chrome?.fillHeight ? 'h-full' : 'h-[min(calc(100dvh-120px),853px)]',
                  )}
                >
                  {/*
                    Photo contained WHOLE inside the 9:16 frame — never
                    cropped or zoomed. Photos whose ratio differs from 9:16
                    leave transparent letterbox bands inside the frame.
                  */}
                  {/* A slide may be a video (carousel accepts any media mix) —
                      play it in place instead of treating it as an image. */}
                  {previewIsVideo ? (
                    <video
                      key={previewUrl}
                      src={previewUrl}
                      controls
                      playsInline
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={previewUrl}
                      alt={product.productName}
                      className="h-full w-full object-contain"
                    />
                  )}

                  {/* Bottom gradient only — keeps the letterbox area clear */}
                  <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-black/70 to-transparent" />

                  {/* How long ago this Content was created, top-right of the
                      card (2026-09-26). It sat bottom-left beside the jenis,
                      sharing that line with the name and the Edit button, and
                      read as a caption OF the Content rather than a fact ABOUT
                      the card. Both host pages seed `uploadedAt` from their own
                      creation timestamp, so one field covers the registry
                      (createdAt) and Content (uploadedAt).

                      Sized like the jenis line below it (`text-base`, 16px):
                      the badge's own `text-[10px` suits the 3-letter chips it
                      is shared with in the list grid, and at that size it read
                      as an afterthought in a full-size card. `leading-4` and the
                      tight padding are dropped for the same reason — the compact
                      metrics suit a 14px chip, not a label beside a 24px title.

                      z-30 so the full-width caption row below (z-20) cannot
                      swallow it, the same reason "+ Tambah" needs it. The 24px
                      inset keeps the freshness pill at top-left in both the
                      gallery and the expanded preview, away from edit actions. */}
                  <div className="absolute top-6 left-6 z-30">
                    <FreshnessBadge
                      label={freshnessLabel(product.uploadedAt, now)}
                      className="border border-white/20 bg-black/35 px-2.5 py-0.5 text-base font-medium leading-6 text-white shadow-md backdrop-blur-sm"
                    />
                  </div>

                  {/* "+ Tambah" — bottom-right of the preview pane, the same
                      24px inset and glass material + New Product uses. Anchored
                      to the pane, not to the caption row below, so it stays put
                      when the product name wraps to two lines. */}
                  {registryEdit && editOpen && (
                    <>
                      <input
                        ref={photoInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        multiple
                        className="hidden"
                        aria-label="Pilih foto produk"
                        onChange={(e) => {
                          addPendingFiles(e.target.files)
                          // Reset so picking the same file twice still fires.
                          e.target.value = ''
                        }}
                      />
                      <Button
                        variant="ghost"
                        // z-30, not z-20: the caption row below is a full-width
                        // overlay (absolute inset-x-0 bottom-0 … z-20) whose box
                        // reaches up past this button. Equal z-index means the
                        // LATER sibling wins — the row is rendered after this
                        // button, so at z-20 it swallowed every click on it.
                        className={`absolute right-6 bottom-6 z-30 h-auto rounded-full border shadow-lg backdrop-blur-md backdrop-saturate-150 px-4 py-2 text-sm font-medium transition-colors ${
                          isDarkTheme
                            ? 'border-black/10 bg-black/25 text-white hover:bg-black/35'
                            : 'border-white/60 bg-white/45 text-black hover:bg-white/55'
                        }`}
                        disabled={mediaSaving}
                        onClick={() => photoInputRef.current?.click()}
                      >
                        + Tambah{editPhotos.length > 0 ? ` (${editPhotos.length})` : ''}
                      </Button>
                    </>
                  )}

                  {/* Keep at least one photo as the product cover. */}
                  {registryEdit && editOpen && editPhotos.length > 1 && previewPhoto && (
                    <Button
                      variant="ghost"
                      size="icon-lg"
                      aria-label="Hapus foto ini"
                      className={`absolute top-6 right-6 z-30 rounded-full border shadow-lg backdrop-blur-md backdrop-saturate-150 transition-colors ${
                        isDarkTheme
                          ? 'border-black/10 bg-black/25 text-red-300 hover:bg-black/35 hover:text-red-200'
                          : 'border-white/60 bg-white/45 text-red-600 hover:bg-white/55 hover:text-red-700'
                      }`}
                      disabled={mediaSaving}
                      onClick={() => setRemovePhotoOpen(true)}
                    >
                      <Trash2 />
                    </Button>
                  )}

                  <AlertDialog open={removePhotoOpen} onOpenChange={setRemovePhotoOpen}>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Hapus foto ini?</AlertDialogTitle>
                        <AlertDialogDescription>
                          Foto dihapus dari antrean edit. Setelah Simpan, foto tersimpan juga dihapus permanen dari storage.
                          Pilih Batal pada panel edit untuk mengembalikan foto sebelum disimpan.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Batal</AlertDialogCancel>
                        <AlertDialogAction variant="destructive" onClick={discardPhoto}>Hapus foto</AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>

                  {/* No close button on the card.
                      The card is looked AT, not dismissed from: the Workspace
                      has its own "Kembali ke galeri" in the header, and the
                      preview morph closes on Escape or an outside click. A
                      control floating over the photo competed with the picture
                      and, in the Workspace, its only effect was to close a
                      dialog the operator had just asked for. */}

                  {/* Bottom group (see overlay spec above): 'code' matches the
                      thumbnail's CardOverlay — ID Content over jenis, '—' when a
                      row has no code; 'product' (registry) shows name + brand.
                      Same classes either way. Edit stays right, baseline-aligned
                      with brand so every bottom edge sits at the same 24px inset.
                      Same iOS glass pair as X, with Edit's agreed stadium
                      metrics (py-2/px-4, 14px). */}
                  <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 p-6 z-20">
                    <div>
                      <h3
                        className={cn(
                          'text-2xl font-bold text-white drop-shadow-lg line-clamp-2 leading-snug',
                          overlay !== 'product' && 'whitespace-nowrap',
                        )}
                      >
                        {overlay === 'product'
                          ? product.productName
                          : (product.contentCode ?? '—')}
                      </h3>
                      {/* Sub-label (brand on the registry, jenis on Content).
                          The age badge used to sit right beside it, down in the
                          bottom-left cluster with the name and the Edit button —
                          where it competed with them for the same line and read
                          as a caption of the Content rather than a property of
                          the card (moved 2026-09-26). */}
                      <div className="mt-1 flex items-baseline gap-2">
                        <span className="block text-base text-white drop-shadow-md">
                          {overlay === 'product'
                            ? product.brand
                            : (JENIS_LABELS[product.jenis] ?? product.jenis)}
                        </span>
                      </div>
                    </div>
                    {/* How the Content was PRODUCED, bottom-right (2026-09-26).
                        It is an attribute of the asset, not of its publication,
                        so it sits apart from the name/jenis pair on the left and
                        shares the line with the card's own controls — where the
                        editor can find it next to the thing it edits.

                        A pill rather than plain text, matching `CreationBadge`
                        in the list grid: on a photo, a bare label is unreadable.
                        `font-medium text-base` so it is not smaller than the
                        jenis above it. Registry products have no creation
                        method at all (it belongs to Content), so nothing is
                        rendered there rather than showing an empty pill. */}
                    {overlay !== 'product' && (
                      <span
                        className={cn(
                          'shrink-0 whitespace-nowrap rounded-full font-medium text-base shadow-md',
                          product.creationMethod
                            ? 'bg-white/90 text-black'
                            : 'bg-white/15 text-white/70',
                        )}
                      >
                        <span className="block px-2.5 py-0.5 leading-6">
                          {product.creationMethod
                            ? CREATION_METHOD_LABELS[product.creationMethod]
                            : 'Belum diisi'}
                        </span>
                      </span>
                    )}
                    {/* The Content page's own preview still edits through this
                        drawer — it is the only edit path the List tab has. In
                        the Workspace (`chrome`) the Edit TAB replaces it, and a
                        button that only moves focus between tabs is noise. The
                        registry path puts its own Edit at the top-right. */}
                    {!registryEdit && !chrome && (
                      <Button
                        variant="ghost"
                        className={`h-auto rounded-full border shadow-lg backdrop-blur-md backdrop-saturate-150 px-4 py-2 text-sm font-medium shrink-0 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 max-sm:opacity-100 ${
                          isDarkTheme
                            ? 'border-black/10 bg-black/25 text-white hover:bg-black/35 hover:text-white!'
                            : 'border-white/60 bg-white/45 text-black hover:bg-white/55 hover:text-black!'
                        }`}
                        onClick={() => setDrawerOpen(true)}
                      >
                        Edit
                      </Button>
                    )}
                  </div>
                </div>
              </CarouselItem>
            ))}
          </CarouselContent>

          {/* Native shadcn arrows, outside the card in the dialog's px-12
              gutters — identical in both modes now that the strip floats and
              the card never moves. The strip's dialog offset is 68px (mr-[3rem]
              + the strip's own lg:mr-5), which clears the 48px gutter these sit
              in; the Workspace uses 32px because its arrows are hidden.

              Hidden in the Workspace (ADR-0028): with the carousel locked to
              one Content they would still page embla to a neighbour that is not
              in the array, and the pane has its own way to switch Content. */}
          {!chrome?.hideNavigation && (
            <>
              <CarouselPrevious
                variant="default"
                size="icon"
                className="absolute inset-y-0 z-10 hidden sm:flex -left-12 rounded-full shadow-lg bg-white/95 text-black hover:bg-white"
              />
              <CarouselNext
                variant="default"
                size="icon"
                className="absolute inset-y-0 z-10 hidden sm:flex -right-12 rounded-full shadow-lg bg-white/95 text-black hover:bg-white"
              />
            </>
          )}
        </Carousel>
        </div>

        {/* Pagination indicator (outside the photo). pt-3 sets the card→pill
            gap at exactly 12px — leading-none + inline-block keep the line box
            from adding phantom height. Same iOS glass pair as the buttons,
            theme-driven: light → milky, dark → charcoal.

            In the Workspace the pill counts the CURRENT Content's slides, not
            the number of Contents: the carousel is locked to one Content there,
            so "1 dari 1" would be the only thing it could ever say. */}
        {!chrome?.hideNavigation && (
          <div className="pt-3 pb-2 text-center leading-none">
            <span
              className={`inline-block px-3 py-1.5 text-xs font-semibold rounded-full border shadow-lg backdrop-blur-md backdrop-saturate-150 transition-colors ${
                isDarkTheme
                  ? 'border-black/10 bg-black/25 text-white'
                  : 'border-white/60 bg-white/45 text-black'
              }`}
            >
              {currentSlide + 1} dari {products.length}
            </span>
          </div>
        )}

        {/* Detail drawer for the photo on the current slide (overridable) */}
        {products[currentSlide] &&
          (renderDrawer ? (
            renderDrawer(products[currentSlide], drawerOpen, () => setDrawerOpen(false))
          ) : (
            <ProductDetailDrawer
              product={products[currentSlide]}
              open={drawerOpen}
              onClose={() => setDrawerOpen(false)}
              onDeleted={(deleted) => {
                // The deleted photo's slide is gone once the parent refreshes —
                // close the whole modal rather than showing a stale slide.
                setDrawerOpen(false)
                onClose()
                onPhotoDeleted?.(deleted)
              }}
            />
          ))}
    </>
  )
}

/**
 * Radix/shadcn shell around CarouselBody — used by ROW-triggered surfaces
 * (content-table-view, products-list): the trigger is a table row, so a
 * shared-layout morph from it would look odd. Photo-card surfaces use
 * product-carousel-morph.tsx instead.
 */
export function ProductCarouselModal({
  products,
  initialIndex,
  onClose,
  onPhotoDeleted,
  overlay,
  renderDrawer,
  registryEdit,
}: ProductCarouselModalProps) {
  // The action column (Quick Report / Auto Schedule / the report panel) floats
  // OUTSIDE DialogContent — it is positioned past the card to keep the photo
  // unobstructed. Radix treats any click on the overlay as "outside", so a
  // click anywhere near those buttons closed the whole modal: the "quits by
  // itself" symptom.
  //
  // The guard is GEOMETRIC, not containment-based: the gaps *between* and
  // *beside* the buttons are transparent overlay, so the click target is the
  // overlay itself — no element inside the column ever sees it, and
  // `contains(target)` can never match. Comparing the pointer position
  // against the column's box (with a small tolerance) also covers the
  // portalled Select dropdowns, which render at document level.
  const actionsRef = useRef<HTMLDivElement | null>(null)
  // Radix hands back `PointerEvent | FocusEvent`; only the former carries
  // coordinates (a focus change has no position, and must still be allowed to
  // behave normally).
  const isPointerInActions = (event: PointerEvent | FocusEvent): boolean => {
    if (!('clientX' in event)) return false
    return isInsideActions(event)
  }
  const isInsideActions = (event: { clientX: number; clientY: number }): boolean => {
    const box = actionsRef.current?.getBoundingClientRect()
    if (!box || box.width === 0) return false
    const tolerance = 12
    return (
      event.clientX >= box.left - tolerance &&
      event.clientX <= box.right + tolerance &&
      event.clientY >= box.top - tolerance &&
      event.clientY <= box.bottom + tolerance
    )
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      {/* Width mirrors the 9:16 card (CAROUSEL_DRAWER_WIDTH); on sm+ it grows
          by 2×48px gutters (sm:px-12) so the native -left/right-12 arrows sit
          OUTSIDE the card but still INSIDE the dialog box — anything landing
          on the overlay counts as outside-click and closes the modal. The
          built-in overlay dim + blur are neutralized so the letterbox area
          stays truly transparent. */}
      <DialogContent
        // See actionsRef above: without these, a click beside the floating
        // action column (or inside a Select dropdown rendered from it) counts
        // as an outside click and closes the whole preview.
        onPointerDownOutside={(event) => {
          if (isPointerInActions(event.detail.originalEvent)) event.preventDefault()
          // The Edit drawer's Radix Select disables pointer events on `body`
          // and on the drawer content, so the second click of a double-click
          // falls through to the carousel's OWN overlay and closes the whole
          // preview. Same guard as the drawer's — see lib/dismiss-guard.
          keepOpenDuringRadixDropdown(event)
        }}
        onInteractOutside={(event) => {
          if (isPointerInActions(event.detail.originalEvent)) event.preventDefault()
          keepOpenDuringRadixDropdown(event)
        }}
        onFocusOutside={keepOpenDuringRadixDropdown}
        className={`${CAROUSEL_DRAWER_WIDTH} sm:w-[min(calc((100dvh-120px)*9/16+6rem),calc(100%-2rem))] sm:px-12 max-w-none sm:max-w-none gap-0 max-h-none overflow-visible rounded-none border-0 bg-transparent p-0 ring-0 shadow-none dark:bg-transparent [&>button]:hidden [&>[data-slot=dialog-overlay]]:bg-transparent [&>[data-slot=dialog-overlay]]:backdrop-blur-none`}
      >
        {/* sr-only title labels the dialog for a11y. It pins to the OPENING
            slide (initialIndex) — once the user scrolls products the visible
            card changes, but the announcement already happened at open. The
            live currentSlide lives inside CarouselBody. */}
        <DialogTitle className="sr-only">
          Foto produk: {products[initialIndex]?.productName ?? ''}
        </DialogTitle>
        <CarouselBody
          products={products}
          initialIndex={initialIndex}
          onClose={onClose}
          onPhotoDeleted={onPhotoDeleted}
          overlay={overlay}
          renderDrawer={renderDrawer}
          // Forwarded: every other prop here is, and omitting this one made the
          // body fall back to its default (true) — so Brand Product's List view
          // showed Quick Report even though its caller passed false.
          registryEdit={registryEdit}
          actionsRef={actionsRef}
        />
      </DialogContent>
    </Dialog>
  )
}
