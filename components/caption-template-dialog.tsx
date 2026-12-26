'use client'

import { useState } from 'react'
import { useTouchedField } from '@/hooks/use-touched-field'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import { SETTINGS_CAPTION_API } from '@/lib/api-paths'

/** Preview substitution — shows the placeholders filled in with sample values. */
const PREVIEW_PRODUCTS = 'Serum Glowing, Tas Kanvas'
const PREVIEW_LINK = 'https://shopee.co.id/serum'

/**
 * Editor for the agent's comment caption template (ADR-0012). Rendered fresh
 * per task from the Content's product list, so only placeholders are stored.
 */
export function CaptionTemplateDialog({ captionTemplate }: { captionTemplate: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [value, setValue] = useState(captionTemplate)
  const [attempted, setAttempted] = useState(false)
  // Blur reveals the message; the Save button stays enabled (2026-09-24).
  const templateField = useTouchedField(setValue)

  const invalid = value.trim().length === 0

  const save = async () => {
    setAttempted(true)
    if (invalid) return
    setSaving(true)
    try {
      const res = await fetch(SETTINGS_CAPTION_API, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ captionTemplate: value }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null
        throw new Error(data?.error ?? 'Gagal menyimpan template')
      }
      toast.success('Template caption disimpan')
      setOpen(false)
      setAttempted(false)
      router.refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Gagal menyimpan template')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">Template Caption</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
        <DialogTitle>Template Caption Agent</DialogTitle>
        <DialogDescription>
          Dipakai untuk setiap komentar yang disebarkan agent. Placeholder diganti otomatis dari produk Content yang
          diposting.
        </DialogDescription>
        </DialogHeader>

        <FieldGroup>
          <Field data-invalid={templateField.invalid(invalid, attempted)}>
            <FieldLabel htmlFor="caption-template">Template</FieldLabel>
            <Textarea
              id="caption-template"
              value={value}
              onChange={(e) => templateField.handlers.onChange(e.target.value)}
              onBlur={templateField.handlers.onBlur}
              aria-invalid={templateField.invalid(invalid, attempted)}
              rows={4}
            />
            <p className="text-sm text-muted-foreground">
              <code>{'{produk}'}</code> = nama produk Content, <code>{'{link}'}</code> = link affiliate produk utama.
            </p>
            {templateField.show(invalid, attempted) && <FieldError>Template caption wajib diisi</FieldError>}
          </Field>

          <Field>
            <FieldLabel>Contoh hasil</FieldLabel>
            <p className="text-base sm:text-[15px]">
              {value.replaceAll('{produk}', PREVIEW_PRODUCTS).replaceAll('{link}', PREVIEW_LINK) || '—'}
            </p>
          </Field>
        </FieldGroup>

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Batal
          </Button>
          {/* Never disabled for an empty field — click sets `attempted` and surfaces FieldError. */}
          <Button onClick={save} disabled={saving}>
            {saving ? 'Menyimpan…' : 'Simpan'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
