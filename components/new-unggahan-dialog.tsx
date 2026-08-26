'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Check, ChevronsUpDown } from 'lucide-react'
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
import { Textarea } from '@/components/ui/textarea'
import { PLATFORM_LABELS } from './social-account-dialog'
import { detectPlatform, suggestSocialAccountHandle } from '@/lib/api-unggahan'

/** A library item offered by the picker — keyed by id (labels can duplicate). */
export interface ContentOption {
  id: string
  name: string
  type: string
}

export interface AccountOption {
  id: string
  name: string
  platform: string
}

export interface UnggahanData {
  id: string
  itemId: string
  itemName: string
  /** Enriched by the list API; unused by this dialog but kept for table reuse. */
  itemType?: string
  platform: string
  socialAccountId: string
  accountName: string
  handledBy?: string
  linkUpload: string
  uploadedAt: string
  caption?: string | null
  music?: string | null
  notes: string | null
  /** Enriched by the list API for the dashboard table; unused by this dialog. */
  latestMetrics?: Record<string, number> | null
  latestDelta?: Record<string, number> | null
  latestMeasuredAt?: string | null
  refreshStatus?: string
}

const PLATFORM_KEYS = Object.keys(PLATFORM_LABELS)

function todayIso(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

/**
 * Create/edit dialog for an Unggahan. Picking the post URL auto-fills the
 * platform (host-based) and suggests the Akun Sosmed whose handle matches —
 * both stay manually overridable.
 */
export function NewUnggahanDialog({
  unggahan,
  contents,
  accounts,
  open,
  onOpenChange,
  onChanged,
}: {
  unggahan: UnggahanData | null
  contents: ContentOption[]
  accounts: AccountOption[]
  open: boolean
  onOpenChange: (open: boolean) => void
  onChanged?: () => void
}) {
  const [saving, setSaving] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [itemId, setItemId] = useState('')
  const [platform, setPlatform] = useState('')
  const [socialAccountId, setSocialAccountId] = useState('')
  const [linkUpload, setLinkUpload] = useState('')
  const [uploadedAt, setUploadedAt] = useState('')
  const [caption, setCaption] = useState('')
  const [music, setMusic] = useState('')
  const [notes, setNotes] = useState('')
  const [contentPickerOpen, setContentPickerOpen] = useState(false)

  // Reseed whenever the dialog opens for a different target.
  useEffect(() => {
    if (!open) return
    setItemId(unggahan?.itemId ?? '')
    setPlatform(unggahan?.platform ?? '')
    setSocialAccountId(unggahan?.socialAccountId ?? '')
    setLinkUpload(unggahan?.linkUpload ?? '')
    setUploadedAt(unggahan?.uploadedAt || todayIso())
    setCaption(unggahan?.caption ?? '')
    setMusic(unggahan?.music ?? '')
    setNotes(unggahan?.notes ?? '')
    setAttempted(false)
  }, [open, unggahan])

  const chosenItem = contents.find((c) => c.id === itemId)
  const matchingAccounts = accounts.filter((a) => a.platform === platform)

  /** Host → platform, plus handle → suggested account. Both remain editable. */
  const applyLinkDetection = (value: string) => {
    const detected = detectPlatform(value)
    if (detected && !platform) setPlatform(detected)
    else if (detected && platform !== detected) setPlatform(detected)
    const handle = suggestSocialAccountHandle(value)
    if (!handle) return
    const match = accounts.find(
      (a) => a.platform === detected && a.name.toLowerCase().replace(/^@/, '') === handle.replace(/^@/, ''),
    )
    if (match) setSocialAccountId(match.id)
  }

  const filled = {
    content: itemId !== '',
    platform: platform !== '',
    account: socialAccountId !== '',
    link: linkUpload.trim().length > 0,
    date: uploadedAt.trim().length > 0,
  }

  const handleSubmit = async () => {
    if (!filled.content || !filled.platform || !filled.account || !filled.link || !filled.date) {
      setAttempted(true)
      return
    }
    setSaving(true)
    try {
      const payload = {
        photoId: itemId,
        platform,
        socialAccountId,
        linkUpload: linkUpload.trim(),
        uploadedAt,
        caption: caption.trim(),
        music: music.trim(),
        notes: notes.trim(),
      }
      const res = unggahan
        ? await fetch(`/api/unggahan/${unggahan.id}`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          })
        : await fetch('/api/unggahan', {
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
          <DialogTitle>{unggahan ? 'Edit Unggahan' : '+ Unggahan Baru'}</DialogTitle>
          <DialogDescription>
            Catat satu publikasi item library ke satu platform oleh satu akun sosmed.
          </DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <Field data-invalid={attempted && !filled.content ? true : undefined}>
            <FieldLabel>Item library</FieldLabel>
            <Popover open={contentPickerOpen} onOpenChange={setContentPickerOpen}>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  role="combobox"
                  aria-expanded={contentPickerOpen}
                  className="w-full justify-between font-normal"
                  aria-invalid={attempted && !filled.content ? true : undefined}
                >
                  {chosenItem ? chosenItem.name : 'Pilih item library'}
                  <ChevronsUpDown className="ml-auto size-4 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[360px] p-0" align="start">
                <Command>
                  <CommandInput placeholder="Cari judul / produk..." />
                  <CommandList>
                    <CommandEmpty>Tidak ada item cocok.</CommandEmpty>
                    <CommandGroup>
                      {contents.map((c) => (
                        <CommandItem
                          key={c.id}
                          value={c.name}
                          onSelect={() => {
                            setItemId(c.id)
                            setContentPickerOpen(false)
                          }}
                        >
                          <Check className={`mr-2 size-4 ${c.id === itemId ? 'opacity-100' : 'opacity-0'}`} />
                          {c.name}
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
            {attempted && !filled.content && <FieldError>Item library wajib dipilih.</FieldError>}
          </Field>

          <Field data-invalid={(attempted && !filled.link) || undefined}>
            <FieldLabel htmlFor="unggah-link">Link upload</FieldLabel>
            <Input
              id="unggah-link"
              value={linkUpload}
              onChange={(e) => setLinkUpload(e.target.value)}
              onBlur={() => applyLinkDetection(linkUpload)}
              placeholder="Tempel URL postingan..."
              aria-invalid={attempted && !filled.link ? true : undefined}
            />
            {!linkUpload.trim() ? null : detectPlatform(linkUpload) ? (
              <p className="text-xs text-muted-foreground">
                Platform terdeteksi dari URL: {PLATFORM_LABELS[detectPlatform(linkUpload)!]}
              </p>
            ) : (
              <p className="text-xs text-destructive">URL belum dikenali sebagai salah satu dari 5 platform.</p>
            )}
            {attempted && !filled.link && <FieldError>Link upload wajib diisi.</FieldError>}
          </Field>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field data-invalid={attempted && !filled.platform ? true : undefined}>
              <FieldLabel>Platform</FieldLabel>
              <Select value={platform} onValueChange={setPlatform}>
                <SelectTrigger className="w-full" aria-invalid={attempted && !filled.platform ? true : undefined}>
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
              {attempted && !filled.platform && <FieldError>Pilih platform.</FieldError>}
            </Field>

            <Field data-invalid={attempted && !filled.date ? true : undefined}>
              <FieldLabel htmlFor="unggah-date">Tanggal upload</FieldLabel>
              <Input
                id="unggah-date"
                type="date"
                value={uploadedAt}
                onChange={(e) => setUploadedAt(e.target.value)}
                aria-invalid={attempted && !filled.date ? true : undefined}
              />
              {attempted && !filled.date && <FieldError>Tanggal wajib diisi.</FieldError>}
            </Field>
          </div>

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
              <p className="text-xs text-muted-foreground">Belum ada akun {PLATFORM_LABELS[platform]} terdaftar di /Akun.</p>
            )}
            {attempted && !filled.account && <FieldError>Akun sosmed wajib dipilih.</FieldError>}
          </Field>

          <Field>
            <FieldLabel htmlFor="unggah-caption">Caption (opsional)</FieldLabel>
            <Textarea
              id="unggah-caption"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Caption yang dipakai di postingan..."
              className="min-h-20"
            />
          </Field>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="unggah-music">Musik (opsional)</FieldLabel>
              <Input
                id="unggah-music"
                value={music}
                onChange={(e) => setMusic(e.target.value)}
                placeholder="Judul sound / link..."
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="unggah-notes">Catatan (opsional)</FieldLabel>
              <Input id="unggah-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
          </div>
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
