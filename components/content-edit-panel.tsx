'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { SETTINGS_FOOTER_BUTTONS } from '@/lib/settings-list-styles'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ContentTagPicker } from '@/components/content-tag-picker'
import { CreatorPicker } from '@/components/creator-picker'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Separator } from '@/components/ui/separator'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  CREATION_METHODS,
  CREATION_METHOD_LABELS,
  parseCreationMethod,
  type CreationMethod,
} from '@/lib/photos'
import type { ContentItem } from './content-grid'
import { ContentProductsTable } from '@/components/content-products-table'
import type { UploadableProduct } from '@/components/content-upload-sheet'
import { formatDateTime } from '@/lib/format'

/**
 * Editing ONE Content — its method, its featured products, and deleting it.
 *
 * This is the Content-level surface, renamed from `ProductDetailDrawer` when it
 * moved out of a drawer and into the Workspace's Edit tab (ADR-0029). The old
 * name invited confusion with `ProductEditPanel`, which edits a PRODUCT from the
 * registry — a different entity with different fields. The two are deliberately
 * NOT merged: one Content can carry several products, so merging would need a
 * "product in focus" concept the domain does not have yet.
 *
 * No `Drawer` shell and no open/close state: the tab is the container, so
 * mounting this component IS entering edit mode — the same rule the drawer had.
 */
export interface ContentEditItem extends ContentItem {
  productName: string
  brand: string
}

/** Legacy alias kept for compatibility with existing callers. */
export type ContentEditProduct = ContentEditItem

type ContentEditPanelProps = (
  | { content: ContentEditItem; product?: never }
  | { product: ContentEditProduct; content?: never }
) & {
  canEdit: boolean
  canManage?: boolean
  /**
   * Called after a successful save.
   *
   * The Workspace's rows are CLIENT state (`loadList`), so `router.refresh()`
   * alone leaves them stale — the panel would re-seed from the values it had
   * before the save. The caller refetches here instead.
   */
  onSaved?: () => void
  /** Called after a successful delete, so the Workspace can drop the selection. */
  onDeleted: (content: ContentEditItem) => void
  /**
   * Every tag in use, from `mergeTagSuggestions` (2026-10-07). The picker still
   * accepts anything typed — this is the suggestion list, not a closed set.
   */
  tagSuggestions?: string[]
}

