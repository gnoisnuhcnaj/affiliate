'use client'

import { useEffect, useMemo, useState } from 'react'
import { useTouchedField } from '@/hooks/use-touched-field'
import { toast } from 'sonner'
import { Check, ChevronsUpDown, Sparkles, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import type { PickerAccountOption } from '@/lib/account-options'
import { UPLOADED_API } from '@/lib/api-paths'
import {
  detectPlatform,
  normalizePostUrl,
  selectableProductIds,
  suggestSocialAccountHandle,
} from '@/lib/uploaded-client'
import { generateUnggahanCaption } from '@/lib/products'
import { JENIS_LABELS } from '@/lib/photos'
import { toDatetimeLocalValue } from '@/lib/wib-time'

/** UI labels for the five publication platforms (SOCIAL_PLATFORMS). */
export const PLATFORM_LABELS: Record<string, string> = {
  threads: 'Threads',
  facebook: 'Facebook',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  shopee: 'Shopee',
}

/** A library item offered by the picker — keyed by id (labels can duplicate). */
export interface ContentOption {
  id: string
  name: string
  type: string
  /** ID Content "NNN-S/C/R" (CONTEXT.md) — the identity users see on /content. */
  contentCode?: string | null
  /** Featured products of the item (ADR-0008); the Product field cascades from it. */
  productIds?: string[]
}

/** A registered product offered by the multi-select picker, grouped by brand. */
export interface ProductOption {
  id: string
  name: string
  brand: string
  /** Live effective links (affiliate active ?? direct) for caption generation. */
  effectiveShopeeLink?: string | null
  effectiveTiktokLink?: string | null
}

/** An active team member offered as PIC (staff and agent both qualify). */
export interface MemberOption {
  id: string
  name: string
  type: string
}

/** Registry-derived picker option — one shared shape for all account pickers. */
export type AccountOption = PickerAccountOption

export interface UploadedData {
  id: string
  itemId: string
  itemName: string
  /** ID Content — the /uploaded table's Content column; null on legacy rows. */
  contentCode?: string | null
  /** Enriched by the list API; unused by this dialog but kept for table reuse. */
  itemType?: string
  platform: string
  socialAccountId: string
  accountName: string
  handledBy?: string
  linkUpload: string
  uploadedAt: string
  /**
   * Komentar Sendiri link + when it went out, enriched by the list API from the
   * `comment` stage. Null on a platform with no comment stage, on a stage not
   * recorded yet, and on an Unggahan with no queue row alike.
   */
  linkComment?: {
    url: string
    at: string
    precision: string | null
    /** 'auto' | 'manual' | null — how the comment was recorded (2026-10-01). */
    method: string | null
    /** Who recorded it; null when nobody was recorded against the stage. */
    picName: string | null
  } | null
  caption?: string | null
  music?: string | null
  notes: string | null
  /** Products being marketed (list API); ids prefill the picker when editing. */
  products?: { id: string; name: string }[]
  /** PIC person; null on legacy rows shows the Agent/Staff badge fallback. */
  picMemberId?: string | null
  picName?: string | null
  /** How this went out; enriched by the list API for the table. */
  method?: 'auto' | 'manual'
  /** Execution provider (`'mobile-mcp'` for physical HP uploads). */
  providerId?: string | null
  mobileDeviceId?: string | null
  mobileDeviceName?: string | null
  /** How the CONTENT asset was made; enriched for the table. */
  creationMethod?: string | null
  creatorName?: string | null
  /**
   * The Content's free-form labels (2026-10-07); enriched for the table.
   * Optional because rows built locally (before a refetch) carry none.
   */
  tags?: string[]
  tagDetails?: import('@/lib/tag-registry').RegisteredTag[]
  /** The comment text that went out; null = this publication has no comment. */
  commentText?: string | null
  /** Cart attestation; null = nobody ever confirmed one. */
  cartConfirmed?: boolean | null
  /**
   * Products confirmed in the TikTok cart (2026-09-29) — a subset of `products`.
   *
   * This dialog is the surface that answers "uploaded days ago, adding the
   * products to the cart now": the recording forms deliberately no longer gate
   * on the cart, so this is where the work gets marked off.
   */
  cartProductIds?: string[]
  /** Failed automatic attempts, newest first; empty for manual-only rows. */
  failedAttempts?: AttemptData[]
  /** Enriched by the list API for the dashboard table; unused by this dialog. */
  latestMetrics?: Record<string, number> | null
  latestDelta?: Record<string, number> | null
  latestMeasuredAt?: string | null
  refreshStatus?: string
  lastSyncStatus?: string | null
  lastSyncAttemptAt?: string | null
  lastSyncCompletedAt?: string | null
  lastSyncError?: string | null
}

/** Legacy alias kept for compatibility with existing consumers. */
export type UnggahanData = UploadedData

/** One failed attempt at one stage — see `publication_attempts`. */
export interface AttemptData {
  kind: string
  attemptNumber: number
  failureCode: string | null
  failureMessage: string | null
  failedAt: string
}

const PLATFORM_KEYS = Object.keys(PLATFORM_LABELS)

/**
 * "Now" as a `datetime-local` value, in WIB.
 *
 * Routed through `toDatetimeLocalValue` rather than formatted from local time:
 * the operator types a Jakarta wall clock, so the field has to be seeded with
 * one. Building it from `getFullYear()`/`getMonth()` would seed whatever
 * timezone the laptop is in — the same class of bug the WIB helpers exist to
 * prevent.
 */
function nowDatetimeLocal(): string {
  return toDatetimeLocalValue(new Date().toISOString())
}

/**
 * Create/edit dialog for an Unggahan. Picking the post URL auto-fills the
 * platform (host-based) and suggests the Akun Sosmed whose handle matches —
 * both stay manually overridable.
 */
export function UploadedFormDialog({
  unggahan,
  products,
  contents,
  accounts,
  members,
  open,
  onOpenChange,
  onChanged,
}: {
  unggahan: UploadedData | null
  products: ProductOption[]
  contents: ContentOption[]
  accounts: AccountOption[]
  members: MemberOption[]
  open: boolean
  onOpenChange: (open: boolean) => void
  onChanged?: () => void
}) {
  const [saving, setSaving] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([])
  const [picMemberId, setPicMemberId] = useState('')
  const [itemId, setItemId] = useState('')
  const [platform, setPlatform] = useState('')
  const [socialAccountId, setSocialAccountId] = useState('')
  const [linkUpload, setLinkUpload] = useState('')
  const [uploadedAt, setUploadedAt] = useState('')
  const [caption, setCaption] = useState('')
  const [music, setMusic] = useState('')
  const [notes, setNotes] = useState('')
  const [productPickerOpen, setProductPickerOpen] = useState(false)
  const [contentPickerOpen, setContentPickerOpen] = useState(false)
  /**
   * Cart ticks, seeded from the stored row so EDITING A CAPTION cannot quietly
   * drop a cart that took a week to fill. The only reason this is client state
   * rather than a bound field is that it is a set, not a scalar.
   */
  const [cartItems, setCartItems] = useState<Set<string>>(new Set())

  // Blur reveals the problem, submit still forces it (2026-09-24). The four
  // pickers (content, platform, product, akun) have no typing phase, so a
  // deliberate pick marks them touched; only the two Inputs blur.
  const contentField = useTouchedField(() => {})
  const platformField = useTouchedField(() => {})
  const dateField = useTouchedField(setUploadedAt)
  const productsField = useTouchedField(() => {})
  const accountField = useTouchedField(() => {})
  const linkField = useTouchedField(setLinkUpload)

  // Reseed whenever the dialog opens for a different target.
  useEffect(() => {
    if (!open) return
    setSelectedProductIds(unggahan?.products?.map((p) => p.id) ?? [])
    setPicMemberId(unggahan?.picMemberId ?? '')
    setItemId(unggahan?.itemId ?? '')
    setPlatform(unggahan?.platform ?? '')
    setSocialAccountId(unggahan?.socialAccountId ?? '')
    setLinkUpload(unggahan?.linkUpload ?? '')
    setUploadedAt(unggahan?.uploadedAt || nowDatetimeLocal())
    setCaption(unggahan?.caption ?? '')
    setMusic(unggahan?.music ?? '')
    setNotes(unggahan?.notes ?? '')
    // A row that only ever carried the old all-or-nothing attestation (every
    // one recorded before 2026-09-29) opens with ALL its products ticked, so
    // the migration into per-product storage is not a chance to make a
    // confirmed cart read as unconfirmed.
    setCartItems(
      new Set(
        unggahan?.cartConfirmed === true
          ? (unggahan.products ?? []).map((p) => p.id)
          : (unggahan?.cartProductIds ?? []),
      ),
    )
    setAttempted(false)
    contentField.reset()
    platformField.reset()
    dateField.reset()
    productsField.reset()
    accountField.reset()
    linkField.reset()
    // The field objects are stable, but listing them keeps the effect honest
    // about what it touches.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, unggahan])

  // New rows default PIC to whoever is logged in (staff or agent identity);
  // edits keep their stored attribution — never silently re-attribute history.
  useEffect(() => {
    if (!open || unggahan) return
    let alive = true
    void (async () => {
      try {
        const res = await fetch('/api/auth/identity')
        if (!res.ok) return
        const data = (await res.json()) as { member?: { id: string } | null }
        if (alive && data.member?.id) setPicMemberId(data.member.id)
      } catch {
        // Identity is optional — PIC stays empty and can be picked manually.
      }
    })()
    return () => {
      alive = false
    }
  }, [open, unggahan])

  const chosenItem = contents.find((c) => c.id === itemId)

  // Products cascade from the chosen Content item: only what that item is
  // registered with (ADR-0008 featured products) can be marketed by its publications.
  const contentProducts = useMemo(() => {
    const allowed = chosenItem?.productIds
    return allowed && allowed.length > 0 ? products.filter((p) => allowed.includes(p.id)) : []
  }, [chosenItem, products])

  // Combobox groups: brand → its products, both sides alphabetical.
  const productsByBrand = useMemo(() => {
    const groups = new Map<string, { id: string; name: string }[]>()
    for (const p of [...contentProducts].sort((a, b) => a.name.localeCompare(b.name))) {
      const list = groups.get(p.brand) ?? []
      list.push(p)
      groups.set(p.brand, list)
    }
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))
  }, [contentProducts])

  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products])
  const selectedProducts = useMemo(
    () =>
      selectedProductIds
        .map((id) => productById.get(id))
        .filter((p): p is NonNullable<typeof p> => p !== undefined),
    [selectedProductIds, productById],
  )

  const toggleProduct = (id: string) => {
    setSelectedProductIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
    // Toggling is the completion here — same reasoning as the other pickers.
    productsField.markTouched()
  }

  /** Fill the caption from the selected products' live links; stays editable. */
  const generateCaption = () => {
    const result = generateUnggahanCaption(
      selectedProducts.map((p) => ({
        name: p.name,
        brand: p.brand,
        shopeeLink: p.effectiveShopeeLink ?? null,
        tiktokLink: p.effectiveTiktokLink ?? null,
      })),
    )
    setCaption(result.text)
    if (result.missingLinkProducts.length > 0) {
      toast.warning(`Link belum ada untuk: ${result.missingLinkProducts.join(', ')}`)
    } else {
      toast.success('Caption dibuat — silakan sesuaikan gaya bahasanya')
    }
  }

  // TikTok brand-lock: options outside the locked brand render disabled.
  const selectable = useMemo(
    () => selectableProductIds(contentProducts, platform, selectedProductIds),
    [contentProducts, platform, selectedProductIds],
  )

  // A mixed selection can survive a platform switch (picked elsewhere first) —
  // trim it back to the first pick's brand the moment TikTok is active.
  useEffect(() => {
    if (!open || platform !== 'tiktok') return
    setSelectedProductIds((prev) => {
      const lockedBrand = productById.get(prev[0])?.brand
      if (!lockedBrand) return prev
      const kept = prev.filter((id) => productById.get(id)?.brand === lockedBrand)
      return kept.length === prev.length ? prev : kept
    })
  }, [open, platform, productById])

  const matchingAccounts = accounts.filter((a) => a.platform === platform)

  /** Host → platform, plus handle → suggested account. Both remain editable. */
  const applyLinkDetection = (value: string) => {
    // Normalize first: staff paste bare links ("threads.net/..."), which
    // detectPlatform/suggestSocialAccountHandle cannot read without a scheme.
    const normalized = normalizePostUrl(value)
    if (normalized === null) return
    const detected = detectPlatform(normalized)
    if (detected && !platform) {
      setPlatform(detected)
      // A detected platform is a fill just as much as a picked one.
      platformField.markTouched()
    } else if (detected && platform !== detected) setPlatform(detected)
    const handle = suggestSocialAccountHandle(normalized)
    if (!handle) return
    const match = accounts.find(
      (a) => a.platform === detected && a.name.toLowerCase().replace(/^@/, '') === handle.replace(/^@/, ''),
    )
    if (match) setSocialAccountId(match.id)
  }

  const filled = {
    products: selectedProductIds.length > 0,
    content: itemId !== '',
    platform: platform !== '',
    account: socialAccountId !== '',
    // Link hanya wajib saat melengkapi baris lama (edit); creation boleh kosong.
    link: !unggahan || linkUpload.trim().length > 0,
    date: uploadedAt.trim().length > 0,
  }

  const missingContent = contentField.show(!filled.content, attempted)
  const missingPlatform = platformField.show(!filled.platform, attempted)
  const missingDate = dateField.show(!filled.date, attempted)
  const missingProducts = productsField.show(!filled.products, attempted)
  const missingAccount = accountField.show(!filled.account, attempted)
  const missingLink = linkField.show(!filled.link, attempted)

  const handleSubmit = async () => {
    if (!filled.products || !filled.content || !filled.platform || !filled.account || !filled.link || !filled.date) {
      setAttempted(true)
      return
    }
    setSaving(true)
    try {
      // Ticks are narrowed to the products this save actually markets, because
      // the API rejects any id outside that set — and the Product picker can
      // drop a ticked name, which would otherwise make the save fail for a
      // reason the operator never caused here.
      const cartProductIds = selectedProductIds.filter((id) => cartItems.has(id))
      const payload = {
        productIds: selectedProductIds,
        contentId: itemId,
        platform,
        socialAccountId,
        uploadedAt,
        caption: caption.trim(),
        music: music.trim(),
        ...(picMemberId ? { picMemberId } : {}),
        // Link upload & catatan adalah langkah pelengkap — dikirim saat edit saja.
        ...(unggahan ? { linkUpload: linkUpload.trim(), notes: notes.trim() } : {}),
        // TikTok only, matching the recording forms. Sent on both create and
        // edit: this dialog IS the "add to cart later" surface, so omitting it
        // on edit would leave nowhere to mark the work done.
        ...(platform === 'tiktok'
          ? {
              cartProductIds,
              cartConfirmed: selectedProductIds.every((id) => cartItems.has(id)),
            }
          : {}),
      }
      const res = unggahan
        ? await fetch(`${UPLOADED_API}/${unggahan.id}`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          })
        : await fetch(UPLOADED_API, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Gagal menyimpan unggahan')
        return
      }
      toast.success(unggahan ? 'Unggahan diperbarui' : 'Unggahan tercatat')
      onOpenChange(false)
      onChanged?.()
    } catch {
      toast.error('Gagal menyimpan unggahan')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{unggahan ? 'Edit Unggahan' : '+ New Upload'}</DialogTitle>
          <DialogDescription>
            Catat satu publikasi content ke satu platform oleh satu akun sosmed.
          </DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <Field className="settings-required" data-invalid={contentField.invalid(!filled.content, attempted)}>
            <FieldLabel>Content</FieldLabel>
            <Popover open={contentPickerOpen} onOpenChange={setContentPickerOpen}>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  role="combobox"
                  aria-expanded={contentPickerOpen}
                  data-placeholder={!chosenItem ? '' : undefined}
                  className="w-full justify-between font-normal"
                  aria-invalid={contentField.invalid(!filled.content, attempted)}
                >
                  {chosenItem ? chosenItem.contentCode ?? chosenItem.name : 'Pilih content...'}
                  <ChevronsUpDown className="ml-auto size-4 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[360px] p-0" align="start">
                <Command>
                  <CommandInput placeholder="Cari nama content..." />
                  <CommandList>
                    <CommandEmpty>Tidak ada item cocok.</CommandEmpty>
                    <CommandGroup>
                      {contents.map((c) => (
                        <CommandItem
                          key={c.id}
                          value={`${c.contentCode ?? ''} ${c.name}`}
                          onSelect={() => {
                            // Products cascade from the item — a new item resets the pick.
                            if (c.id !== itemId) setSelectedProductIds([])
                            setItemId(c.id)
                            setContentPickerOpen(false)
                            // A committed pick is the completion — no blur to wait for.
                            contentField.markTouched()
                          }}
                        >
                          <Check className={`mr-2 size-4 ${c.id === itemId ? 'opacity-100' : 'opacity-0'}`} />
                          {c.contentCode ?? c.name}
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
            {missingContent && <FieldError>Content wajib dipilih.</FieldError>}
          </Field>

          {/* Auto-derived from the chosen item — display only, never picked. */}
          <Field>
            <FieldLabel htmlFor="unggah-jenis">Jenis Format</FieldLabel>
            <Input
              id="unggah-jenis"
              value={chosenItem ? (JENIS_LABELS[chosenItem.type] ?? chosenItem.type) : ''}
              placeholder="Pilih content dulu"
              readOnly
              disabled
            />
          </Field>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field className="settings-required" data-invalid={platformField.invalid(!filled.platform, attempted)}>
              <FieldLabel>Platform</FieldLabel>
              {/* Also filled by link auto-detection, so the pick marks it touched
                  and applyLinkDetection does the same when it fills one. */}
              <Select
                value={platform}
                onValueChange={(v) => {
                  setPlatform(v)
                  platformField.markTouched()
                }}
              >
                <SelectTrigger className="w-full" aria-invalid={platformField.invalid(!filled.platform, attempted)}>
                  <SelectValue placeholder="Otomatis dari URL" />
                </SelectTrigger>
                <SelectContent>
                  {PLATFORM_KEYS.map((key) => (
                    <SelectItem key={key} value={key}>
                      {PLATFORM_LABELS[key]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {missingPlatform && <FieldError>Pilih platform.</FieldError>}
            </Field>

            {/* A CLOCK, not just a day. The recorded time is what the step
                subtitles print, so a day-only value could only ever render as
                `00.00` — an hour nobody entered. Every completed step now reads
                in one shape (`formatWibStamp`, 2026-09-27), which is the other
                reason this field is a clock and not a date. */}
            <Field className="settings-required" data-invalid={dateField.invalid(!filled.date, attempted)}>
              <FieldLabel htmlFor="unggah-date">Tanggal &amp; jam (WIB)</FieldLabel>
              <Input
                id="unggah-date"
                type="datetime-local"
                value={uploadedAt}
                onChange={(e) => dateField.handlers.onChange(e.target.value)}
                onBlur={dateField.handlers.onBlur}
                aria-invalid={dateField.invalid(!filled.date, attempted)}
              />
              {missingDate && <FieldError>Tanggal dan jam wajib diisi.</FieldError>}
            </Field>
          </div>

          <Field className="settings-required" data-invalid={productsField.invalid(!filled.products, attempted)}>
            <FieldLabel>Product</FieldLabel>
            <Popover open={productPickerOpen} onOpenChange={setProductPickerOpen}>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  role="combobox"
                  aria-expanded={productPickerOpen}
                  data-placeholder={selectedProductIds.length === 0 ? '' : undefined}
                  disabled={!itemId}
                  className="w-full justify-between font-normal"
                  aria-invalid={productsField.invalid(!filled.products, attempted)}
                >
                  {selectedProductIds.length > 0
                    ? `${selectedProductIds.length} produk dipilih`
                    : !itemId
                      ? 'Pilih content dulu'
                      : 'Pilih produk...'}
                  <ChevronsUpDown className="ml-auto size-4 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[360px] p-0" align="start">
                <Command>
                  <CommandInput placeholder="Cari nama / brand produk..." />
                  <CommandList>
                    <CommandEmpty>Tidak ada produk cocok.</CommandEmpty>
                    {productsByBrand.map(([brand, items]) =>
                      items.map((p) => (
                        <CommandItem
                          key={p.id}
                          value={`${brand} ${p.name}`}
                          disabled={!selectable.has(p.id)}
                          onSelect={() => toggleProduct(p.id)}
                        >
                          <Check
                            className={`mr-2 size-4 ${selectedProductIds.includes(p.id) ? 'opacity-100' : 'opacity-0'}`}
                          />
                          <span className="text-muted-foreground">{brand}</span>&nbsp;{p.name}
                        </CommandItem>
                      )),
                    )}
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
            {itemId && contentProducts.length === 0 && (
              <p className="text-xs text-muted-foreground">
                Content ini belum terhubung ke produk — hubungkan dulu lewat /content.
              </p>
            )}
            {platform === 'tiktok' && selectedProducts.length > 0 && (
              <p className="text-xs text-muted-foreground">
                Aturan TikTok: satu unggahan satu brand — pilihan dikunci ke {selectedProducts[0].brand}.
              </p>
            )}
            {selectedProducts.length > 0 && (
              <div className="flex flex-wrap gap-1.5" aria-label="Produk terpilih">
                {selectedProducts.map((p) => (
                  <Button
                    key={p.id}
                    variant="secondary"
                    size="sm"
                    title={`Hapus ${p.name}`}
                    onClick={() => toggleProduct(p.id)}
                    className="h-7 rounded-full pr-2 text-xs font-normal"
                  >
                    {p.name}
                    <X />
                  </Button>
                ))}
              </div>
            )}
            {missingProducts && <FieldError>Pilih minimal satu produk.</FieldError>}
          </Field>

          {/* The TikTok cart, and where it is actually marked off (2026-09-29).
              The recording forms no longer require it — the cart is filled days
              after the upload — so this is the surface that answers "it is
              three days old and two products are in the cart now". Editing a
              caption passes through here without touching it: `cartItems` is
              seeded from the row and sent back unchanged.
              TikTok only, because Shopee's cart is a different mechanism
              entirely (a prerequisite of its main post, ADR-0026). */}
          {platform === 'tiktok' && selectedProducts.length > 0 && (
            <Field>
              <FieldLabel>Keranjang TikTok</FieldLabel>
              <div className="flex flex-col gap-2">
                {selectedProducts.map((p) => (
                  <div key={p.id} className="flex items-start gap-2">
                    <Checkbox
                      id={`unggah-cart-${p.id}`}
                      checked={cartItems.has(p.id)}
                      onCheckedChange={(v) =>
                        setCartItems((prev) => {
                          const next = new Set(prev)
                          if (v === true) next.add(p.id)
                          else next.delete(p.id)
                          return next
                        })
                      }
                    />
                    <FieldLabel htmlFor={`unggah-cart-${p.id}`} className="font-normal">
                      {p.name}
                    </FieldLabel>
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                Centang produk yang sudah dimasukkan ke keranjang TikTok. Boleh
                belum lengkap — sisanya ditandai &quot;Belum Ada Keranjang&quot; di
                daftar unggahan.
              </p>
            </Field>
          )}

          <Field className="settings-required" data-invalid={accountField.invalid(!filled.account, attempted)}>
            <FieldLabel>Akun Sosmed</FieldLabel>
            <Select
              value={socialAccountId || undefined}
              onValueChange={(v) => {
                setSocialAccountId(v)
                accountField.markTouched()
              }}
              disabled={!platform}
            >
              <SelectTrigger className="w-full" aria-invalid={accountField.invalid(!filled.account, attempted)}>
                <SelectValue placeholder={platform ? 'Pilih akun' : 'Pilih platform dulu'} />
              </SelectTrigger>
              <SelectContent>
                {matchingAccounts.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {platform && matchingAccounts.length === 0 && (
              <p className="text-xs text-muted-foreground">Belum ada akun {PLATFORM_LABELS[platform]} terdaftar di /Akun.</p>
            )}
            {missingAccount && <FieldError>Akun sosmed wajib dipilih.</FieldError>}
          </Field>

          <Field>
            <FieldLabel>PIC</FieldLabel>
            <Select value={picMemberId || undefined} onValueChange={setPicMemberId}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Pilih anggota team" />
              </SelectTrigger>
              <SelectContent>
                {members.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.name}
                    {m.type === 'agent' ? ' · Agent' : ''}
                  </SelectItem>
                ))}
                {/* Editing a row whose stored PIC has since been deactivated:
                    keep them selectable so a save never re-attributes the row. */}
                {unggahan?.picMemberId && unggahan.picName && !members.some((m) => m.id === unggahan.picMemberId) && (
                  <SelectItem value={unggahan.picMemberId}>{unggahan.picName} (nonaktif)</SelectItem>
                )}
              </SelectContent>
            </Select>
            {members.length === 0 && (
              <p className="text-xs text-muted-foreground">Belum ada anggota team aktif — daftarkan di /Team.</p>
            )}
          </Field>

          <Field>
            <div className="flex items-center justify-between">
              <FieldLabel htmlFor="unggah-caption">Caption (opsional)</FieldLabel>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                disabled={selectedProductIds.length === 0 || saving}
                title={selectedProductIds.length === 0 ? 'Pilih produk dulu' : 'Buat caption dari produk terpilih'}
                onClick={generateCaption}
              >
                <Sparkles />
                Generate
              </Button>
            </div>
            <Textarea
              id="unggah-caption"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Caption yang dipakai di postingan..."
              className="min-h-20"
            />
          </Field>

          <Field>
            <FieldLabel htmlFor="unggah-music">Musik (opsional)</FieldLabel>
            <Input
              id="unggah-music"
              value={music}
              onChange={(e) => setMusic(e.target.value)}
              placeholder="Judul sound / link..."
            />
          </Field>

          {/* Link upload & catatan diisi belakangan, saat melengkapi baris lewat edit. */}
          {unggahan && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="unggah-notes">Catatan (opsional)</FieldLabel>
                <Input id="unggah-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
              </Field>

              <Field className="settings-required" data-invalid={linkField.invalid(!filled.link, attempted)}>
                <FieldLabel htmlFor="unggah-link">Link upload</FieldLabel>
                <Input
                  id="unggah-link"
                  value={linkUpload}
                  onChange={(e) => linkField.handlers.onChange(e.target.value)}
                  // Detection reads the field's committed value, so the touched
                  // flag has to be raised on the same blur.
                  onBlur={() => {
                    linkField.handlers.onBlur()
                    applyLinkDetection(linkUpload)
                  }}
                  placeholder="Tempel URL postingan..."
                  aria-invalid={linkField.invalid(!filled.link, attempted)}
                />
                {/* Same normalization as applyLinkDetection, so a bare pasted
                    link reports the platform it really belongs to instead of
                    "unknown". Shorteners stay unrecognized by design — the
                    manual platform choice stands. */}
                {(() => {
                  const normalized = normalizePostUrl(linkUpload)
                  if (!linkUpload.trim() || normalized === null) return null
                  const detected = detectPlatform(normalized)
                  return detected ? (
                    <p className="text-xs text-muted-foreground">
                      Platform terdeteksi dari URL: {PLATFORM_LABELS[detected]}
                    </p>
                  ) : (
                    <p className="text-xs text-destructive">URL belum dikenali sebagai salah satu dari 5 platform.</p>
                  )
                })()}
                {missingLink && <FieldError>Link upload wajib diisi.</FieldError>}
              </Field>
            </div>
          )}
        </FieldGroup>
        <DialogFooter>
          <Button onClick={handleSubmit} disabled={saving}>
            {saving ? 'Menyimpan...' : 'Simpan'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Legacy alias kept for compatibility with existing consumers. */
export const NewUnggahanDialog = UploadedFormDialog
