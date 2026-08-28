'use client'

import { useEffect, useMemo, useState } from 'react'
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { toAccountOptions } from '@/lib/account-options'
import { ACCOUNTS_API } from '@/lib/api-paths'
import { detectPlatform, selectableProductIds } from '@/lib/api-unggahan'
import { JENIS_LABELS } from '@/lib/photos'

const PLATFORM_LABELS: Record<string, string> = {
  threads: 'Threads',
  facebook: 'Facebook',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  shopee: 'Shopee',
}
const PLATFORM_KEYS = Object.keys(PLATFORM_LABELS)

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

function todayIso(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

/**
 * One-click reporting dialog from /content: everything derivable from the
 * library item is prefilled (content, format, PIC, featured products, today's
 * date) — staff only picks platform + Akun Sosmed and pastes the post link.
 * Caption/music are deliberately absent: metrics (and eventually caption data)
 * arrive later via the agent's report pull, so the row can be recorded the
 * moment the post goes live.
 */
export function QuickReportDialog({
  content,
  open,
  onOpenChange,
}: {
  content: QuickReportContent | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [saving, setSaving] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [accounts, setAccounts] = useState<AccountOption[]>([])
  const [members, setMembers] = useState<MemberOption[]>([])
  const [platform, setPlatform] = useState('')
  const [socialAccountId, setSocialAccountId] = useState('')
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([])
  const [picMemberId, setPicMemberId] = useState('')
  const [uploadedAt, setUploadedAt] = useState('')
  const [linkUpload, setLinkUpload] = useState('')
  const [productPickerOpen, setProductPickerOpen] = useState(false)

  // Reseed from the content whenever the dialog opens; accounts/members are
  // fetched on demand — the /content page does not carry them.
  useEffect(() => {
    if (!open || !content) return
    setPlatform('')
    setSocialAccountId('')
    setSelectedProductIds(content.products.flatMap((p) => (p.productId ? [p.productId] : [])))
    setPicMemberId(content.picMemberId ?? '')
    setUploadedAt(todayIso())
    setLinkUpload('')
    setAttempted(false)

    let alive = true
    void (async () => {
      try {
        const [aRes, tRes] = await Promise.all([fetch(ACCOUNTS_API), fetch('/api/team')])
        const aData = await aRes.json()
        const tData = await tRes.json()
        if (!alive) return
        setAccounts(toAccountOptions(aData.accounts ?? []))
        setMembers(
          ((tData.members ?? []) as Array<{ id: string; name: string; type: string; status: string }>)
            .filter((m) => m.status === 'active')
            .map((m) => ({ id: m.id, name: m.name, type: m.type })),
        )
      } catch {
        // Pickers stay empty; submission still possible via retry after reload.
      }
    })()
    // Content without a PIC falls back to whoever is logged in.
    if (!content.picMemberId) {
      void (async () => {
        try {
          const res = await fetch('/api/auth/identity')
          if (!res.ok) return
          const data = (await res.json()) as { member?: { id: string } | null }
          if (alive && data.member?.id) setPicMemberId(data.member.id)
        } catch {
          // PIC stays empty and can be picked manually.
        }
      })()
    }
    return () => {
      alive = false
    }
  }, [open, content])

  // Only the content's own featured products can be marketed by its report
  // (ADR-0008 cascade, same rule as the full New Upload dialog).
  const productOptions = useMemo(
    () =>
      (content?.products ?? []).flatMap((p) =>
        p.productId ? [{ id: p.productId, brand: p.brand, name: p.productName }] : [],
      ),
    [content],
  )

  const selectedProducts = selectedProductIds
    .map((id) => productOptions.find((p) => p.id === id))
    .filter((p): p is NonNullable<typeof p> => p !== undefined)

  const toggleProduct = (id: string) => {
    setSelectedProductIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  // TikTok brand-lock, same rule as New Upload (client-side, first pick wins).
  const selectable = useMemo(
    () => selectableProductIds(productOptions, platform, selectedProductIds),
    [productOptions, platform, selectedProductIds],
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

  const matchingAccounts = accounts.filter((a) => a.platform === platform)

  // A platform with exactly one registered account selects itself — the only
  // auto-fill beyond the content-derived fields; manual override stays open.
  useEffect(() => {
    if (!platform) return
    const matches = accounts.filter((a) => a.platform === platform)
    if (matches.length === 1) setSocialAccountId(matches[0].id)
  }, [platform, accounts])

  /** Fill an empty platform from the pasted URL's host — never overwrites a choice. */
  const applyLinkDetection = (value: string) => {
    if (platform) return
    const detected = detectPlatform(value)
    if (detected) setPlatform(detected)
  }

  const filled = {
    products: selectedProductIds.length > 0,
    platform: platform !== '',
    account: socialAccountId !== '',
    link: linkUpload.trim().length > 0,
    date: uploadedAt.trim().length > 0,
  }

  const handleSubmit = async () => {
    if (!content || !filled.products || !filled.platform || !filled.account || !filled.link || !filled.date) {
      setAttempted(true)
      return
    }
    setSaving(true)
    try {
      const res = await fetch('/api/unggahan', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          productIds: selectedProductIds,
          contentId: content.id,
          platform,
          socialAccountId,
          uploadedAt,
          linkUpload: linkUpload.trim(),
          ...(picMemberId ? { picMemberId } : {}),
        }),
      })
      const data = (await res.json().catch(() => null)) as { error?: string } | null
      if (!res.ok) {
        toast.error(data?.error ?? 'Gagal menyimpan quick report')
        return
      }
      toast.success('Quick report tercatat di /Upload — metrics menyusul lewat tarikan agent')
      onOpenChange(false)
    } catch {
      toast.error('Gagal menyimpan quick report')
    } finally {
      setSaving(false)
    }
  }

  if (!content) return null

  const contentLabel = content.contentCode ?? content.judul ?? content.id
  const detectedPlatform = linkUpload.trim() ? detectPlatform(linkUpload) : null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Quick Report</DialogTitle>
          <DialogDescription>
            Terisi otomatis dari content — pilih platform &amp; akun, tempel link upload.
            Caption, musik, dan metrics menyusul lewat tarikan report agent.
          </DialogDescription>
        </DialogHeader>
        <FieldGroup>
          {/* Content identity: fixed by the reported item — display only. */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="qr-content">Content</FieldLabel>
              <Input id="qr-content" value={contentLabel} readOnly disabled />
            </Field>
            <Field>
              <FieldLabel htmlFor="qr-jenis">Jenis Format</FieldLabel>
              <Input id="qr-jenis" value={JENIS_LABELS[content.jenis] ?? content.jenis} readOnly disabled />
            </Field>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field data-invalid={attempted && !filled.platform ? true : undefined}>
              <FieldLabel>Platform</FieldLabel>
              <Select value={platform} onValueChange={setPlatform}>
                <SelectTrigger className="w-full" aria-invalid={attempted && !filled.platform ? true : undefined}>
                  <SelectValue placeholder="Pilih platform" />
                </SelectTrigger>
                <SelectContent>
                  {PLATFORM_KEYS.map((key) => (
                    <SelectItem key={key} value={key}>
                      {PLATFORM_LABELS[key]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {attempted && !filled.platform && <FieldError>Pilih platform.</FieldError>}
            </Field>

            <Field data-invalid={attempted && !filled.date ? true : undefined}>
              <FieldLabel htmlFor="qr-date">Tanggal upload</FieldLabel>
              <Input
                id="qr-date"
                type="date"
                value={uploadedAt}
                onChange={(e) => setUploadedAt(e.target.value)}
                aria-invalid={attempted && !filled.date ? true : undefined}
              />
              {attempted && !filled.date && <FieldError>Tanggal wajib diisi.</FieldError>}
            </Field>
          </div>

          <Field data-invalid={attempted && !filled.products ? true : undefined}>
            <FieldLabel>Product</FieldLabel>
            <Popover open={productPickerOpen} onOpenChange={setProductPickerOpen}>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  role="combobox"
                  aria-expanded={productPickerOpen}
                  disabled={productOptions.length === 0}
                  className="w-full justify-between font-normal"
                  aria-invalid={attempted && !filled.products ? true : undefined}
                >
                  {selectedProductIds.length > 0
                    ? `${selectedProductIds.length} produk dipilih`
                    : productOptions.length === 0
                      ? 'Content tidak terhubung ke produk'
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
            {productOptions.length === 0 && (
              <p className="text-xs text-muted-foreground">
                Produk content ini sudah tidak ada di registry — hubungkan ulang lewat detail content.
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
            {attempted && !filled.products && <FieldError>Pilih minimal satu produk.</FieldError>}
          </Field>

          <Field data-invalid={attempted && !filled.account ? true : undefined}>
            <FieldLabel>Akun Sosmed</FieldLabel>
            <Select
              value={socialAccountId || undefined}
              onValueChange={setSocialAccountId}
              disabled={!platform}
            >
              <SelectTrigger className="w-full" aria-invalid={attempted && !filled.account ? true : undefined}>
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
              <p className="text-xs text-muted-foreground">
                Belum ada akun {PLATFORM_LABELS[platform]} terdaftar di /Akun.
              </p>
            )}
            {attempted && !filled.account && <FieldError>Akun sosmed wajib dipilih.</FieldError>}
          </Field>

          <Field data-invalid={attempted && !filled.link ? true : undefined}>
            <FieldLabel htmlFor="qr-link">Link upload</FieldLabel>
            <Input
              id="qr-link"
              value={linkUpload}
              onChange={(e) => setLinkUpload(e.target.value)}
              onBlur={() => applyLinkDetection(linkUpload)}
              placeholder="Tempel URL postingan..."
              aria-invalid={attempted && !filled.link ? true : undefined}
            />
            {!linkUpload.trim() || !detectedPlatform ? null : detectedPlatform === platform ? (
              <p className="text-xs text-muted-foreground">
                Platform terdeteksi dari URL: {PLATFORM_LABELS[detectedPlatform]}
              </p>
            ) : (
              <p className="text-xs text-destructive">
                URL berasal dari {PLATFORM_LABELS[detectedPlatform]} — beda dengan platform terpilih.
              </p>
            )}
            {attempted && !filled.link && <FieldError>Link upload wajib diisi.</FieldError>}
          </Field>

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
