'use client'

import { ChevronsUpDown } from 'lucide-react'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { FieldError } from '@/components/ui/field'
import { SETTINGS_MENU, SETTINGS_TRIGGER } from '@/lib/settings-list-styles'
import { useCreatorRegistry } from '@/hooks/use-creator-registry'
/** `row` renders the trigger as the value side of a settings row. */
export function CreatorPicker({ value, onChange, disabled, invalid, id, row = false }: { row?: boolean; value: string; onChange: (id: string) => void; disabled?: boolean; invalid?: boolean; id?: string }) {
  const { creators, error } = useCreatorRegistry()
  const available = creators.filter((creator) => creator.selectable || creator.id === value)
  return <><Select value={value} onValueChange={onChange} disabled={disabled}><SelectTrigger id={id} aria-invalid={invalid} className={row ? SETTINGS_TRIGGER : undefined}><SelectValue placeholder={row ? (available.length || error ? 'Pilih' : 'Belum ada Creator') : 'Pilih Creator'} />{row && <ChevronsUpDown />}</SelectTrigger><SelectContent align={row ? 'end' : undefined} className={row ? SETTINGS_MENU : undefined}><SelectGroup>{available.map((creator) => <SelectItem key={creator.id} value={creator.id}>{creator.name} · {creator.source === 'staff' ? 'Staff' : creator.source === 'freelance' ? 'Freelance' : 'Legacy'}{creator.archivedAt ? ' (arsip)' : ''}</SelectItem>)}</SelectGroup></SelectContent></Select>{error && <FieldError>Gagal memuat Creator.</FieldError>}{!row && !error && !available.length && <p className="text-sm text-muted-foreground">Minta admin mendaftarkan anggota di Team terlebih dahulu.</p>}</>
}
