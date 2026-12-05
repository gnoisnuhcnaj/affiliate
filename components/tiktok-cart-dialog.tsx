'use client'

import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldLabel, FieldGroup } from '@/components/ui/field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { UPLOADED_API } from '@/lib/api-paths'
import { platformLogo } from '@/lib/platform-logo'
import { Pattern as MonthYearPicker } from './examples/c-calendar-26'

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'))

/** The date half of a `datetime-local` value, or undefined when there is none. */
function dateOf(value: string): Date | undefined {
  const day = value.split('T')[0]
  if (!day) return undefined
  const parsed = new Date(`${day}T00:00:00`)
  return Number.isNaN(parsed.getTime()) ? undefined : parsed
}

/** One product the operator can tick off, and whether it is in the cart now. */
export interface CartTickProduct {
  id: string
  name: string
  inCart: boolean
}

/**
 * Record which of a TikTok publication's products reached the cart — days
 * after the post went out, which is when that work actually happens.
 *
 * THE SAME FORM as `TiktokBackfillDialog`, deliberately (request 2026-09-30):
 * same title shape with the logo, same `h-2` gap below it, same `FieldGroup`,
 * same per-product checkbox list, same footer. Two dialogs recording two halves
 * of one TikTok publication that look different would read as two different
 * jobs, and the operator would have to re-learn one of them.
 *
 * What differs is which fields are editable, and the difference is the whole
 * point of this form:
 *
 *  - The link, the day and the clock are shown as TEXT. The publication already
 *    happened; re-recording its date from here would overwrite history that the
 *    backfill (or the engine) recorded elsewhere. They are shown rather than
 *    hidden so there is something to check the tick list against — a dialog
 *    holding only a list of names gives no way to tell WHICH post it is for.
 *  - The cart is the only editable part, because it is the only part still
 *    being worked on.
 *
 * Saving PATCHes `cartProductIds` on the Unggahan — the same write the Edit
 * Unggahan dialog performs, so the two surfaces cannot disagree.
 */
