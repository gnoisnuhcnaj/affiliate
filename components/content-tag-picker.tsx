'use client'

import { Combobox, ComboboxChip, ComboboxChips, ComboboxChipsInput, ComboboxContent, ComboboxEmpty, ComboboxItem, ComboboxList, ComboboxValue, useComboboxAnchor } from '@/components/ui/combobox'
import { Badge } from '@/components/reui/badge'
import { TAG_BADGE_VARIANTS } from '@/lib/tag-registry'
import { useTagRegistry } from '@/hooks/use-tag-registry'

/** Text input searches registered choices; it never creates a tag. */
export function ContentTagPicker({ value, onChange, disabled = false, id }: { value: string[]; onChange: (ids: string[]) => void; suggestions?: string[]; disabled?: boolean; id?: string }) {
  const anchor = useComboboxAnchor()
  const { tags, error } = useTagRegistry()
  const byId = new Map(tags.map((tag) => [tag.id, tag]))
  const items = tags.filter((tag) => !tag.archivedAt).map((tag) => tag.id)
  return <Combobox multiple items={items} value={value} itemToStringLabel={(tagId) => byId.get(tagId)?.name ?? tagId} onValueChange={(next) => onChange((next as string[]).filter((tagId) => items.includes(tagId) || value.includes(tagId)))} disabled={disabled}>
    <ComboboxChips ref={anchor} id={id}><ComboboxValue>{(selected) => <>
      {(selected as string[]).map((tagId) => { const tag = byId.get(tagId); return <ComboboxChip key={tagId}><Badge variant={TAG_BADGE_VARIANTS[tag?.color ?? 'neutral']}>{tag?.name ?? 'Tag tidak tersedia'}{tag?.archivedAt ? ' (arsip)' : ''}</Badge></ComboboxChip> })}
      <ComboboxChipsInput placeholder="Pilih atau cari Tag" />
    </>}</ComboboxValue></ComboboxChips>
    <ComboboxContent anchor={anchor} className="pointer-events-auto"><ComboboxEmpty>{error ? 'Gagal memuat Tag.' : 'Tidak ada Tag cocok. Minta admin mendaftarkan Tag.'}</ComboboxEmpty><ComboboxList>{(tagId) => { const tag = byId.get(tagId); return <ComboboxItem key={tagId} value={tagId}><Badge variant={TAG_BADGE_VARIANTS[tag?.color ?? 'neutral']}>{tag?.name}{tag?.archivedAt ? ' (arsip)' : ''}</Badge></ComboboxItem> }}</ComboboxList></ComboboxContent>
  </Combobox>
}
