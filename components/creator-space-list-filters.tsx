'use client'

import { Input } from '@/components/ui/input'
import { CreatorSpaceViewToggle, type CreatorSpaceView } from './creator-space-view-toggle'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  CREATOR_SPACE_STAFF_FILTERS,
  CREATOR_SPACE_VIEW_FILTER_LABELS,
  type CreatorSpaceViewFilter,
} from '@/lib/creator-space-view-filters'

export function CreatorSpaceListFilters({
  search,
  onSearchChange,
  filter,
  onFilterChange,
  mode,
  view,
  onViewChange,
}: {
  search: string
  onSearchChange: (value: string) => void
  filter: CreatorSpaceViewFilter
  onFilterChange: (value: CreatorSpaceViewFilter) => void
  mode: 'staff' | 'creator'
  view?: CreatorSpaceView
  onViewChange?: (value: CreatorSpaceView) => void
}) {
  const availableFilters = CREATOR_SPACE_STAFF_FILTERS

  return (
    <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-3">
      <Input
        className="h-10 w-full min-w-0 text-base md:h-8 md:w-40 md:text-xs"
        placeholder="Cari konten…"
        aria-label={mode === 'staff' ? 'Cari kode, konten, creator, brand' : 'Cari kiriman'}
        value={search}
        onChange={(event) => onSearchChange(event.target.value)}
      />
      <div className="flex shrink-0 items-center gap-2">
      <Select value={filter} onValueChange={(value) => onFilterChange(value as CreatorSpaceViewFilter)}>
        <SelectTrigger size="sm" className="w-36 text-xs" aria-label="Filter kiriman">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {availableFilters.map((value) => (
              <SelectItem key={value} value={value}>
                {CREATOR_SPACE_VIEW_FILTER_LABELS[value]}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      {view && onViewChange && <CreatorSpaceViewToggle value={view} onValueChange={onViewChange} />}
      </div>
    </div>
  )
}
