'use client'

import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { UPLOADED_API } from '@/lib/api-paths'
import type { UploadedData } from './uploaded-form-dialog'

interface CommerceField {
  key: 'sales' | 'klikEtalase' | 'revenue'
  label: string
  placeholder: string
}

const FIELDS: CommerceField[] = [
  { key: 'sales', label: 'Sales (order)', placeholder: 'mis. 4' },
  { key: 'klikEtalase', label: 'Klik Etalase', placeholder: 'mis. 120' },
  { key: 'revenue', label: 'Revenue (Rp)', placeholder: 'mis. 350000' },
]

type CommerceValues = Record<CommerceField['key'], string>

function initialValues(metrics?: Record<string, number> | null): CommerceValues {
  return {
    sales: metrics?.sales !== undefined ? String(metrics.sales) : '',
    klikEtalase: metrics?.klikEtalase !== undefined ? String(metrics.klikEtalase) : '',
    revenue: metrics?.revenue !== undefined ? String(metrics.revenue) : '',
  }
}

/** Manual commerce input for one unggahan — merges into latest engagement, records a snapshot. */
export function CommerceInputDialog({
  unggahan,
  open,
  onOpenChange,
  onSaved,
}: {
  unggahan: UploadedData | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved: () => void
}) {
  const [values, setValues] = useState<CommerceValues>(initialValues(null))
  const [attempted, setAttempted] = useState(false)
  /**
   * Has any of the three fields been visited? (2026-09-24)
   *
   * The message here is about the GROUP ("isi minimal satu angka"), not about
   * one field, so one flag for all three — a per-field hook would demand that
   * each individual box be filled, which is not what this form asks. Blur on
   * any of them speaks up.
   */
  const [touched, setTouched] = useState(false)
  const [saving, setSaving] = useState(false)
  const busyRef = useRef(false)

  useEffect(() => {
    if (open) {
      setValues(initialValues(unggahan?.latestMetrics))
      setAttempted(false)
      setTouched(false)
      setSaving(false)
      busyRef.current = false
    }
  }, [open, unggahan])

  if (!unggahan) return null

  const anyFilled = Object.values(values).some((v) => v.trim() !== '')
  const showEmptyError = (touched || attempted) && !anyFilled

  const handleSubmit = async () => {
    if (busyRef.current) return
    setAttempted(true)
    if (!anyFilled) return

    busyRef.current = true
    setSaving(true)
    try {
      const payload: Record<string, number> = {}
      for (const field of FIELDS) {
        const raw = values[field.key].trim()
        if (raw === '') continue
        const num = Number(raw.replace(/[^\d.-]/g, ''))
        payload[field.key] = num
      }
      const res = await fetch(`${UPLOADED_API}/${unggahan.id}/commerce`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Gagal menyimpan angka penjualan')
        return
      }
      toast.success('Angka penjualan tersimpan')
      onOpenChange(false)
      onSaved()
    } catch {
      toast.error('Gagal menyimpan angka penjualan')
    } finally {
      busyRef.current = false
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !busyRef.current && onOpenChange(next)}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>Input Angka Penjualan</DialogTitle>
          <DialogDescription>
            {unggahan.itemName} · {unggahan.accountName}. Engagement tidak berubah — angka ini digabung ke metrik terbaru.
          </DialogDescription>
        </DialogHeader>
        <FieldGroup>
          {FIELDS.map((field) => (
            <Field key={field.key} data-invalid={showEmptyError || undefined}>
              <FieldLabel htmlFor={`commerce-${field.key}`}>{field.label}</FieldLabel>
              <Input
                id={`commerce-${field.key}`}
                type="number"
                min={0}
                inputMode="numeric"
                placeholder={field.placeholder}
                value={values[field.key]}
                aria-invalid={showEmptyError || undefined}
                onChange={(e) => {
                  setValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                  setTouched(true)
                }}
                onBlur={() => setTouched(true)}
              />
            </Field>
          ))}
          {showEmptyError && <FieldError>Isi minimal satu angka.</FieldError>}
        </FieldGroup>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Batal
          </Button>
          <Button onClick={() => void handleSubmit()} disabled={saving}>
            {saving ? 'Menyimpan…' : 'Simpan'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
