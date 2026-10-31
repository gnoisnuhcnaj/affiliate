'use client'

import type { ReactNode } from 'react'
import { SearchIcon } from 'lucide-react'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Button } from '@/components/motion/button/base'
import { Tabs as OverflowTabs, TabsList as OverflowTabsList } from '@/components/motion/tabs'
import { CreatorSpaceViewToggle, type CreatorSpaceView } from './creator-space-view-toggle'
import {
  CREATOR_SPACE_FILTER_COLORS,
  CREATOR_SPACE_STAFF_FILTERS,
  CREATOR_SPACE_VIEW_FILTER_LABELS,
  toggleCreatorSpaceViewFilter,
  type CreatorSpaceViewFilter,
} from '@/lib/creator-space-view-filters'

export function CreatorSpaceListFilters({
  label,
  search,
  onSearchChange,
  filters,
  onFiltersChange,
  mode,
  view,
  onViewChange,
}: {
  label?: ReactNode
  search: string
  onSearchChange: (value: string) => void
  filters: readonly CreatorSpaceViewFilter[]
  onFiltersChange: (value: CreatorSpaceViewFilter[]) => void
  mode: 'staff' | 'creator'
  view?: CreatorSpaceView
  onViewChange?: (value: CreatorSpaceView) => void
}) {
  const availableFilters = CREATOR_SPACE_STAFF_FILTERS.filter(value => value !== 'all' && (mode === 'staff' || value !== 'add_to_library'))

  return (
    <div className="flex w-full min-w-0 max-w-full shrink-0 flex-col gap-4">
      {label && <div className="min-w-0">{label}</div>}
      <div className="flex w-full min-w-0 items-center gap-2">
      <OverflowTabs value="" variant="pill" className="min-w-0 flex-1">
      <OverflowTabsList role="group" aria-label="Filter kiriman" className="gap-2 bg-transparent p-0" wrapperClassName="bg-transparent">
        {availableFilters.map((value) => {
          const selected = filters.includes(value)
          return (
            <Button
              key={value}
              type="button"
              variant={selected ? 'secondary' : 'outline'}
              size="sm"
              aria-pressed={selected}
              className={`shrink-0 border ${selected ? CREATOR_SPACE_FILTER_COLORS[value] : ''}`}
              onClick={() => onFiltersChange(toggleCreatorSpaceViewFilter(filters, value))}
            >
              {CREATOR_SPACE_VIEW_FILTER_LABELS[value]}
            </Button>
          )
        })}
      </OverflowTabsList>
      </OverflowTabs>
        <InputGroup className="h-8 w-[clamp(5rem,20%,13rem)] shrink-0">
        <InputGroupAddon><SearchIcon aria-hidden="true" /></InputGroupAddon>
        <InputGroupInput
          className="min-w-0 text-base md:text-xs"
          placeholder="Cari"
          aria-label={mode === 'staff' ? 'Cari kode, konten, creator, brand' : 'Cari kiriman'}
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
        />
        </InputGroup>
        {view && onViewChange && <CreatorSpaceViewToggle value={view} onValueChange={onViewChange} />}
      </div>
    </div>
  )
}
