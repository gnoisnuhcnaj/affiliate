'use client'

import { Columns3Icon, Table2Icon } from 'lucide-react'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'

export type CreatorSpaceView = 'table' | 'kanban'

export function CreatorSpaceViewToggle({
  value,
  onValueChange,
}: {
  value: CreatorSpaceView
  onValueChange: (value: CreatorSpaceView) => void
}) {
  return (
    <ToggleGroup
      type="single"
      value={value}
      onValueChange={(next) => {
        if (next === 'table' || next === 'kanban') onValueChange(next)
      }}
      variant="outline"
      size="sm"
      spacing={0}
      aria-label="Tampilan kiriman"
    >
      <ToggleGroupItem className="size-8 p-0" value="table" aria-label="Tampilan Tabel" title="Tabel"><Table2Icon aria-hidden="true" /></ToggleGroupItem>
      <ToggleGroupItem className="size-8 p-0" value="kanban" aria-label="Tampilan Kanban" title="Kanban"><Columns3Icon aria-hidden="true" /></ToggleGroupItem>
    </ToggleGroup>
  )
}
