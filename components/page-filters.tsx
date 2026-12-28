'use client'

import { Fragment, type ReactNode } from 'react'
import { SlidersHorizontalIcon } from 'lucide-react'
import { Badge } from '@/components/reui/badge'
import { Button } from '@/components/ui/button'
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from '@/components/ui/drawer'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'

export interface PageFilter {
  label: string
  /** True while it narrows or reorders the list. */
  active: boolean
  control: ReactNode
}

/**
 * The filters of a list page: side by side on a wide screen, and behind one
 * button on a phone, where a row of dropdowns pushes the list off the screen.
 */
export function PageFilters({
  filters,
  onReset,
  resultLabel,
  compact = false,
}: {
  filters: PageFilter[]
  onReset: () => void
  /** What the list holds now, e.g. "4 unggahan". */
  resultLabel: string
  /** Icon only, for a row that also holds a search box. */
  compact?: boolean
}) {
  const activeCount = filters.filter((filter) => filter.active).length
  return (
    <>
      <div className="hidden md:contents">
        {filters.map((filter) => (
          <Fragment key={filter.label}>{filter.control}</Fragment>
        ))}
      </div>
      <Drawer>
        <DrawerTrigger asChild>
          <Button
            type="button"
            variant="outline"
            aria-label={activeCount > 0 ? `Filter, ${activeCount} aktif` : 'Filter'}
            className="relative ml-auto shrink-0 rounded-full md:hidden"
            size={compact ? 'icon' : 'default'}
          >
            <SlidersHorizontalIcon aria-hidden="true" />
            {!compact && 'Filter'}
            {activeCount > 0 && (
              <Badge size="xs" className={compact ? 'absolute -top-1.5 -right-1.5' : undefined}>
                {activeCount}
              </Badge>
            )}
          </Button>
        </DrawerTrigger>
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>Filter</DrawerTitle>
            <DrawerDescription className="sr-only">Pilih apa yang ditampilkan di daftar.</DrawerDescription>
          </DrawerHeader>
          <div className="overflow-y-auto px-5">
            <FieldGroup>
              {filters.map((filter) => (
                <Field key={filter.label}>
                  <FieldLabel>{filter.label}</FieldLabel>
                  {filter.control}
                </Field>
              ))}
            </FieldGroup>
          </div>
          <DrawerFooter>
            {activeCount > 0 && (
              <Button type="button" variant="outline" onClick={onReset}>
                Reset
              </Button>
            )}
            <DrawerClose asChild>
              <Button type="button">Lihat {resultLabel}</Button>
            </DrawerClose>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
    </>
  )
}
