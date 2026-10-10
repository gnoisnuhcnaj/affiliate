'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Autocomplete } from '@/components/autocomplete-combobox'
import { type PicMemberOption } from '@/components/gallery-upload-sheet'
import { affiliateLinkLabel } from '@/lib/affiliate-labels'
import { canEditAffiliateLinks } from '@/lib/pages'
import { useCurrentUser } from '@/hooks/use-current-user'
import { useTouchedField } from '@/hooks/use-touched-field'
import { platformLinkError } from '@/lib/products'
import { GlowEffect } from '@/components/core/glow-effect'
import { ProductPhotoPicker } from '@/components/product-photo-picker'
import { ProductPhotoStrip } from '@/components/product-photo-strip'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { samePlatform, toAccountOptions, type PickerAccountOption } from '@/lib/account-options'
import { ACCOUNTS_API } from '@/lib/api-paths'
import { AFFILIATE_PLATFORMS } from '@/db/schema'

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp']

export function NewProductDialog({ picMembers, brandOptions }: { picMembers: PicMemberOption[]; brandOptions: string[] }) {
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
  // PIC = a team member (not free text); pre-filled from the logged-in
  // identity, still editable. Same pattern as NewContentSheet.
  const [picMemberId, setPicMemberId] = useState<string | null>(null)
  const [identityMemberId, setIdentityMemberId] = useState<string | null>(null)
  const [affiliateOptions, setAffiliateOptions] = useState<PickerAccountOption[]>([])
  const [affiliateShopeeLink, setAffiliateShopeeLink] = useState('')
  const [affiliateShopeeAccountId, setAffiliateShopeeAccountId] = useState<string | null>(null)
  const [affiliateTiktokLink, setAffiliateTiktokLink] = useState('')
  const [affiliateTiktokAccountId, setAffiliateTiktokAccountId] = useState<string | null>(null)
  // Affiliate fields are hidden (not disabled) when the member may not fill
  // them — same predicate as the server gate, so the form never offers a
  // submit the server would refuse. `user === null` (dev fail-open / not yet
  // fetched) keeps them visible so local flows stay unblocked.
  const { user: currentUser } = useCurrentUser()
  const showAffiliateFields = currentUser === null || canEditAffiliateLinks(currentUser)

  // Default PIC = the logged-in identity (attribution only — editable).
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

  // Load registry Akun (shopee/tiktok owners, ADR-0009) while the dialog is open.
  useEffect(() => {
    if (!open) return
    let cancelled = false
    fetch(ACCOUNTS_API)
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return
        setAffiliateOptions(toAccountOptions(data.accounts ?? [], AFFILIATE_PLATFORMS))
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
  // Content check mirroring the server rule: the link must look like it belongs
  // to its platform. Caught here so the message appears next to the field
  // instead of as a rejected submit.
  const shopeeLinkError = platformLinkError('shopee', shopeeLink)
  const tiktokLinkError = platformLinkError('tiktok', tiktokLink)
  const shopeeLinkValid = shopeeLinkError === null
  const tiktokLinkValid = tiktokLinkError === null
  const shopeeAffiliateLinkError = platformLinkError('shopee', affiliateShopeeLink)
  const tiktokAffiliateLinkError = platformLinkError('tiktok', affiliateTiktokLink)
  const picFilled = picMemberId !== null
  const requiredFilled =
    photoFilled && brandFilled && nameFilled && shopeeFilled && picFilled && shopeeLinkValid && tiktokLinkValid
  // Optional affiliate entries are pairwise: a link always needs its owner account.
  const shopeeAffiliateValid = Boolean(affiliateShopeeLink.trim()) === Boolean(affiliateShopeeAccountId)
  const tiktokAffiliateValid = Boolean(affiliateTiktokLink.trim()) === Boolean(affiliateTiktokAccountId)

  // Blur reveals the problem, submit still forces it (2026-09-24) — the button
  // is never disabled for an empty form, only the timing of the message moves.
  // The brand and PIC picks have no typing phase and no pair to keep half-
  // filled, so their deliberate pick is the completion: `markTouched` there,
  // blur everywhere else. The two owner-account Selects are the exception —
  // they are half of a PAIR, and the note on `badShopeePair` says why that
  // changes their rule.
  // The photo queue is the other exception: it has neither an input nor a
  // natural focusable to leave — it is a file picker + drag strip — so there
  // is no blur to hook and its message stays submit-only.
  const photoField = useTouchedField(() => {})
  const brandField = useTouchedField(() => {})
  const nameField = useTouchedField(setName)
  const shopeeField = useTouchedField(setShopeeLink)
  const tiktokField = useTouchedField(setTiktokLink)
  const affiliateShopeeField = useTouchedField(setAffiliateShopeeLink)
  const affiliateTiktokField = useTouchedField(setAffiliateTiktokLink)
  const picField = useTouchedField(() => {})

  const missingPhoto = photoField.show(!photoFilled, attempted)
  const missingBrand = brandField.show(!brandFilled, attempted)
  const missingName = nameField.show(!nameFilled, attempted)
  const missingShopee = shopeeField.show(!shopeeFilled, attempted)
  const badShopeeLink = shopeeField.show(shopeeLinkError, attempted)
  const badTiktokLink = tiktokField.show(tiktokLinkError, attempted)
  const badShopeeAffiliateLink = affiliateShopeeField.show(shopeeAffiliateLinkError, attempted)
  const badTiktokAffiliateLink = affiliateTiktokField.show(tiktokAffiliateLinkError, attempted)
  const missingPic = picField.show(!picFilled, attempted)

  /**
   * Whether each pair's "harus diisi berpasangan" message may speak yet.
   *
   * A half-filled pair is not a mistake the operator has made — it is a row
   * they are in the middle of. Typing an affiliate link and moving on to the
   * account Select must NOT report the missing account, because that Select is
   * exactly where they are about to go. Same the other way round: picking the
   * account first is progress, not a fault, so the link input being empty is
   * not reported either.
   *
   * So the pair's message becomes submit-only: `attempted` forces it, and
   * nothing else does. Both halves of a pair sit adjacent, so the one signal
   * that matters is whether the row was DECLARED finished (2026-09-25).
   *
   * This mirrors `affiliate-link-section.tsx`, which fixes the same pair for
   * one product; the two must not drift.
   */
  const badShopeePair = attempted && !shopeeAffiliateValid
  const badTiktokPair = attempted && !tiktokAffiliateValid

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
    // Re-default PIC to the identity (or clear it when none is known).
    setPicMemberId(identityMemberId)
    setAffiliateShopeeLink('')
    setAffiliateShopeeAccountId(null)
    setAffiliateTiktokLink('')
    setAffiliateTiktokAccountId(null)
    setAttempted(false)
    photoField.reset()
    brandField.reset()
    nameField.reset()
    shopeeField.reset()
    tiktokField.reset()
    affiliateShopeeField.reset()
    affiliateTiktokField.reset()
    picField.reset()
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
    if (photos.length === 0 || !brand || !picMemberId) return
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
      form.append('picMemberId', picMemberId)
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
            button bubble up.

            mode="static" is deliberate — DO NOT "restore" the rainbow. This
            used to be the colorShift mode with duration={3}, which repainted
            blurred conic-gradient forever (repeat: Infinity, no user control)
            behind a work tool's primary action. `background` is a shorthand
            that Motion re-rasterises whole on every step, and blur-sm (8px)
            re-rasterises the result again, so the trigger cost constant paint
            work for as long as the page was open. `static` keeps the same
            multicolor backdrop, just still. The palette itself was never the
            problem — the endless cycling was. */}
        <span className="relative inline-flex">
          <GlowEffect
            colors={['#FF5733', '#33FF57', '#3357FF', '#F1C40F']}
            mode="static"
            blur="soft"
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
              inline row under the picker — see ProductPhotoStrip.

              The lg cap is NOT `max-w-none` (Safari-only bug, fixed
              2026-10-06): with `max-w-none` + `w-auto` + `shrink-0`, WebKit
              sized this wrapper from its content's INTRINSIC width — and the
              freshly picked photo's blob `<img>` inside the picker reports the
              FILE's pixel width (a 2826px photo made the wrapper 2826px). The
              picker (`self-center`) then centered inside that giant box and the
              whole composition shot off to the right, carrying the edit panel
              with it, because both hang off this row. Chromium clips the img
              earlier and never showed it.

              The cap equals the picker card's own lg width
              (`height × 9/16`, capped at 853px × 9/16 = 480px), so healthy
              layout is byte-identical — it only stops `w-auto` from ever
              exceeding the card it wraps. */}
          <div className="relative flex w-full max-w-[340px] shrink-0 flex-col items-center gap-3 self-center lg:h-[min(calc(100dvh-120px),853px)] lg:w-auto lg:max-w-[min(calc((100dvh-120px)*9/16),480px)] lg:self-auto">
          <ProductPhotoPicker
            previewUrl={previewUrl}
            onPickFiles={handlePickFiles}
            invalid={missingPhoto}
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
            swallows every field) to satisfy the wrapper's max-h.

            `sm:w-[26rem]` (416px) — the midpoint, settled 2026-10-07. The old
            `sm:w-md` (448px) read as too wide: the form was the WIDEST thing in
            the dialog (448px against a 370px photo on a 778px-tall window), so
            the element the eye should follow was the smaller of the two.
            `sm:w-sm` (384px) then read as too narrow. 416px sits between them:
            fields land at 360px, which fits every placeholder including the
            longest ("Pilih akun affiliate pemilik link") with room to spare,
            and the form stays a comfortable column rather than a squeezed one.
            On taller windows the photo still leads (up to 480px). */}
        <div className="flex min-w-0 shrink-0 flex-col self-center overflow-hidden rounded-xl bg-popover text-popover-foreground ring-1 ring-foreground/10 shadow-lg sm:w-[26rem] lg:self-stretch">
          <div className="flex items-start justify-between gap-3 border-b p-6 pb-4">
            <div className="min-w-0">
              <DialogTitle className="text-lg">Register Produk</DialogTitle>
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
          <Field data-invalid={brandField.invalid(!brandFilled, attempted)}>
            <FieldLabel>Nama brand</FieldLabel>
            <Autocomplete
              options={brandOptions}
              value={brand}
              // A committed brand is a deliberate pick, so the field counts as
              // left the moment one lands — no blur to wait for.
              onChange={(v) => {
                setBrand(v)
                brandField.markTouched()
              }}
              placeholder="Pilih brand atau ketik yang baru"
              allowCreate
              invalid={brandField.invalid(!brandFilled, attempted)}
            />
            {missingBrand && (
              <FieldError>Pilih brand dari daftar, atau ketik nama baru lalu pilih “Baru: …”.</FieldError>
            )}
          </Field>
          <Field data-invalid={nameField.invalid(!nameFilled, attempted)}>
            <FieldLabel htmlFor="name">Nama produk</FieldLabel>
            <Input
              id="name"
              value={name}
              onChange={(e) => nameField.handlers.onChange(e.target.value)}
              onBlur={nameField.handlers.onBlur}
              placeholder="Yellow Dress"
              aria-invalid={nameField.invalid(!nameFilled, attempted)}
            />
            {missingName && <FieldError>Nama produk wajib diisi.</FieldError>}
          </Field>

          {/* Same three-group layout as the Edit panel (product-edit-panel.tsx):
              identity, then the catalogue links, then the affiliate links. The
              rules make each group readable as a unit instead of six stacked
              fields with no hint which links belong together — and the two
              forms must not drift apart. */}
          <Separator />

          <Field data-invalid={shopeeField.invalid(!shopeeFilled || !shopeeLinkValid, attempted)}>
            <FieldLabel htmlFor="shopee">Link produk Shopee</FieldLabel>
            <Input
              id="shopee"
              value={shopeeLink}
              onChange={(e) => shopeeField.handlers.onChange(e.target.value)}
              onBlur={shopeeField.handlers.onBlur}
              placeholder="shopee.co.id/..."
              aria-invalid={shopeeField.invalid(!shopeeFilled || !shopeeLinkValid, attempted)}
            />
            {missingShopee && <FieldError>Link produk Shopee wajib diisi.</FieldError>}
            {badShopeeLink && <FieldError>{shopeeLinkError}</FieldError>}
          </Field>
          <Field data-invalid={tiktokField.invalid(!tiktokLinkValid, attempted)}>
            <FieldLabel htmlFor="tiktok">Link produk TikTok (opsional)</FieldLabel>
            <Input
              id="tiktok"
              value={tiktokLink}
              onChange={(e) => tiktokField.handlers.onChange(e.target.value)}
              onBlur={tiktokField.handlers.onBlur}
              placeholder="tiktok.com/shop/..."
              aria-invalid={tiktokField.invalid(!tiktokLinkValid, attempted)}
            />
            {badTiktokLink && <FieldError>{tiktokLinkError}</FieldError>}
          </Field>

          <Separator />

          {showAffiliateFields && (
          <>
          {/* Optional affiliate links with their owner account — pairwise: link needs its account */}
          <Field data-invalid={badShopeePair || badShopeeAffiliateLink || undefined}>
            <FieldLabel htmlFor="affiliate-shopee">{affiliateLinkLabel('shopee')} (opsional)</FieldLabel>
            <Input
              id="affiliate-shopee"
              value={affiliateShopeeLink}
              onChange={(e) => affiliateShopeeField.handlers.onChange(e.target.value)}
              onBlur={affiliateShopeeField.handlers.onBlur}
              placeholder="s.shopee.co.id/..."
              // The link's OWN format error, alongside the pair's — the TikTok
              // pair below already did this, and Shopee did not (reported
              // 2026-10-01). The result was lopsided in both directions: a
              // malformed Shopee link reddened only the ACCOUNT Select beside
              // it, never the field being typed into, while the TikTok row lit
              // up both. One rule, both rows.
              aria-invalid={badShopeePair || badShopeeAffiliateLink || undefined}
            />
            {/* The account half of the pair is a pick, and that pick is progress
                TOWARD a valid pair — not a mistake in one. Flagging here greeted
                a correct link with "harus diisi berpasangan" the instant focus
                landed on the control being filled (reported 2026-09-25). The
                pair message now waits for Save. */}
            <Select
              value={affiliateShopeeAccountId ?? undefined}
              onValueChange={setAffiliateShopeeAccountId}
            >
              <SelectTrigger
                className="w-full text-foreground *:text-foreground"
                // `*:text-foreground` cancels the red the value text inherits
                // from the wrapping Field's `data-[invalid=true]:text-destructive`
                // (2026-10-02). The border was already exempt; the glyphs inside
                // the trigger were not, so a correct account name rendered red.
                // NEVER red, for either failure (2026-10-01) — deliberately
                // NO `aria-invalid` attribute at all, rather than one set to
                // `false`, so there is nothing here for a future edit to wire
                // up by reflex.

                // A malformed link is the link Input's own error and stops
                // there. A half-filled pair is the same story: the message and
                // the link Input's border already say it, and reddening the
                // picker too only pointed at the control the operator was
                // about to USE — the one thing the comment on this row warned
                // against on 2026-09-25. The account pick is a way forward,
                // never the thing at fault.
              >
                <SelectValue placeholder="Pilih akun affiliate pemilik link" />
              </SelectTrigger>
              <SelectContent>
                {affiliateOptions
                  .filter((a) => samePlatform(a.platform, 'shopee'))
                  .map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
            {affiliateOptions.filter((a) => samePlatform(a.platform, 'shopee')).length === 0 && (
              <p className="text-xs text-muted-foreground">
                Belum ada Akun Affiliate Shopee — daftarkan dulu di halaman Akun.
              </p>
            )}
            {badShopeePair && <FieldError>Link dan akun affiliate harus diisi berpasangan.</FieldError>}
            {badShopeeAffiliateLink && <FieldError>{shopeeAffiliateLinkError}</FieldError>}
          </Field>
          <Field data-invalid={badTiktokPair || badTiktokAffiliateLink || undefined}>
            <FieldLabel htmlFor="affiliate-tiktok">{affiliateLinkLabel('tiktok')} (opsional)</FieldLabel>
            <Input
              id="affiliate-tiktok"
              value={affiliateTiktokLink}
              onChange={(e) => affiliateTiktokField.handlers.onChange(e.target.value)}
              onBlur={affiliateTiktokField.handlers.onBlur}
              placeholder="vt.tiktok.com/..."
              aria-invalid={badTiktokPair || badTiktokAffiliateLink || undefined}
            />
            {/* Same pairing as Shopee, and the same reason for not flagging the
                pick: it moves the pair toward valid, not away. */}
            <Select
              value={affiliateTiktokAccountId ?? undefined}
              onValueChange={setAffiliateTiktokAccountId}
            >
              <SelectTrigger
                className="w-full text-foreground *:text-foreground"
                // `*:text-foreground` cancels the red the value text inherits
                // from the wrapping Field's `data-[invalid=true]:text-destructive`
                // (2026-10-02). The border was already exempt; the glyphs inside
                // the trigger were not, so a correct account name rendered red.
                // Never red — same rule, and same reason, as the Shopee Select
                // above (2026-10-01). No `aria-invalid` attribute at all.
              >
                <SelectValue placeholder="Pilih akun affiliate pemilik link" />
              </SelectTrigger>
              <SelectContent>
                {affiliateOptions
                  .filter((a) => samePlatform(a.platform, 'tiktok'))
                  .map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
            {affiliateOptions.filter((a) => samePlatform(a.platform, 'tiktok')).length === 0 && (
              <p className="text-xs text-muted-foreground">
                Belum ada Akun Affiliate TikTok — daftarkan dulu di halaman Akun.
              </p>
            )}
            {badTiktokPair && <FieldError>Link dan akun affiliate harus diisi berpasangan.</FieldError>}
            {badTiktokAffiliateLink && <FieldError>{tiktokAffiliateLinkError}</FieldError>}
          </Field>
          </>
          )}
          <Separator />
          <Field data-invalid={picField.invalid(!picFilled, attempted)}>
            <FieldLabel>PIC Register</FieldLabel>
            <Select
              value={picMemberId ?? undefined}
              onValueChange={(v) => {
                setPicMemberId(v)
                picField.markTouched()
              }}
            >
              <SelectTrigger className="w-full" aria-invalid={picField.invalid(!picFilled, attempted)}>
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
            {missingPic && <FieldError>PIC wajib dipilih.</FieldError>}
          </Field>
          </FieldGroup>
          </div>
          <DialogFooter className="border-t p-6 pt-4">
            {/* The pair sits against the row's RIGHT edge (DialogFooter is
                `sm:justify-end`), Batal left and Daftarkan right — the position
                every other dialog in this app uses (`product-edit-panel`,
                `account-form-dialog`, `new-unggahan-dialog`). A lone Daftarkan
                here left the action floating against the far edge with nothing
                to anchor it, which read as a different kind of dialog
                (2026-10-02).

                Always rendered, not shown only once something is typed: the ✕
                in the header also closes, but it discards without asking, and
                this form holds uploaded photo blobs the operator picked. Batal is
                the deliberate way out. */}
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={saving}>
              Batal
            </Button>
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