export function TikTokCartDialog({
  onClose,
  unggahanId,
  publication,
  products,
  onSaved,
}: {
  onClose: () => void
  /** The Unggahan whose cart is being recorded — the PATCH target. */
  unggahanId: string
  /** The TikTok publication being edited — shown as read-only context. */
  publication: { linkUpload: string; uploadedAt: string }
  /** Featured products of the Content, with their current cart state. */
  products: CartTickProduct[]
  /** The panel refetches so the badge clears without a page reload. */
  onSaved?: () => void
}) {
  // Seeded in the initializer, not in an effect: the host mounts this only
  // while a cart is open, so mounting IS opening and the state is fresh by
  // construction. An effect that reset it would be a setState-in-effect,
  // cascading a render on every open for no benefit.
  const [ticked, setTicked] = useState<Set<string>>(
    () => new Set(products.filter((p) => p.inCart).map((p) => p.id)),
  )
  const [saving, setSaving] = useState(false)

  const remaining = useMemo(() => products.filter((p) => !ticked.has(p.id)).length, [products, ticked])

  // The recorded instant, split exactly as `TiktokBackfillDialog` splits its
  // own — same `--` fallback, same clock reading — so a publication shown in
  // either dialog prints the same digits.
  const [hourValue, minuteValue] = (publication.uploadedAt.split('T')[1] ?? '--:--').split(':')
  const selectedDate = useMemo(() => dateOf(publication.uploadedAt), [publication.uploadedAt])

  const save = async () => {
    setSaving(true)
    try {
      const res = await fetch(`${UPLOADED_API}/${unggahanId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          // Always sent, empty array included: "nothing ticked" is a real
          // answer, and omitting the field would leave the ticks untouched.
          cartProductIds: [...ticked],
          // The all-or-nothing proof, only when the cart really is full —
          // rows confirmed before 2026-09-29 carry nothing else.
          cartConfirmed: products.length > 0 && remaining === 0,
        }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null
        toast.error(data?.error ?? 'Gagal menyimpan keranjang TikTok')
        return
      }
      toast.success('Keranjang TikTok tersimpan')
      onSaved?.()
      onClose()
    } catch {
      toast.error('Gagal menyimpan keranjang TikTok')
    } finally {
      setSaving(false)
    }
  }

  const logo = platformLogo('tiktok')

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      {/* `z-[60]` and the logo in the title are what `TiktokBackfillDialog`
          already does. This one is opened from the TikTok row, which sits
          inside the Workspace dialog — without the z the host backdrop paints
          over it and the click appears to do nothing. Same shape, same
          stacking: one platform, one look. */}
      <DialogContent className="z-[60]">
        {/* The logo names the shop the record is about, so it sits with the
            title rather than inside a field. */}
        <DialogTitle className="flex items-center gap-2">
          {logo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt="" aria-hidden className="size-5 shrink-0" />
          )}
          TikTok Manual Posting
        </DialogTitle>
        {/* Empty, as in `TiktokBackfillDialog`: the form says what it wants, and
            the panel behind already shows why. It stays, empty, so the
            primitive keeps its aria wiring. */}
        <DialogDescription className="sr-only">
          Menandai produk yang sudah dimasukkan ke keranjang TikTok.
        </DialogDescription>

        {/* The same empty line the Manual dialog puts here. The `sr-only`
            description is invisible to the eye, so without it the first field
            reads as the title's label. */}
        <div className="h-2" aria-hidden />

        <FieldGroup>
          {/* READ-ONLY, deliberately: the publication is a fact already
              recorded elsewhere. */}
          <Field>
            <FieldLabel htmlFor="cart-link-ro">Link TikTok</FieldLabel>
            <p id="cart-link-ro" className="truncate text-sm text-muted-foreground">
              {publication.linkUpload || '—'}
            </p>
          </Field>

          {/* Tanggal and Jam — the SAME two controls `TiktokBackfillDialog`
              renders, in the same grid (`grid-cols-[1fr_auto] gap-6`), disabled
              (request 2026-09-30).

              Both are inert, and "inert" is the word that matters here. A first
              attempt stubbed the handlers instead: the calendar opened, a day
              could be clicked, and the click changed nothing — the operator
              could not tell a broken form from their own mistake. `Pattern` (the
              ReUI `c-calendar-26` picker) has no `disabled` prop, and this repo
              does not edit installed ReUI components, so the trigger is put out
              of reach from OUTSIDE: the wrapper carries `pointer-events-none`,
              which stops the click before Radix ever sees it. The Selects use
              their own `disabled`, which is real. */}
          <div className="grid grid-cols-[1fr_auto] gap-6">
            <Field>
              <FieldLabel htmlFor="cart-date-ro">Tanggal</FieldLabel>
              {/* `aria-disabled` alongside, so the fact reaches assistive tech
                  and not only the mouse. */}
              <div className="pointer-events-none" aria-disabled>
                <MonthYearPicker
                  id="cart-date-ro"
                  date={selectedDate}
                  onSelect={() => {
                    /* Unreachable — the wrapper blocks the click. Kept so the
                       prop is never undefined if the wrapper is ever removed. */
                  }}
                />
              </div>
            </Field>
            <Field>
              <FieldLabel>Jam</FieldLabel>
              <div className="grid grid-cols-2 gap-2">
                <Select value={hourValue} onValueChange={() => {}} disabled>
                  <SelectTrigger id="cart-hour-ro" aria-label="Jam" className="w-16">
                    <SelectValue placeholder="--" />
                  </SelectTrigger>
                  <SelectContent
                    side="top"
                    align="start"
                    className="z-[70] min-w-16 max-h-44 [&>[data-slot=select-scroll-up-button]]:hidden [&>[data-slot=select-scroll-down-button]]:hidden"
                  >
                    {HOURS.map((h) => (
                      <SelectItem
                        key={h}
                        value={h}
                        showIndicator={false}
                        className="justify-center data-[state=checked]:bg-accent data-[state=checked]:font-semibold"
                      >
                        {h}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={minuteValue} onValueChange={() => {}} disabled>
                  <SelectTrigger id="cart-minute-ro" aria-label="Menit" className="w-16">
                    <SelectValue placeholder="--" />
                  </SelectTrigger>
                  <SelectContent
                    side="top"
                    align="start"
                    className="z-[70] min-w-16 max-h-44 [&>[data-slot=select-scroll-up-button]]:hidden [&>[data-slot=select-scroll-down-button]]:hidden"
                  >
                    {MINUTES.map((m) => (
                      <SelectItem
                        key={m}
                        value={m}
                        showIndicator={false}
                        className="justify-center data-[state=checked]:bg-accent data-[state=checked]:font-semibold"
                      >
                        {m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </Field>
          </div>

          {products.length > 0 ? (
            <Field>
              <FieldLabel>Keranjang produk</FieldLabel>
              {/* One tick per product, matching `TiktokBackfillDialog`'s own
                  section — same markup, same wording, so the two halves of one
                  TikTok record are unmistakably the same form. */}
              <div className="flex flex-col gap-2">
                {products.map((product) => (
                  <div key={product.id} className="flex items-start gap-2">
                    <Checkbox
                      id={`cart-tick-${product.id}`}
                      checked={ticked.has(product.id)}
                      onCheckedChange={(v) =>
                        setTicked((prev) => {
                          const next = new Set(prev)
                          if (v === true) next.add(product.id)
                          else next.delete(product.id)
                          return next
                        })
                      }
                    />
                    <FieldLabel htmlFor={`cart-tick-${product.id}`} className="font-normal">
                      {product.name}
                    </FieldLabel>
                  </div>
                ))}
              </div>
            </Field>
          ) : (
            <p className="text-sm text-muted-foreground">
              Content ini tidak punya produk, jadi tidak ada keranjang untuk ditandai.
            </p>
          )}
        </FieldGroup>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button onClick={() => void save()} disabled={saving || products.length === 0}>
            {saving ? 'Menyimpan...' : 'Simpan keranjang'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
