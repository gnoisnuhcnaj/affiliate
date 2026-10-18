'use client'

import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { FieldError } from '@/components/ui/field'
import { useCreatorRegistry } from '@/hooks/use-creator-registry'
export function CreatorPicker({ value, onChange, disabled, invalid, id }: { value: string; onChange: (id: string) => void; disabled?: boolean; invalid?: boolean; id?: string }) {
  const { creators, error } = useCreatorRegistry()
  const available = creators.filter((creator) => creator.selectable || creator.id === value)
  return <><Select value={value} onValueChange={onChange} disabled={disabled}><SelectTrigger id={id} aria-invalid={invalid}><SelectValue placeholder="Pilih Creator" /></SelectTrigger><SelectContent><SelectGroup>{available.map((creator) => <SelectItem key={creator.id} value={creator.id}>{creator.name} · {creator.source === 'staff' ? 'Staff' : creator.source === 'freelance' ? 'Freelance' : 'Legacy'}{creator.archivedAt ? ' (arsip)' : ''}</SelectItem>)}</SelectGroup></SelectContent></Select>{error && <FieldError>Gagal memuat Creator.</FieldError>}{!error && !available.length && <p className="text-sm text-muted-foreground">Minta admin mendaftarkan anggota di Team terlebih dahulu.</p>}</>
}
