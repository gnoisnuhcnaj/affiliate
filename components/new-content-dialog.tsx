'use client'

import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { ArrowDown, ArrowUp, ImagePlus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ProductMultiSelect, type ProductOption } from './product-multi-select'

const TYPE_LABELS = { single_photo: 'Single Photo', carousel: 'Carousel' } as const

export interface ContentData {
  id: string
  name: string
  type: string
  photoFilename: string | null
  videoFilename: string | null
  slideFilenames: string[]
  productIds: string[]
  gdriveLink: string | null
  picId: string
  picName: string | null
  notes: string | null
  createdAt: string
}

interface PendingSlide {
  /** Existing storage key (edit mode) or undefined when a new File awaits upload. */
  filename?: string
  file?: File
  previewUrl: string
}

interface StaffOption {
  id: string
  name: string
}

/**
 * Controlled create/edit dialog for registering a Content. Media uploads go
 * to /api/contents/media only on submit — an abandoned dialog never leaves
 * orphan objects.
 */
export function NewContentDialog({
  content,
  products,
  open,
  onOpenChange,
  onChanged,
}: {
  content: ContentData | null
  products: ProductOption[]
  open: boolean
  onOpenChange: (open: boolean) => void
  onChanged?: () => void
}) {
  const [saving, setSaving] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [name, setName] = useState('')
  const [type, setType] = useState<string>('single_photo')
  const [productIds, setProductIds] = useState<string[]>([])
  const [staff, setStaff] = useState<StaffOption[]>([])
  const [picId, setPicId] = useState<string | null>(null)
  const [gdriveLink, setGdriveLink] = useState('')
  const [notes, setNotes] = useState('')
  const [cover, setCover] = useState<{ filename?: string; file?: File; previewUrl: string } | null>(null)
  const [slides, setSlides] = useState<PendingSlide[]>([])

  const coverInputRef = useRef<HTMLInputElement>(null)
  const slidesInputRef = useRef<HTMLInputElement>(null)

  // Reseed the form whenever the dialog opens for a different target.
  useEffect(() => {
    if (!open) return
    setName(content?.name ?? '')
    setType(content?.type && content.type !== 'reel' ? content.type : 'single_photo')
    setProductIds(content?.productIds ?? [])
    setPicId(content?.picId ?? null)
    setGdriveLink(content?.gdriveLink ?? '')
    setNotes(content?.notes ?? '')
    setCover(
      content?.photoFilename
        ? { filename: content.photoFilename, previewUrl: `/photos/${content.photoFilename}` }
        : null,
    )
    setSlides(content?.slideFilenames.map((f) => ({ filename: f, previewUrl: `/photos/${f}` })) ?? [])
    setAttempted(false)
    void fetch('/api/team/staff')
      .then((res) => res.json())
      .then((data) => setStaff((data.staff ?? []) as StaffOption[]))
      .catch(() => setStaff([]))
  }, [open, content])

  const nameFilled = name.trim().length > 0
  const picFilled = picId !== null
  const mediaFilled =
    type === 'single_photo' ? cover !== null : type === 'carousel' ? slides.length > 0 : true

  const moveSlide = (index: number, dir: -1 | 1) => {
    setSlides((prev) => {
      const next = [...prev]
      const target = index + dir
      if (target < 0 || target >= next.length) return prev
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
  }

  const addSlideFiles = (files: FileList | null) => {
    if (!files) return
    const added: PendingSlide[] = Array.from(files).map((file) => ({
      file,
      previewUrl: URL.createObjectURL(file),
    }))
    setSlides((prev) => [...prev, ...added])
    if (slidesInputRef.current) slidesInputRef.current.value = ''
  }

  const uploadFile = async (file: File): Promise<string> => {
    const form = new FormData()
    form.append('file', file)
    const res = await fetch('/api/contents/media', { method: 'POST', body: form })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error ?? 'Gagal mengunggah media')
    return data.filename as string
  }

  const handleSubmit = async () => {
    if (!nameFilled || !picFilled || !mediaFilled) {
      setAttempted(true)
      return
    }
    setSaving(true)
    try {
      let photoFilename = cover?.filename ?? null
      if (type === 'single_photo' && cover?.file) photoFilename = await uploadFile(cover.file)

      let slideFilenames: string[] = []
      if (type === 'carousel') {
        slideFilenames = []
        for (const slide of slides) {
          slideFilenames.push(slide.file ? await uploadFile(slide.file) : slide.filename!)
        }
      }

      const payload = {
        name: name.trim(),
        type,
        photoFilename: type === 'single_photo' ? photoFilename : null,
        slides: type === 'carousel' ? slideFilenames : [],
        productIds,
        gdriveLink: gdriveLink.trim(),
        picId,
        notes: notes.trim(),
      }
      const res = content
        ? await fetch(`/api/contents/${content.id}`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          })
        : await fetch('/api/contents', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Gagal menyimpan content')
        return
      }
      toast.success(content ? 'Content diperbarui' : 'Content terdaftar — dianggap selesai editing')
      onOpenChange(false)
      onChanged?.()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Gagal menyimpan content')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{content ? 'Edit Content' : '+ Register Content'}</DialogTitle>
          <DialogDescription>
            Registrasi aset siap publikasi. Tanggal & PIC otomatis tercatat — registrasi dianggap selesai editing.
          </DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <Field data-invalid={(attempted && !nameFilled) || undefined}>
            <FieldLabel htmlFor="content-name">Judul</FieldLabel>
            <Input
              id="content-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Review Serum Vitamin C"
              aria-invalid={attempted && !nameFilled ? true : undefined}
            />
            {attempted && !nameFilled && <FieldError>Nama wajib diisi.</FieldError>}
          </Field>

          <Field>
            <FieldLabel>Jenis</FieldLabel>
            <Select value={type} onValueChange={setType}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(TYPE_LABELS) as Array<keyof typeof TYPE_LABELS>).map((t) => (
                  <SelectItem key={t} value={t}>
                    {TYPE_LABELS[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          {type === 'single_photo' && (
            <Field data-invalid={(attempted && !mediaFilled) || undefined}>
              <FieldLabel>Media</FieldLabel>
              <div className="flex items-center gap-3">
                {cover && (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img src={cover.previewUrl} alt="Preview" className="size-16 rounded-md border object-cover" />
                )}
                <Button variant="outline" onClick={() => coverInputRef.current?.click()}>
                  <ImagePlus className="mr-2 size-4" />
                  {cover ? 'Ganti foto' : 'Pilih foto'}
                </Button>
                {cover?.file && (
                  <Button variant="ghost" size="sm" onClick={() => setCover(null)}>
                    <X className="mr-1 size-3" /> Batal ganti
                  </Button>
                )}
                <input
                  ref={coverInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) setCover({ file, previewUrl: URL.createObjectURL(file) })
                    e.target.value = ''
                  }}
                />
              </div>
              {attempted && !mediaFilled && <FieldError>Pilih 1 foto untuk single photo.</FieldError>}
            </Field>
          )}

          {type === 'carousel' && (
            <Field data-invalid={(attempted && !mediaFilled) || undefined}>
              <FieldLabel>Slide (urut dari kiri)</FieldLabel>
              <div className="flex flex-col gap-2">
                {slides.map((slide, i) => (
                  <div key={slide.previewUrl} className="flex items-center gap-2 rounded-md border p-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={slide.previewUrl} alt={`Slide ${i + 1}`} className="size-12 rounded border object-cover" />
                    <span className="text-sm text-muted-foreground">Slide {i + 1}</span>
                    <div className="ml-auto flex gap-1">
                      <Button variant="ghost" size="icon-sm" disabled={i === 0} onClick={() => moveSlide(i, -1)}>
                        <ArrowUp />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        disabled={i === slides.length - 1}
                        onClick={() => moveSlide(i, 1)}
                      >
                        <ArrowDown />
                      </Button>
                      <Button variant="ghost" size="icon-sm" onClick={() => setSlides(slides.filter((_, j) => j !== i))}>
                        <X />
                      </Button>
                    </div>
                  </div>
                ))}
                <Button variant="outline" onClick={() => slidesInputRef.current?.click()}>
                  <ImagePlus className="mr-2 size-4" />
                  Tambah slide
                </Button>
                <input
                  ref={slidesInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  className="hidden"
                  onChange={(e) => addSlideFiles(e.target.files)}
                />
              </div>
              {attempted && !mediaFilled && <FieldError>Tambahkan minimal 1 slide.</FieldError>}
            </Field>
          )}

          <Field>
            <FieldLabel>Produk yang difeature</FieldLabel>
            <ProductMultiSelect products={products} selected={productIds} onChange={setProductIds} />
          </Field>

          <Field data-invalid={(attempted && !picFilled) || undefined}>
            <FieldLabel>PIC (staff)</FieldLabel>
            <Select value={picId ?? undefined} onValueChange={setPicId}>
              <SelectTrigger className="w-full" aria-invalid={attempted && !picFilled ? true : undefined}>
                <SelectValue placeholder="Pilih anggota tim staff" />
              </SelectTrigger>
              <SelectContent>
                {staff.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {attempted && !picFilled && <FieldError>PIC wajib dipilih.</FieldError>}
          </Field>

          <Field>
            <FieldLabel htmlFor="content-gdrive">Link GDrive mentah (opsional)</FieldLabel>
            <Input
              id="content-gdrive"
              value={gdriveLink}
              onChange={(e) => setGdriveLink(e.target.value)}
              placeholder="https://drive.google.com/..."
            />
          </Field>

          <Field>
            <FieldLabel htmlFor="content-notes">Catatan (opsional)</FieldLabel>
            <Input id="content-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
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
