'use client'

import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Check, ChevronsUpDown, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { Badge } from '@/components/ui/badge'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { toAccountOptions } from '@/lib/account-options'
import { ACCOUNTS_API } from '@/lib/api-paths'
import { keepOpenDuringFocusHandoff } from '@/lib/dismiss-guard'
import { detectPlatform, selectableProductIds } from '@/lib/api-unggahan'
import {
  submitQuickReport,
  validateQuickReportSections,
  type QuickReportSection,
} from '@/lib/quick-report'

/** Shared with NewUnggahanDialog (single source lives there for now). */
import { PLATFORM_LABELS } from './new-unggahan-dialog'
import { toDatetimeLocalValue } from '@/lib/wib-time'

/** Minimal content shape the Quick Report needs (GalleryPhoto satisfies it). */
export interface QuickReportContent {
  id: string
  contentCode?: string | null
  judul?: string | null
  jenis: string
  /** Runtime field from the library view; absent on some legacy callers. */
  picMemberId?: string | null
  /** Featured products (ADR-0008); rows whose product was deleted carry null id. */
  products: { productId: string | null; productName: string; brand: string }[]
}

interface AccountOption {
  id: string
  name: string
  platform: string
}

interface MemberOption {
  id: string
  name: string
  type: string
}

/** "Now" as a `datetime-local` value, in WIB. */
function nowDatetimeLocal(): string {
  return toDatetimeLocalValue(new Date().toISOString())
}

