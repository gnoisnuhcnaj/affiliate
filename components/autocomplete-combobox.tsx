'use client'

import { useState } from 'react'
import { Check, ChevronsUpDown, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

const ALL_VALUE = '__all__'

interface AutocompleteProps {
  options: string[]
  value: string | null
  onChange: (value: string | null) => void
  placeholder?: string
  /** When true, a "+ Baru…" option appears when nothing matches the typed query, returning the query as a new value. */
  allowCreate?: boolean
  /** When true, a leading "Semua" option clears the selection (used for filters). */
  allowAll?: boolean
  allLabel?: string
  className?: string
  /** Marks the trigger invalid (red border via aria-invalid) — set after a submit attempt. */
  invalid?: boolean
}

/**
 * Combobox with type-to-filter suggestions, built from shadcn command + popover.
 * Select an existing option, or — with allowCreate — type something unmatched to add it as new.
 */
export function Autocomplete({
  options,
  value,
  onChange,
  placeholder = 'Pilih...',
  allowCreate = false,
  allowAll = false,
  allLabel = 'Semua',
  className,
  invalid = false,
}: AutocompleteProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')

  const q = query.trim().toLowerCase()
  const matches = q ? options.filter((o) => o.toLowerCase().includes(q)) : options
  const showCreate = allowCreate && query.trim().length > 0 && matches.length === 0

  const select = (next: string | null) => {
    onChange(next)
    setOpen(false)
    setQuery('')
  }

  return (
    <Popover open={open} onOpenChange={(next) => { setOpen(next); if (!next) setQuery('') }}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-invalid={invalid || undefined}
          className={cn('justify-between font-normal', className)}
        >
          <span className="truncate">{value ?? placeholder}</span>
          <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="p-0" style={{ width: 'var(--radix-popover-trigger-width)' }} align="start">
        <Command shouldFilter={false}>
          <CommandInput value={query} onValueChange={setQuery} placeholder="Ketik untuk mencari..." />
          <CommandList>
            {allowAll && (
              <CommandGroup>
                <CommandItem value={ALL_VALUE} onSelect={() => select(null)}>
                  <Check className={cn('mr-2 size-4', value === null ? 'opacity-100' : 'opacity-0')} />
                  {allLabel}
                </CommandItem>
              </CommandGroup>
            )}
            <CommandGroup>
              {matches.map((option) => (
                <CommandItem key={option} value={option} onSelect={() => select(option)}>
                  <Check className={cn('mr-2 size-4', value === option ? 'opacity-100' : 'opacity-0')} />
                  {option}
                </CommandItem>
              ))}
              {showCreate && (
                <CommandItem value={`__create__:${query.trim()}`} onSelect={() => select(query.trim())}>
                  <Plus className="mr-2 size-4" />
                  Baru: “{query.trim()}”
                </CommandItem>
              )}
            </CommandGroup>
            {matches.length === 0 && !showCreate && <CommandEmpty>Tidak ada hasil.</CommandEmpty>}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