export function ContentEditPanel({
  content,
  product,
  canEdit,
  canManage = false,
  onSaved,
  onDeleted,
  tagSuggestions = [],
}: ContentEditPanelProps) {
  const contentItem = (content ?? product)!
  const router = useRouter()
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [attempted, setAttempted] = useState(false)

  // Featured products are edited as a WHOLE table via ContentProductsTable (the
  // same widget as + New Content) and saved through PATCH productIds — a
  // wholesale snapshot replace per ADR-0008. Labels come from the registry, so
  // renaming a single snapshot row is not offered.
  const [selectedProducts, setSelectedProducts] = useState<UploadableProduct[]>([])
  /**
   * Metode creation draft. Null means "no change" — which is also how a legacy
   * row with no method renders — so the initial state cannot overwrite NULL with
   * a guess.
   */
  const [creationMethod, setCreationMethod] = useState<CreationMethod | null>(null)
  /** Free-form labels (2026-10-07); re-seeded from the row, sent only when changed. */
  const [tags, setTags] = useState<string[]>([])
  const [creatorId, setCreatorId] = useState('')
  // Registered catalog for the picker — refetched on every mount (see the
  // effect below for why a "fetched once" ref was the bug).
  const [catalog, setCatalog] = useState<UploadableProduct[]>([])

  const primaryRef = contentItem.products[0]

  // Re-seed whenever the Workspace switches to another Content: the panel stays
  // mounted across selections, so state must follow the prop.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    setSelectedProducts(
      contentItem.products.map((ref) => ({
        id: ref.productId ?? '',
        brand: ref.brand,
        name: ref.productName,
        shopeeLink: ref.shopeeLink,
        tiktokLink: ref.tiktokLink,
      })),
    )
    setAttempted(false)
    // Routed through parseCreationMethod because the field is OPTIONAL on the
    // prop type — this normalises undefined to null, so a legacy row still reads
    // as "no change" instead of pre-picking a method nobody chose.
    setCreationMethod(parseCreationMethod(contentItem.creationMethod))
    // Tags re-seed with the row (2026-10-07). `?? []` because the prop type is
    // the gallery's, where tags are optional for legacy callers.
    setTags(contentItem.tagIds ?? [])
    setCreatorId(contentItem.creatorId ?? '')
  }, [contentItem])
  /* eslint-enable react-hooks/set-state-in-effect */

  /**
   * The registered catalog, refetched EVERY time this panel mounts.
   *
   * Deliberately NOT guarded by a "fetched once" ref, which is what it used to
   * be. Two things were wrong with that guard:
   *
   * 1. **It broke under StrictMode.** React double-invokes effects in dev: the
   *    first pass set the ref and started a fetch, the cleanup then marked that
   *    fetch dead, and the second pass saw the ref already set and returned
   *    early. The one response that arrived was discarded, so the catalog stayed
   *    EMPTY for the panel's whole life — measured 2026-09-21, the picker said
   *    "Tidak ada produk cocok" while `/api/products` returned two products and
   *    exactly one request had been made.
   * 2. **It went stale in production too.** The Edit tab unmounts when you leave
   *    it (Radix `TabsContent`), so a mount is a fresh visit — and skipping the
   *    fetch meant a product added during the session never appeared. That is
   *    the reported symptom: "+ New Content sees it, the Edit panel does not",
   *    because that sheet gets its catalog from server props.
   *
   * Refetching on mount is also the CHEAP option: one small JSON request per
   * visit to this tab, and it is what keeps the picker honest.
   */
  useEffect(() => {
    if (!canEdit) {
      setCatalog([])
      return
    }
    // `alive` guards the late response: switching Content before this lands
    // would otherwise call setState on a component that is already gone.
    let alive = true
    fetch('/api/options?scope=content')
      .then(async (res) => {
        if (!res.ok) throw new Error('Gagal memuat produk')
        return await res.json() as { options?: Array<{ id: string; brand?: string; name?: string; shopeeLink?: string; tiktokLink?: string | null }> }
      })
      .then((data) => {
        if (!alive) return
        setCatalog(
          (data.options ?? []).map((p) => ({
            id: p.id,
            brand: p.brand ?? '',
            name: p.name ?? '',
            shopeeLink: p.shopeeLink ?? '',
            tiktokLink: p.tiktokLink ?? null,
          })),
        )
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [canEdit])

  // PIC is fixed at register/+ New Content time (picked from the staff list) —
  // display-only here, never part of the PATCH payload.
  const productsFilled = selectedProducts.length > 0

  const handleSave = async () => {
    if (!canEdit) return
    setAttempted(true)
    if (primaryRef && !productsFilled) return
    setSaving(true)
    try {
      const res = await fetch(`/api/contents/${contentItem.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...(primaryRef ? { productIds: selectedProducts.map((p) => p.id).filter(Boolean) } : {}),
          // Only sent when it actually changed. Omitting the key leaves the
          // stored value alone — so opening a legacy row and saving without
          // touching this control keeps NULL instead of inventing a method.
          ...(creationMethod !== null && creationMethod !== contentItem.creationMethod
            ? { creationMethod }
            : {}),
          // Same "only what changed" rule. `tagsEqual` ignores order and case,
          // so re-adding the same labels in a different order does not write.
          ...(creatorId !== (contentItem.creatorId ?? '') ? { creatorId } : {}),
          ...(tags.length !== (contentItem.tagIds ?? []).length || tags.some((id, index) => id !== contentItem.tagIds?.[index]) ? { tagIds: tags } : {}),
        }),
      })
      if (!res.ok) {
        toast.error('Gagal menyimpan perubahan')
        return
      }
      toast.success('Perubahan disimpan')
      onSaved?.()
      router.refresh()
    } catch {
      toast.error('Gagal menyimpan perubahan')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!canManage) return
    setDeleting(true)
    try {
      const res = await fetch(`/api/contents/${contentItem.id}`, { method: 'DELETE' })
      if (!res.ok) {
        toast.error('Gagal menghapus content')
        return
      }
      toast.success('Content dihapus')
      setConfirmOpen(false)
      onDeleted(contentItem)
    } catch {
      toast.error('Gagal menghapus content')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <>
      <div className="settings-form flex flex-col gap-4">
        <FieldGroup>
          {/* Metode creation — DELIBERATELY not required here, unlike in
              + New Content. This panel is the tool for BACKFILLING legacy rows
              whose method is NULL; making it mandatory would block the very
              correction it exists for. Leaving it unset sends nothing, so the
              stored value is untouched. */}
          <Field>
            <FieldLabel>Metode Creation</FieldLabel>
            <Select
              value={creationMethod ?? undefined}
              onValueChange={(v) => setCreationMethod(v as CreationMethod)}
              disabled={!canEdit || saving}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Belum diisi" />
              </SelectTrigger>
              <SelectContent>
                {CREATION_METHODS.map((m) => (
                  <SelectItem key={m} value={m}>
                    {CREATION_METHOD_LABELS[m]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <Field><FieldLabel htmlFor="edit-content-creator">Creator</FieldLabel><CreatorPicker id="edit-content-creator" value={creatorId} onChange={setCreatorId} disabled={!canEdit || saving} /></Field>
          {/* Tag (2026-10-07): optional, sits after Metode Creation — the two
              are the row's metadata pair, and both are free of validation. */}
          <Field>
            <FieldLabel htmlFor="edit-content-tags">Tag</FieldLabel>
            <ContentTagPicker
              id="edit-content-tags"
              value={tags}
              onChange={setTags}
              suggestions={tagSuggestions}
              disabled={!canEdit || saving}
            />
          </Field>

          <Field data-invalid={attempted && primaryRef && !productsFilled ? '' : undefined}>
            <FieldLabel>Produk</FieldLabel>
            {primaryRef ? (
              <>
                <ContentProductsTable
                  products={catalog}
                  selected={selectedProducts}
                  onChange={canEdit ? setSelectedProducts : undefined}
                  readOnly={!canEdit}
                />
                {attempted && !productsFilled && (
                  <FieldError>Minimal satu produk harus dipilih.</FieldError>
                )}
              </>
            ) : (
              <ContentProductsTable products={[]} selected={selectedProducts} readOnly />
            )}
          </Field>

          {!primaryRef && (
            <p className="text-xs text-muted-foreground">
              Konten ini belum terhubung ke produk terdaftar — nama dan brand tidak bisa diubah.
            </p>
          )}

          <Separator />

          {/* Both values are metadata ABOUT the row (when / who registered it),
              not editable content data. */}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel>Date Register</FieldLabel>
              <span className="settings-value">{formatDateTime(contentItem.uploadedAt)}</span>
            </Field>

            <Field>
              <FieldLabel>PIC Register</FieldLabel>
              <span className="settings-value">{contentItem.picName || '—'}</span>
            </Field>
          </div>
        </FieldGroup>

        {/* Delete LEFT, Save RIGHT. The destructive action is separated from the
            one the operator reaches for most, so a mis-aimed click lands on
            Save rather than on Delete — and Delete still opens a confirm.
            `justify-between` keeps them at the pane's two edges. */}
        {(canManage || canEdit) && <div className={cn(SETTINGS_FOOTER_BUTTONS, 'flex flex-wrap items-center gap-2')}>
          {canManage && <Button variant="destructive" onClick={() => setConfirmOpen(true)} disabled={deleting}>
            Delete
          </Button>}
          {canEdit && <Button onClick={handleSave} disabled={saving}>
            {saving ? 'Saving...' : 'Save'}
          </Button>}
        </div>}
      </div>

      <AlertDialog open={canManage && confirmOpen} onOpenChange={(next) => { if (canManage) setConfirmOpen(next) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus Content ini?</AlertDialogTitle>
            <AlertDialogDescription>
              Foto akan dihapus dari storage, dan task yang menunjuk Content ini ikut terhapus.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Batal</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={handleDelete} disabled={deleting}>
              Hapus
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