function todayIso(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

let sectionSeq = 0
function newSectionId(): string {
  sectionSeq += 1
  return `qr-${Date.now()}-${sectionSeq}`
}

/**
 * The one platform Quick Report still handles.
 *
 * Recording an upload here is for work the team ALREADY posted by hand. Every
 * other platform is meant to go through Auto Schedule instead, so offering them
 * here would create two competing ways to record the same thing — and a
 * half-configured one, since scheduling is out of scope for this form.
 */
const QUICK_REPORT_PLATFORM = 'tiktok'

/**
 * A section pre-set to that platform. There is no "pick a platform" step any
 * more and no way to add a second section, so the field is seeded here rather
 * than validated into place later.
 */
function emptySection(): QuickReportSection {
  return {
    id: newSectionId(),
    platform: QUICK_REPORT_PLATFORM,
    socialAccountId: '',
    linkUpload: '',
    uploadedAt: nowDatetimeLocal(),
    productIds: [],
  }
}

/**
 * One-click Quick Report form — TikTok only.
 *
 * This records work the team ALREADY posted by hand; every other platform is
 * meant to go through Auto Schedule, so the platform is fixed (see
 * QUICK_REPORT_PLATFORM) and there is exactly one section: no picker, no
 * "Tambah Platform", no per-section delete.
 *
 * Fill in the Akun (filtered to the report platform), paste the post link (must
 * match that platform), pick featured products (PRIMARY pre-selected; TikTok
 * brand-lock), set the date (today by default, backdate allowed, future
 * rejected — that is Auto Schedule's territory). Submit posts the section to
 * the existing unggahan endpoint and reports success/failure.
 *
 * The panel FILLS its parent height (flex h-full): the preview morph hosts it
 * inline at full card height; the popover variant (below) wraps it in a
 * fixed-height PopoverContent for the list view.
 */
export function QuickReportPanel({
  content,
  onClose,
}: {
  content: QuickReportContent
  /** Called after a fully successful submit (the host closes the panel). */
  onClose: () => void
}) {
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [accounts, setAccounts] = useState<AccountOption[]>([])
  const [members, setMembers] = useState<MemberOption[]>([])
  const [sections, setSections] = useState<QuickReportSection[]>([])
  const [picMemberId, setPicMemberId] = useState('')

  // The host passes `products[currentSlide]`, which is briefly undefined while
  // the carousel settles — rendering null there unmounted the panel (the
  // "minimises itself" symptom). Keep the last non-null content instead.
  // This is React's "adjust state during render" pattern: the fallback is
  // derived from a prop change, not written in an effect.
  const [lastContent, setLastContent] = useState(content)
  if (content && content !== lastContent && content.id !== lastContent?.id) {
    setLastContent(content)
  }
  const active = content ?? lastContent
  const contentId = active?.id

  // Reseed from the content on mount (the host mounts/unmounts the panel);
  // accounts/members are fetched on demand — the /content page does not carry
  // them.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    const c = active
    if (!c) return
    // The first section opens with the content's featured products —
    // PRIMARY pre-selected (grilling Q12).
    setSections([{ ...emptySection(), productIds: c.products.flatMap((p) => (p.productId ? [p.productId] : [])) }])
    setPicMemberId(c.picMemberId ?? '')
    setAttempted(false)
    setSaving(false)

    // Stale-response guard: the popover may close (or reseed for another
    // content) before these fetches land — late answers must not win.
    let alive = true
    void (async () => {
      try {
        const [aRes, tRes] = await Promise.all([fetch(ACCOUNTS_API), fetch('/api/team')])
        const aData = await aRes.json()
        const tData = await tRes.json()
        if (!alive) return
        setAccounts(toAccountOptions(aData.accounts ?? []))
        const memberList = ((tData.members ?? []) as Array<{ id: string; name: string; type: string; status: string }>)
          .filter((m) => m.status === 'active')
          .map((m) => ({ id: m.id, name: m.name, type: m.type }))
        setMembers(memberList)
        // A stale PIC (archived member, or a dev-mode identity like "dev" that
        // is not a real row) would be rejected by the server on submit — drop
        // it so the select shows its placeholder and the user picks a real one.
        setPicMemberId((prev) => (prev && memberList.some((m) => m.id === prev) ? prev : ''))
        // Content without a PIC falls back to whoever is logged in.
        if (!c.picMemberId) {
          try {
            const res = await fetch('/api/auth/identity')
            if (res.ok) {
              const data = (await res.json()) as { member?: { id: string } | null }
              const id = data.member?.id
              // Only trust the fallback when it names a real, active member.
              if (alive && id && memberList.some((m) => m.id === id)) setPicMemberId(id)
            }
          } catch {
            // PIC stays empty and can be picked manually.
          }
        }
      } catch {
        // Pickers stay empty; submission still possible via retry after reload.
      }
    })()
    return () => {
      alive = false
    }
    // Deliberately keyed on the ID, not `active`: the host hands us a fresh
    // object on every carousel move, so depending on it reseeded — and blanked
    // — the form while the user was still typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reseed on Content identity only
  }, [contentId])
  /* eslint-enable react-hooks/set-state-in-effect */

  // Only the content's own featured products can be marketed by its report
  // (ADR-0008 cascade, same rule as the full New Upload dialog).
  const productOptions = useMemo(
    () =>
      (active?.products ?? []).flatMap((p) =>
        p.productId ? [{ id: p.productId, brand: p.brand, name: p.productName }] : [],
      ),
    // `products` is enough; `active.id` is listed so a swap to another Content
    // recomputes even when both happen to carry the same product list shape.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see above
    [active?.id, active?.products],
  )

  const productsByBrand = useMemo(() => {
    const groups = new Map<string, { id: string; name: string }[]>()
    for (const p of [...productOptions].sort((a, b) => a.name.localeCompare(b.name))) {
      const list = groups.get(p.brand) ?? []
      list.push(p)
      groups.set(p.brand, list)
    }
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))
  }, [productOptions])

  const updateSection = (id: string, patch: Partial<QuickReportSection>) => {
    setSections((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)))
  }

  // Accounts offered are the report platform's own. (With a single section
  // there is no second one to compete for an account, so no cross-section
  // exclusion is needed.)
  const availableAccounts = (section: QuickReportSection) =>
    accounts.filter((a) => a.platform === section.platform)

  const selectedProductNames = (section: QuickReportSection) =>
    section.productIds
      .map((id) => productOptions.find((p) => p.id === id)?.name)
      .filter((n): n is string => Boolean(n))

  // TikTok brand-lock per section — the SAME helper New Upload uses
  // (lib/api-unggahan.ts#selectableProductIds), one source of the rule.
  const selectableFor = (section: QuickReportSection) => {
    const selectable = selectableProductIds(productOptions, section.platform, section.productIds)
    return (p: { id: string; brand: string }) => selectable.has(p.id)
  }

  // After a submit attempt, validation rules drive every field error — not
  // just emptiness. Derived at render time (sections are tiny) so edits clear
  // each error the moment the field becomes valid.
  const validation = useMemo(
    () =>
      attempted
        ? validateQuickReportSections(sections, { todayIso: todayIso(), products: productOptions })
        : null,
    [attempted, sections, productOptions],
  )

  const handleSubmit = async () => {
    if (!active || sections.length === 0) return
    setAttempted(true)
    const { valid } = validateQuickReportSections(sections, {
      todayIso: todayIso(),
      products: productOptions,
    })
    if (!valid) return
    setSaving(true)
    try {
      const results = await submitQuickReport(sections, {
        contentId: active.id,
        ...(picMemberId ? { picMemberId } : {}),
      })
      const failed = results.filter((r) => r.status === 'failed')
      const skipped = results.filter((r) => r.status === 'skipped')
      const okCount = results.filter((r) => r.status === 'success').length
      if (okCount > 0) toast.success(`${okCount} unggahan tercatat di /Upload`)
      for (const line of failed) {
        toast.error(`${PLATFORM_LABELS[line.platform] ?? line.platform}: ${'error' in line ? line.error : 'Gagal'}`)
      }
      if (skipped.length > 0) {
        toast.info(`${skipped.length} section dilewati karena error sebelumnya`)
      }
      if (failed.length === 0) onClose()
    } finally {
      setSaving(false)
    }
  }

  if (!active) return null

  // Inline panel: fills the host's height AND width (flex h-full w-full) —
  // the preview morph stretches it to the card's full height at a clamped
  // width; the popover variant (bottom of this file) wraps it in a fixed-size
  // PopoverContent.
  return (
    <div className="flex h-full w-full flex-col overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-lg">
      <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
        {/* Platform named in the title (ADR-0020): the operator should know
            which platform this records BEFORE opening the form, not only from
            the static Platform field inside it. */}
        <p className="text-sm font-semibold leading-none">Quick Report - TikTok</p>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Tutup panel"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>

      <ScrollArea className="min-h-0 flex-1">
          <FieldGroup className="p-4">
            {/* PIC is shared by every section — one reporter, one PIC. */}
            <Field>
              <FieldLabel>PIC</FieldLabel>
              <Select value={picMemberId || undefined} onValueChange={setPicMemberId}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Pilih anggota tim" />
                </SelectTrigger>
                <SelectContent>
                  {members.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.name}
                      {m.type === 'agent' ? ' · Agent' : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {members.length === 0 && (
                <p className="text-xs text-muted-foreground">Belum ada anggota tim aktif — daftarkan di /Tim.</p>
              )}
            </Field>

            {sections.map((section) => {
              const sectionProducts = selectedProductNames(section)
              const isSelectable = selectableFor(section)
              const sectionErrors = validation?.sectionErrors[section.id]
              return (
                <div key={section.id}>
                  <FieldGroup className="gap-3">
                    {/* Platform is fixed, not chosen — see QUICK_REPORT_PLATFORM.
                        Shown as a static label so the operator knows which
                        platform this report records, with the pointer to Auto
                        Schedule standing in for the picker that used to be
                        here. */}
                    <Field>
                      <FieldLabel>Platform</FieldLabel>
                      <div className="flex h-9 w-full items-center rounded-md border border-input bg-transparent px-3 text-sm">
                        {PLATFORM_LABELS[section.platform] ?? section.platform}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Platform lain lewat Auto Schedule.
                      </p>
                    </Field>

                    <Field data-invalid={sectionErrors?.socialAccountId ? true : undefined}>
                      <FieldLabel>Akun Sosmed</FieldLabel>
                      <Select
                        value={section.socialAccountId || undefined}
                        onValueChange={(socialAccountId) => updateSection(section.id, { socialAccountId })}
                      >
                        <SelectTrigger
                          className="w-full"
                          aria-invalid={sectionErrors?.socialAccountId ? true : undefined}
                        >
                          <SelectValue placeholder="Pilih akun" />
                        </SelectTrigger>
                        <SelectContent>
                          {availableAccounts(section).map((a) => (
                            <SelectItem key={a.id} value={a.id}>
                              {a.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {availableAccounts(section).length === 0 && (
                        <p className="text-xs text-muted-foreground">
                          Belum ada akun {PLATFORM_LABELS[section.platform] ?? section.platform} tersedia di /Akun.
                        </p>
                      )}
                      {sectionErrors?.socialAccountId && (
                        <FieldError>{sectionErrors.socialAccountId}</FieldError>
                      )}
                    </Field>

                    <Field data-invalid={sectionErrors?.linkUpload ? true : undefined}>
                      <FieldLabel htmlFor={`qr-link-${section.id}`}>Link upload</FieldLabel>
                      <Input
                        id={`qr-link-${section.id}`}
                        value={section.linkUpload}
                        onChange={(e) => updateSection(section.id, { linkUpload: e.target.value })}
                        placeholder="Tempel URL postingan..."
                        aria-invalid={sectionErrors?.linkUpload ? true : undefined}
                      />
                      {(() => {
                        const detected = section.linkUpload.trim() ? detectPlatform(section.linkUpload) : null
                        if (!detected || detected === section.platform) return null
                        return (
                          <p className="text-xs text-destructive">
                            URL berasal dari {PLATFORM_LABELS[detected]} — form ini hanya untuk TikTok.
                          </p>
                        )
                      })()}
                      {sectionErrors?.linkUpload && <FieldError>{sectionErrors.linkUpload}</FieldError>}
                    </Field>

                    <Field data-invalid={sectionErrors?.products ? true : undefined}>
                      <FieldLabel>Product</FieldLabel>
                      <SectionProductPicker
                        productsByBrand={productsByBrand}
                        disabledIds={productOptions.filter((p) => !isSelectable(p)).map((p) => p.id)}
                        selectedIds={section.productIds}
                        onToggle={(id) =>
                          updateSection(section.id, {
                            productIds: section.productIds.includes(id)
                              ? section.productIds.filter((x) => x !== id)
                              : [...section.productIds, id],
                          })
                        }
                      />
                      {section.platform === 'tiktok' && sectionProducts.length > 0 && (
                        <p className="text-xs text-muted-foreground">
                          Aturan TikTok: satu unggahan satu brand.
                        </p>
                      )}
                      {sectionErrors?.products && <FieldError>{sectionErrors.products}</FieldError>}
                    </Field>

                    <Field data-invalid={sectionErrors?.uploadedAt ? true : undefined}>
                      <FieldLabel htmlFor={`qr-date-${section.id}`}>Tanggal &amp; jam (WIB)</FieldLabel>
                      <Input
                        id={`qr-date-${section.id}`}
                        type="datetime-local"
                        value={section.uploadedAt}
                        onChange={(e) => updateSection(section.id, { uploadedAt: e.target.value })}
                        aria-invalid={sectionErrors?.uploadedAt ? true : undefined}
                      />
                      {sectionErrors?.uploadedAt && <FieldError>{sectionErrors.uploadedAt}</FieldError>}
                    </Field>
                  </FieldGroup>
                </div>
              )
            })}

          </FieldGroup>
        </ScrollArea>

      <div className="border-t p-3">
        <Button onClick={handleSubmit} disabled={saving} className="w-full">
          {saving ? 'Menyimpan...' : 'Simpan Unggahan'}
        </Button>
      </div>
    </div>
  )
}

/**
 * Popover variant for surfaces where an inline full-height panel would not
 * fit (list view row menu): the SAME QuickReportPanel inside a fixed-size
 * PopoverContent, anchored to the trigger.
 */
export function QuickReportPopover({
  content,
  open,
  onOpenChange,
  children,
  openedAt = 0,
}: {
  content: QuickReportContent | null
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Trigger element; the popover anchors to it. */
  children: ReactNode
  /**
   * Timestamp of the gesture that opened this popover (Date.now()).
   *
   * Required when the opener is a DropdownMenu item: the menu restores focus to
   * its own trigger as it unmounts, and Radix' non-modal popover reads that as
   * an outside interaction. The handoff's last hop can land seconds after the
   * popover mounts, so the clock has to start here — at the gesture — not at
   * mount. See `keepOpenDuringFocusHandoff` in lib/dismiss-guard.
   */
  openedAt?: number
}) {
  // The guard reads `openedAt` straight from props: every render closes over
  // the current value, so the handler always sees the latest stamp without a
  // ref (and without writing to one during render).
  const guard = (event: Parameters<typeof keepOpenDuringFocusHandoff>[0]) =>
    keepOpenDuringFocusHandoff(event, openedAt)

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        // The panel is anchored to an OFF-SCREEN trigger: the host has no
        // on-screen element to anchor a menu-opened popover to, so it passes a
        // `fixed -top-40` span. Radix positions from that anchor and, without
        // collision handling, let the full-height box hang off the top of the
        // viewport — header and close button unreachable (measured 2026-09-04:
        // y=-156 of a 640px box, only 76% visible).
        //
        // `avoidCollisions` + `collisionPadding` let Radix shift the box back
        // into view. The fixed height stays: QuickReportPanel is `h-full` with a
        // scrolling ScrollArea inside, so it needs a definite box to scroll
        // against — `max-h` would collapse it to content height and the form
        // would grow past the viewport instead of scrolling.
        //
        // 80vh leaves room for the padding on short screens; 640px caps it on
        // tall ones so the form does not stretch into an unreadable column.
        className="h-[min(80vh,640px)] w-96 p-0"
        align="end"
        avoidCollisions
        collisionPadding={16}
        onInteractOutside={guard}
        onFocusOutside={guard}
      >
        {content && (
          <QuickReportPanel
            content={content}
            onClose={() => onOpenChange(false)}
          />
        )}
      </PopoverContent>
    </Popover>
  )
}

/** Brand-grouped multi-select (Popover + Command), one instance per section. */
function SectionProductPicker({
  productsByBrand,
  selectedIds,
  disabledIds,
  onToggle,
}: {
  productsByBrand: [string, { id: string; name: string }[]][]
  selectedIds: string[]
  disabledIds: string[]
  onToggle: (id: string) => void
}) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const disabled = new Set(disabledIds)
  // Stable per picker instance — aria-controls (required on role=combobox)
  // must point at an id that never changes between renders.
  const listId = useId()

  // Flat name lookup for the chips: `selectedIds` is ordered by the user's
  // picks, so rendering chips walks that order rather than the grouped options.
  const nameById = new Map(productsByBrand.flatMap(([, items]) => items).map((p) => [p.id, p.name] as const))
  const selected = selectedIds.flatMap((id) => {
    const name = nameById.get(id)
    return name === undefined ? [] : [{ id, name }]
  })

  if (productsByBrand.length === 0) {
    return (
      <Button variant="outline" role="combobox" disabled className="w-full justify-between font-normal">
        Content tidak terhubung ke produk
      </Button>
    )
  }

  return (
    <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
      <PopoverTrigger asChild>
        {/* NOT a <Button>: the chips carry their own remove buttons, and a
            nested interactive element inside a <button> is invalid HTML. This
            div copies the outline button's box, so it still reads as the
            control (role/aria match the trigger Button it replaces). */}
        <div
          role="combobox"
          aria-expanded={pickerOpen}
          aria-controls={listId}
          tabIndex={0}
          onKeyDown={(e) => {
            // Space/Enter on a non-button element fires nothing by default, so
            // the trigger would be keyboard-reachable but dead.
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              setPickerOpen((open) => !open)
            }
          }}
          className="flex min-h-8 w-full flex-wrap items-center gap-1.5 rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm shadow-xs transition-colors outline-none hover:bg-accent hover:text-accent-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
        >
          {selected.length === 0 ? (
            <span className="text-muted-foreground">Pilih produk...</span>
          ) : (
            selected.map((p) => (
              <Badge key={p.id} variant="secondary" className="gap-1 pr-1">
                {p.name}
                <button
                  type="button"
                  aria-label={`Hapus ${p.name}`}
                  // The chip sits INSIDE the trigger: without this the click
                  // bubbles up and re-opens the dropdown you were dismissing.
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation()
                    onToggle(p.id)
                  }}
                  className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="size-3" />
                </button>
              </Badge>
            ))
          )}
          <ChevronsUpDown className="ml-auto size-4 shrink-0 opacity-50" />
        </div>
      </PopoverTrigger>
      <PopoverContent className="w-[320px] p-0" align="start">
        <Command>
          <CommandInput placeholder="Cari nama / brand produk..." />
          <CommandList id={listId}>
            <CommandEmpty>Tidak ada produk cocok.</CommandEmpty>
            {productsByBrand.map(([brand, items]) => (
              <CommandGroup key={brand} heading={brand}>
                {items.map((p) => (
                  <CommandItem
                    key={p.id}
                    // Brand is in the group heading above; repeating it on
                    // every row made the same name read twice. Still matched
                    // here so typing a brand filters to its products.
                    value={`${brand} ${p.name}`}
                    disabled={disabled.has(p.id) && !selectedIds.includes(p.id)}
                    onSelect={() => onToggle(p.id)}
                  >
                    <Check
                      className={`mr-2 size-4 ${selectedIds.includes(p.id) ? 'opacity-100' : 'opacity-0'}`}
                    />
                    {p.name}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
